# backend/config/db_config.py

from contextlib import contextmanager
from typing import Iterator
import pyodbc

from config.settings import (
    DB_MASTER,
    DB_PWD,
    DB_UID,
    SERVER_NAME,
    USER_DETAILS_TABLE,
    USER_SESSIONS_TABLE,
)


def get_odbc_driver() -> str:
    """Selects the best installed SQL Server ODBC driver."""
    drivers = [d for d in pyodbc.drivers() if "SQL Server" in d]
    for preferred in (
        "ODBC Driver 18 for SQL Server",
        "ODBC Driver 17 for SQL Server",
        "SQL Server Native Client 11.0",
        "SQL Server",
    ):
        if preferred in drivers:
            return preferred
    return drivers[-1] if drivers else "ODBC Driver 17 for SQL Server"


DRIVER_NAME = get_odbc_driver()


def build_connection_string(database: str = DB_MASTER) -> str:
    auth_part = (
        f"UID={DB_UID};PWD={DB_PWD};"
        if DB_UID
        else "Trusted_Connection=yes;"
    )
    return (
        f"DRIVER={{{DRIVER_NAME}}};"
        f"SERVER={SERVER_NAME};"
        f"DATABASE={database};"
        f"{auth_part}"
        f"TrustServerCertificate=yes;"
    )


def get_connection(
    database: str = DB_MASTER,
    autocommit: bool = False,
) -> pyodbc.Connection:
    """Opens a pyodbc connection to the requested SQL Server database."""
    return pyodbc.connect(build_connection_string(database), autocommit=autocommit)


@contextmanager
def db_cursor(
    database: str = DB_MASTER,
    autocommit: bool = False,
) -> Iterator[pyodbc.Cursor]:
    """Context manager yielding a SQL Server cursor with automatic commit/rollback."""
    conn = get_connection(database=database, autocommit=autocommit)
    try:
        cursor = conn.cursor()
        yield cursor
        if not autocommit:
            conn.commit()
    except Exception:
        if not autocommit:
            conn.rollback()
        raise
    finally:
        conn.close()


def check_db_health(database: str = DB_MASTER) -> bool:
    """Verifies database connectivity."""
    try:
        with db_cursor(database=database) as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        return True
    except Exception as exc:
        print(f"[DB HEALTH ERROR] {exc}")
        return False


def ensure_auth_tables() -> None:
    """
    Ensures dbo.userDetails and dbo.userSessions exist in CUMI_MACHINE_MASTER.
    Preserves any existing dbo.userDetails schema without destructive alterations.
    """
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            IF OBJECT_ID(N'dbo.[{USER_DETAILS_TABLE}]', N'U') IS NULL
            BEGIN
                CREATE TABLE dbo.[{USER_DETAILS_TABLE}] (
                    id INT IDENTITY(1,1) PRIMARY KEY,
                    name VARCHAR(100) NOT NULL,
                    email VARCHAR(150) NOT NULL UNIQUE,
                    pwd VARCHAR(250) NOT NULL,
                    role VARCHAR(30) NOT NULL
                );
            END
            """
        )

        cursor.execute(
            f"""
            IF OBJECT_ID(N'dbo.[{USER_SESSIONS_TABLE}]', N'U') IS NULL
            BEGIN
                CREATE TABLE dbo.[{USER_SESSIONS_TABLE}] (
                    id BIGINT IDENTITY(1,1) PRIMARY KEY,
                    user_id INT NOT NULL,
                    session_id VARCHAR(64) NOT NULL UNIQUE,
                    refresh_token_hash VARCHAR(128) NOT NULL,
                    role VARCHAR(30) NOT NULL,
                    is_revoked BIT NOT NULL DEFAULT 0,
                    expires_at DATETIME2(3) NOT NULL,
                    created_at DATETIME2(3) NOT NULL DEFAULT CAST(DATEADD(MINUTE, 330, SYSUTCDATETIME()) AS DATETIME2(3)),
                    last_refreshed_at DATETIME2(3) NULL,
                    revoked_at DATETIME2(3) NULL,
                    user_agent VARCHAR(255) NULL,
                    ip_address VARCHAR(64) NULL
                );

                CREATE INDEX IX_{USER_SESSIONS_TABLE}_UserActive
                    ON dbo.[{USER_SESSIONS_TABLE}] (user_id, is_revoked, expires_at);
            END
            """
        )
