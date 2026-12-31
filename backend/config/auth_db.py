# backend/config/auth_db.py

from datetime import datetime, timedelta, timezone
from typing import Any

from config.db_config import db_cursor
from config.settings import (
    ALLOWED_ROLES,
    DB_MASTER,
    SINGLE_ACCOUNT_ROLES,
    SINGLE_LOGIN_ROLES,
    SINGLE_SESSION_POLICY,
    USER_DETAILS_TABLE,
    USER_SESSIONS_TABLE,
)

IST_TZ = timezone(timedelta(hours=5, minutes=30))


class SingleSessionConflictError(Exception):
    """Raised when SINGLE_SESSION_POLICY='reject_if_active' blocks a second admin/superadmin login."""


class SingleAccountRoleError(Exception):
    """Raised when a role limited to one account (admin / superadmin) already has one."""


def normalize_role(role: str) -> str:
    """Normalizes role strings (e.g. 'Super Admin' / 'super_admin' -> 'superadmin')."""
    cleaned = role.strip().lower().replace(" ", "").replace("_", "").replace("-", "")
    if cleaned not in ALLOWED_ROLES:
        raise ValueError(
            f"Invalid role '{role}'. Allowed roles: {', '.join(ALLOWED_ROLES)}"
        )
    return cleaned


def _row_to_user(row: Any) -> dict[str, Any]:
    return {
        "id": int(row.id),
        "name": str(row.name).strip(),
        "email": str(row.email).strip().lower(),
        "pwd": str(row.pwd),
        "role": normalize_role(str(row.role)),
    }


def now_ist_naive() -> datetime:
    """Returns current IST (UTC+05:30) as a naive datetime for SQL Server DATETIME2(3)."""
    return datetime.now(IST_TZ).replace(tzinfo=None)


def _to_naive_ist(dt: datetime) -> datetime:
    """Converts an aware datetime to naive IST (UTC+05:30)."""
    if dt.tzinfo is not None:
        return dt.astimezone(IST_TZ).replace(tzinfo=None)
    return dt


def count_users() -> int:
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(f"SELECT COUNT(1) FROM dbo.[{USER_DETAILS_TABLE}]")
        row = cursor.fetchone()
        return int(row[0]) if row else 0


def get_user_by_email(email: str) -> dict[str, Any] | None:
    normalized_email = email.strip().lower()
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            SELECT id, name, email, pwd, role
            FROM dbo.[{USER_DETAILS_TABLE}]
            WHERE LOWER(LTRIM(RTRIM(email))) = ?
            """,
            (normalized_email,),
        )
        row = cursor.fetchone()
        return _row_to_user(row) if row else None


def get_user_by_id(user_id: int) -> dict[str, Any] | None:
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            SELECT id, name, email, pwd, role
            FROM dbo.[{USER_DETAILS_TABLE}]
            WHERE id = ?
            """,
            (user_id,),
        )
        row = cursor.fetchone()
        return _row_to_user(row) if row else None


def create_user(name: str, email: str, pwd_hash: str, role: str) -> dict[str, Any]:
    """Inserts a user. Raises SingleAccountRoleError for a second 'admin' or 'superadmin' account."""
    normalized_role = normalize_role(role)
    normalized_email = email.strip().lower()
    cleaned_name = name.strip()

    with db_cursor(database=DB_MASTER) as cursor:
        if normalized_role in SINGLE_ACCOUNT_ROLES:
            # The table lock is held until commit, so two sign-ups at the same moment cannot both pass.
            # Role text is cleaned the same way as normalize_role ('Super Admin' = 'superadmin').
            cursor.execute(
                f"""
                SELECT TOP 1 id
                FROM dbo.[{USER_DETAILS_TABLE}] WITH (TABLOCKX, HOLDLOCK)
                WHERE LOWER(REPLACE(REPLACE(REPLACE(role, ' ', ''), '_', ''), '-', '')) = ?;
                """,
                (normalized_role,),
            )
            if cursor.fetchone():
                label = "Super Admin" if normalized_role == "superadmin" else "Admin"
                raise SingleAccountRoleError(
                    f"{label} account already exists. Only one {label} account is allowed."
                )

        cursor.execute(
            f"""
            INSERT INTO dbo.[{USER_DETAILS_TABLE}] (name, email, pwd, role)
            OUTPUT INSERTED.id, INSERTED.name, INSERTED.email, INSERTED.pwd, INSERTED.role
            VALUES (?, ?, ?, ?);
            """,
            (cleaned_name, normalized_email, pwd_hash, normalized_role),
        )
        row = cursor.fetchone()
        return _row_to_user(row)


def create_session(
    user_id: int,
    role: str,
    session_id: str,
    refresh_token_hash: str,
    expires_at: datetime,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> None:
    """
    Persists a login session in dbo.userSessions.
    For 'admin' and 'superadmin', enforces single active login:
      - invalidate_previous (default): revokes any existing active sessions so only 1 login remains valid.
      - reject_if_active: raises SingleSessionConflictError if an active unexpired session exists.
    """
    normalized_role = normalize_role(role)
    expires_ist = _to_naive_ist(expires_at)
    now_ist = now_ist_naive()

    with db_cursor(database=DB_MASTER) as cursor:
        if normalized_role in SINGLE_LOGIN_ROLES:
            if SINGLE_SESSION_POLICY == "reject_if_active":
                cursor.execute(
                    f"""
                    SELECT TOP 1 session_id
                    FROM dbo.[{USER_SESSIONS_TABLE}]
                    WHERE user_id = ?
                      AND is_revoked = 0
                      AND expires_at > ?
                    """,
                    (user_id, now_ist),
                )
                if cursor.fetchone():
                    raise SingleSessionConflictError(
                        f"Only one active login is permitted for role '{normalized_role}'. Please log out from the other session first."
                    )
            else:
                cursor.execute(
                    f"""
                    UPDATE dbo.[{USER_SESSIONS_TABLE}]
                    SET is_revoked = 1,
                        revoked_at = ?
                    WHERE user_id = ?
                      AND is_revoked = 0;
                    """,
                    (now_ist, user_id),
                )

        cursor.execute(
            f"""
            INSERT INTO dbo.[{USER_SESSIONS_TABLE}] (
                user_id,
                session_id,
                refresh_token_hash,
                role,
                is_revoked,
                expires_at,
                created_at,
                user_agent,
                ip_address
            )
            VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?);
            """,
            (
                user_id,
                session_id,
                refresh_token_hash,
                normalized_role,
                expires_ist,
                now_ist,
                (user_agent or "")[:255] or None,
                (ip_address or "")[:64] or None,
            ),
        )


def get_active_session(session_id: str) -> dict[str, Any] | None:
    """Returns the active, non-revoked, non-expired session row (compared in IST), or None."""
    now_ist = now_ist_naive()
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            SELECT id, user_id, session_id, refresh_token_hash, role, is_revoked, expires_at
            FROM dbo.[{USER_SESSIONS_TABLE}]
            WHERE session_id = ?
              AND is_revoked = 0
              AND expires_at > ?;
            """,
            (session_id, now_ist),
        )
        row = cursor.fetchone()
        if not row:
            return None
        return {
            "id": int(row.id),
            "user_id": int(row.user_id),
            "session_id": str(row.session_id),
            "refresh_token_hash": str(row.refresh_token_hash),
            "role": str(row.role),
            "is_revoked": bool(row.is_revoked),
            "expires_at": row.expires_at,
        }


def rotate_session_refresh_token(
    session_id: str,
    new_refresh_token_hash: str,
    new_expires_at: datetime,
) -> bool:
    """Rotates the stored refresh token hash for an active session (IST timestamps)."""
    now_ist = now_ist_naive()
    expires_ist = _to_naive_ist(new_expires_at)

    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            UPDATE dbo.[{USER_SESSIONS_TABLE}]
            SET refresh_token_hash = ?,
                expires_at = ?,
                last_refreshed_at = ?
            WHERE session_id = ?
              AND is_revoked = 0
              AND expires_at > ?;
            """,
            (new_refresh_token_hash, expires_ist, now_ist, session_id, now_ist),
        )
        return cursor.rowcount > 0


def revoke_session(session_id: str) -> None:
    now_ist = now_ist_naive()
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            UPDATE dbo.[{USER_SESSIONS_TABLE}]
            SET is_revoked = 1,
                revoked_at = ?
            WHERE session_id = ?
              AND is_revoked = 0;
            """,
            (now_ist, session_id),
        )


def revoke_all_user_sessions(user_id: int) -> None:
    now_ist = now_ist_naive()
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            UPDATE dbo.[{USER_SESSIONS_TABLE}]
            SET is_revoked = 1,
                revoked_at = ?
            WHERE user_id = ?
              AND is_revoked = 0;
            """,
            (now_ist, user_id),
        )
