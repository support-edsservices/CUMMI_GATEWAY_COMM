# backend/routes/auth/auth_routes.py

from typing import Any
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field

from config.auth_db import (
    SingleAccountRoleError,
    SingleSessionConflictError,
    count_users,
    create_session,
    create_user,
    get_active_session,
    get_user_by_email,
    get_user_by_id,
    normalize_role,
    revoke_session,
    rotate_session_refresh_token,
)
from config.settings import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    ALLOWED_ROLES,
    ALLOW_OPEN_REGISTRATION,
    COOKIE_DOMAIN,
    REFRESH_COOKIE_NAME,
    REFRESH_TOKEN_EXPIRE_DAYS,
    SINGLE_LOGIN_ROLES,
    get_cookie_security_params,
)
from utils.security import (
    bearer_scheme,
    create_access_token,
    create_refresh_token,
    decode_access_token,
    decode_refresh_token,
    get_current_user,
    hash_password,
    hash_token,
    verify_password,
    verify_token_hash,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=6, max_length=128)
    role: str = Field(default="user", max_length=30)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=1, max_length=128)


def _public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "role": user["role"],
    }


def _set_refresh_cookie(
    response: Response,
    request: Request,
    refresh_token: str,
) -> None:
    secure, samesite = get_cookie_security_params(request)
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
        httponly=True,
        secure=secure,
        samesite=samesite,
        path="/",
        domain=COOKIE_DOMAIN,
    )


def _clear_refresh_cookie(response: Response, request: Request) -> None:
    secure, samesite = get_cookie_security_params(request)
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path="/",
        domain=COOKIE_DOMAIN,
        secure=secure,
        samesite=samesite,
        httponly=True,
    )


def _build_token_response(
    user: dict[str, Any],
    access_token: str,
    expires_at: int,
) -> dict[str, Any]:
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "expires_at": expires_at,
        "single_session_enforced": user["role"] in SINGLE_LOGIN_ROLES,
        "user": _public_user(user),
    }


@router.get("/roles")
def get_available_roles() -> dict[str, Any]:
    return {
        "roles": list(ALLOWED_ROLES),
        "single_login_roles": sorted(SINGLE_LOGIN_ROLES),
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_user(
    payload: RegisterRequest,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict[str, Any]:
    """
    Creates a new user in CUMI_MACHINE_MASTER.dbo.userDetails with a bcrypt-hashed password.
    When ALLOW_OPEN_REGISTRATION=false, requires an admin or superadmin caller (except first bootstrap user).
    Only one 'admin' and one 'superadmin' account can exist; a second one is rejected with 409.
    """
    if not ALLOW_OPEN_REGISTRATION and count_users() > 0:
        caller = get_current_user(credentials)
        if caller["role"] not in ("admin", "superadmin"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only admin or superadmin can register new users.",
            )

    try:
        normalized_role = normalize_role(payload.role)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    normalized_email = payload.email.strip().lower()
    if "@" not in normalized_email or "." not in normalized_email.split("@")[-1]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please provide a valid email address.",
        )

    existing = get_user_by_email(normalized_email)
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    pwd_hash = hash_password(payload.password)
    try:
        created = create_user(
            name=payload.name,
            email=normalized_email,
            pwd_hash=pwd_hash,
            role=normalized_role,
        )
    except SingleAccountRoleError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))

    return {
        "message": "User registered successfully",
        "user": _public_user(created),
    }


@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
) -> dict[str, Any]:
    """
    Authenticates user against dbo.userDetails, issues a 15-min access token and
    7-day HttpOnly refresh cookie, and enforces single-login for admin & superadmin.
    """
    user = get_user_by_email(payload.email)
    if not user or not verify_password(payload.password, user["pwd"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    session_id = uuid.uuid4().hex
    access_token, expires_at = create_access_token(user, session_id)
    refresh_token, refresh_exp = create_refresh_token(user, session_id)

    client_ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")

    try:
        create_session(
            user_id=user["id"],
            role=user["role"],
            session_id=session_id,
            refresh_token_hash=hash_token(refresh_token),
            expires_at=refresh_exp,
            user_agent=user_agent,
            ip_address=client_ip,
        )
    except SingleSessionConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        )

    _set_refresh_cookie(response, request, refresh_token)
    return _build_token_response(user, access_token, expires_at)


@router.post("/refresh")
def refresh_access_token(
    request: Request,
    response: Response,
) -> dict[str, Any]:
    """
    Checks the 7-day HttpOnly refresh token cookie. If valid and not revoked in SQL Server,
    rotates the refresh token and issues a fresh 15-minute access token.
    Otherwise clears the cookie and returns 401 so the client pushes the user to Login.
    """
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh:
        _clear_refresh_cookie(response, request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token missing. Please log in.",
        )

    try:
        payload = decode_refresh_token(raw_refresh)
    except HTTPException:
        _clear_refresh_cookie(response, request)
        raise

    session_id = str(payload["sid"])
    user_id = int(payload["sub"])

    active_session = get_active_session(session_id)
    if not active_session or active_session["user_id"] != user_id:
        _clear_refresh_cookie(response, request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session revoked or expired. Please log in again.",
        )

    if not verify_token_hash(raw_refresh, active_session["refresh_token_hash"]):
        revoke_session(session_id)
        _clear_refresh_cookie(response, request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token mismatch. Session terminated for security.",
        )

    user = get_user_by_id(user_id)
    if not user:
        revoke_session(session_id)
        _clear_refresh_cookie(response, request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found.",
        )

    new_access_token, expires_at = create_access_token(user, session_id)
    new_refresh_token, new_refresh_exp = create_refresh_token(user, session_id)

    rotated = rotate_session_refresh_token(
        session_id=session_id,
        new_refresh_token_hash=hash_token(new_refresh_token),
        new_expires_at=new_refresh_exp,
    )
    if not rotated:
        _clear_refresh_cookie(response, request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is no longer active. Please log in again.",
        )

    _set_refresh_cookie(response, request, new_refresh_token)
    return _build_token_response(user, new_access_token, expires_at)


@router.get("/me")
@router.get("/verify")
def verify_current_session(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Verifies that the current 15-minute access token and SQL session are active."""
    return {
        "authenticated": True,
        "user": {
            "id": current_user["id"],
            "name": current_user["name"],
            "email": current_user["email"],
            "role": current_user["role"],
        },
        "session_id": current_user["session_id"],
        "expires_at": current_user["token_exp"],
    }


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict[str, str]:
    """Revokes the active SQL session (if present) and clears the refresh cookie."""
    session_id: str | None = None

    if credentials and credentials.credentials:
        try:
            payload = decode_access_token(credentials.credentials, verify_exp=False)
            session_id = str(payload.get("sid") or "")
        except HTTPException:
            session_id = None

    if not session_id:
        raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
        if raw_refresh:
            try:
                payload = decode_refresh_token(raw_refresh)
                session_id = str(payload.get("sid") or "")
            except HTTPException:
                session_id = None

    if session_id:
        revoke_session(session_id)

    _clear_refresh_cookie(response, request)
    return {"message": "Logged out successfully"}
