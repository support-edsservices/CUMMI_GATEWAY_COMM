# backend/datalogging/config/db_config.py

from contextlib import contextmanager
from typing import Iterator

import pyodbc

from config.settings import (
    DB_HISTORY,
    DB_LOGIN_TIMEOUT_SECONDS,
    DB_PWD,
    DB_UID,
    SERVER_NAME,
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


def build_connection_string(database: str) -> str:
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


def get_connection(database: str, autocommit: bool = False) -> pyodbc.Connection:
    """Opens a pyodbc connection to the requested SQL Server database."""
    return pyodbc.connect(
        build_connection_string(database),
        autocommit=autocommit,
        timeout=DB_LOGIN_TIMEOUT_SECONDS,
    )


@contextmanager
def db_cursor(database: str, autocommit: bool = False) -> Iterator[pyodbc.Cursor]:
    """Yields a cursor; commits on success and rolls back on error."""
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


def ensure_database(database: str) -> None:
    """Creates the given SQL Server database if it does not exist yet."""
    conn = get_connection(database="master", autocommit=True)
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT DB_ID(?);", (database,))
        row = cursor.fetchone()
        if not row or row[0] is None:
            safe_name = database.replace("]", "]]")
            cursor.execute(f"CREATE DATABASE [{safe_name}];")
    finally:
        conn.close()


def ensure_history_database() -> None:
    """Creates the history database (DB_HISTORY) if it does not exist yet."""
    ensure_database(DB_HISTORY)