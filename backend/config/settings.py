# backend/config/settings.py

import os
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from fastapi import Request

try:
    from dotenv import load_dotenv

    _ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
    if _ENV_PATH.exists():
        load_dotenv(_ENV_PATH)
except ImportError:
    pass


# ---------------------------------------------------------------------------
# Application Environment
# ---------------------------------------------------------------------------
APP_ENV: str = os.getenv("APP_ENV", "development").strip().lower()
BACKEND_HOST: str = os.getenv("BACKEND_HOST", "0.0.0.0")
BACKEND_PORT: int = int(os.getenv("BACKEND_PORT", "8001"))

# ---------------------------------------------------------------------------
# SQL Server Database Configuration
# ---------------------------------------------------------------------------
SERVER_NAME: str = os.getenv("DB_SERVER", r"EDS\SQLEXPRESSCUMI")
DB_MASTER: str = os.getenv("DB_MASTER", "CUMI_MACHINE_MASTER")
DB_HISTORY: str = os.getenv("DB_HISTORY", "CUMI_Machine_History")
DB_ALARM: str = os.getenv("DB_ALARM", "CUMI_ALARM_HISTORY")

MACHINE_MASTER_TABLE: str = os.getenv("MACHINE_MASTER_TABLE", "MachineMaster")
USER_TABLE: str = os.getenv("USER_TABLE", "userDetails")
USER_DETAILS_TABLE: str = USER_TABLE
USER_SESSIONS_TABLE: str = os.getenv("USER_SESSIONS_TABLE", "userSessions")

# Optional SQL authentication (leave empty to use Windows Trusted_Connection)
DB_UID: str = os.getenv("DB_UID", "")
DB_PWD: str = os.getenv("DB_PWD", "")

# ---------------------------------------------------------------------------
# JWT Access & Refresh Token Configuration
# ---------------------------------------------------------------------------
# NOTE: Set strong random secrets via environment variables in production!
JWT_SECRET_KEY: str = os.getenv(
    "JWT_SECRET_KEY",
    "cumi-pmms-access-secret-key-change-in-production-2026",
)
JWT_REFRESH_SECRET_KEY: str = os.getenv(
    "JWT_REFRESH_SECRET_KEY",
    "cumi-pmms-refresh-secret-key-change-in-production-2026",
)
JWT_ALGORITHM: str = os.getenv("JWT_ALGORITHM", "HS256")

ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "15"))
REFRESH_TOKEN_EXPIRE_DAYS: int = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7"))

# ---------------------------------------------------------------------------
# Roles & Single-Login Policy
# ---------------------------------------------------------------------------
ALLOWED_ROLES: tuple[str, ...] = (
    "admin",
    "superadmin",
    "user",
    "manager",
    "supervisor",
)

# Roles restricted to a single active login session at a time
SINGLE_LOGIN_ROLES: frozenset[str] = frozenset({"admin", "superadmin"})

# "invalidate_previous" -> new login revokes prior session (only 1 active login)
# "reject_if_active"    -> new login is blocked with 409 while an active session exists
SINGLE_SESSION_POLICY: str = os.getenv(
    "SINGLE_SESSION_POLICY", "invalidate_previous"
).strip().lower()

# Set to "false" in production to restrict registration to admin/superadmin only
ALLOW_OPEN_REGISTRATION: bool = (
    os.getenv("ALLOW_OPEN_REGISTRATION", "true").strip().lower() == "true"
)

# ---------------------------------------------------------------------------
# Cookie & CORS Configuration (Works on HTTP now and HTTPS later)
# ---------------------------------------------------------------------------
REFRESH_COOKIE_NAME: str = os.getenv("REFRESH_COOKIE_NAME", "cumi_refresh_token")

# "auto"  -> Secure=True on HTTPS / X-Forwarded-Proto=https, Secure=False on HTTP
# "true"  -> Always Secure=True (strict HTTPS)
# "false" -> Always Secure=False (HTTP dev)
COOKIE_SECURE_MODE: str = os.getenv("COOKIE_SECURE", "auto").strip().lower()

# "auto"  -> "none" when Secure=True and cross-origin, otherwise "lax"
# Or explicit: "lax" | "strict" | "none"
COOKIE_SAMESITE_MODE: str = os.getenv("COOKIE_SAMESITE", "auto").strip().lower()
COOKIE_DOMAIN: str | None = os.getenv("COOKIE_DOMAIN") or None

_DEFAULT_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "https://localhost:3000",
]
_raw_origins = os.getenv("CORS_ORIGINS", "")
CORS_ORIGINS: list[str] = (
    [o.strip() for o in _raw_origins.split(",") if o.strip()]
    if _raw_origins.strip()
    else _DEFAULT_ORIGINS
)
CORS_ORIGIN_REGEX: str | None = os.getenv(
    "CORS_ORIGIN_REGEX",
    r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$"
    if APP_ENV == "development"
    else "",
) or None


def get_cookie_security_params(
    request: Request,
) -> tuple[bool, Literal["lax", "strict", "none"]]:
    """
    Determines (secure, samesite) cookie flags dynamically so cookies work on
    local HTTP today and seamlessly on HTTPS (direct TLS or reverse-proxied) later.
    """
    forwarded_proto = (
        request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    )
    is_https = (request.url.scheme == "https") or (forwarded_proto == "https")

    if COOKIE_SECURE_MODE == "true":
        secure = True
    elif COOKIE_SECURE_MODE == "false":
        secure = False
    else:
        secure = is_https

    if COOKIE_SAMESITE_MODE in ("lax", "strict", "none"):
        samesite: Literal["lax", "strict", "none"] = COOKIE_SAMESITE_MODE  # type: ignore[assignment]
        # Browsers reject SameSite=None without Secure=True on HTTP
        if samesite == "none" and not secure:
            samesite = "lax"
        return secure, samesite

    # Auto SameSite detection:
    # - On HTTP: always "lax" (works on localhost & same-site LAN HTTP)
    # - On HTTPS: use "none" if frontend Origin hostname differs from API Host, else "lax"
    if secure:
        origin = request.headers.get("origin", "")
        request_host = (
            request.headers.get("x-forwarded-host")
            or request.headers.get("host")
            or ""
        ).split(":")[0].lower()
        origin_host = (urlparse(origin).hostname or "").lower() if origin else ""
        if origin_host and request_host and origin_host != request_host:
            return True, "none"

    return secure, "lax"






MACHINE_MASTER_TABLE: str = "MACHINE_MASTER"