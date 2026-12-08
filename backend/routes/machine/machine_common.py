# backend/routes/machine/machine_common.py
"""Helpers shared by the live and history routes (machine master, source JSON, state logic)."""

import json
import logging
import math
import re
import time
from datetime import datetime
from typing import Any

from config.db_config import db_cursor
from config.settings import (
    DB_MASTER,
    LOCAL_TZ,
    MACHINE_FIELDS,
    MACHINE_MASTER_TABLE,
    SOURCE_FILE_TEMPLATE,
    SOURCE_FOLDER,
    STATUS_ACTIVE_VALUE,
    TIME_VALUE_IN_SECONDS,
)

log = logging.getLogger("machine")

SAFE_IDENT = re.compile(r"^[A-Za-z0-9_]+$")

# Put your existing auth dependency here to protect the routes, for example:
#   from fastapi import Depends
#   from routes.auth.auth_routes import get_current_user      # <- your real function name
#   AUTH_DEPS = [Depends(get_current_user)]
AUTH_DEPS: list = []


def now_local() -> datetime:
    """Current IST time as a naive datetime (matches the history table timestamps)."""
    return datetime.now(LOCAL_TZ).replace(tzinfo=None)


def to_number(value: Any) -> float | None:
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def is_active(value: float | None) -> bool | None:
    """True / False for a status value, None when the value is missing."""
    if value is None:
        return None
    return value == STATUS_ACTIVE_VALUE


def derive_state(on_value: float | None, run_value: float | None) -> str:
    """ON=1 & RUN=1 -> Running | ON=1 & RUN=0 -> Idle | ON=0 -> Stopped | no ON value -> Offline."""
    is_on = is_active(on_value)
    if is_on is None:
        return "Offline"
    if not is_on:
        return "Stopped"
    return "Running" if is_active(run_value) else "Idle"


def time_to_seconds(value: float | None) -> float:
    return round((value or 0.0) * TIME_VALUE_IN_SECONDS, 1)


def utilization_pct(run_seconds: float, on_seconds: float) -> float:
    if on_seconds <= 0:
        return 0.0
    return round(min(100.0, run_seconds / on_seconds * 100.0), 1)


def field_name(prefix: str, field: str) -> str:
    """('M01', 'on_time') -> 'M01_ON_TIME'"""
    return f"{prefix}_{MACHINE_FIELDS[field]}"


# ---------------------------------------------------------------------------
# Machine master
# ---------------------------------------------------------------------------
def load_machines(machine_id: int | None = None) -> list[dict[str, Any]]:
    sql = f"""
        SELECT [Machine_ID], [Tag_No], [Machine_name], [prefix]
        FROM dbo.[{MACHINE_MASTER_TABLE}]
    """
    params: tuple = ()
    if machine_id is not None:
        sql += " WHERE [Machine_ID] = ?"
        params = (machine_id,)
    sql += " ORDER BY [Machine_ID];"

    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(sql, params)
        rows = cursor.fetchall()

    machines: list[dict[str, Any]] = []
    for row in rows:
        prefix = (row.prefix or "").strip()
        if not SAFE_IDENT.match(prefix):
            log.warning("Machine_ID %s skipped: prefix is empty or invalid.", row.Machine_ID)
            continue
        machines.append(
            {
                "machine_id": int(row.Machine_ID),
                "tag_no": int(row.Tag_No) if row.Tag_No is not None else None,
                "name": (row.Machine_name or "").strip(),
                "prefix": prefix,
            }
        )
    return machines


# ---------------------------------------------------------------------------
# Source JSON (live instance)
# ---------------------------------------------------------------------------
def read_source(tag_no: int) -> tuple[dict[str, Any], datetime] | None:
    """Reads S1N{tag_no}.json. Returns (data, file_modified_time) or None if unavailable."""
    path = SOURCE_FOLDER / SOURCE_FILE_TEMPLATE.format(tag_no=tag_no)
    if not path.exists() and path.suffix:
        path = path.with_suffix("")
    if not path.exists():
        return None

    for attempt in range(3):  # the gateway may be writing the file at this moment
        try:
            modified = datetime.fromtimestamp(path.stat().st_mtime, LOCAL_TZ).replace(tzinfo=None)
            with open(path, "r", encoding="utf-8-sig") as fh:
                data = json.load(fh)
            return (data, modified) if isinstance(data, dict) else None
        except (json.JSONDecodeError, OSError) as exc:
            if attempt == 2:
                log.warning("Could not read %s: %s", path.name, exc)
                return None
            time.sleep(0.15)
    return None