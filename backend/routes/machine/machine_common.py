# backend/routes/machine/machine_common.py
"""Helpers shared by the live and history routes (machine master, source JSON, state logic)."""

import json
import logging
import math
import re
import threading
import time
from datetime import date, datetime, timedelta
from datetime import time as dtime
from typing import Any

from config.db_config import db_cursor
from config.settings import (
    DAY_OVERALL_SHIFT_TYPE,
    DAYWISE_CACHE_SECONDS,
    DAYWISE_TABLE,
    DB_MASTER,
    DB_OPTIMIZER,
    LOCAL_TZ,
    MACHINE_FIELDS,
    MACHINE_MASTER_TABLE,
    SOURCE_FILE_TEMPLATE,
    SHIFT_CONFIG_CACHE_SECONDS,
    SHIFT_EFFICIENCY_BASIS,
    SHIFT_TYPES,
    SOURCE_FOLDER,
    STATUS_ACTIVE_VALUE,
    ShiftTable,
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


# ---------------------------------------------------------------------------
# Daywise / shift-wise totals (MachineOptimizer.dbo.MachineDataDayWise)
# ---------------------------------------------------------------------------
_daywise_cache: tuple[date, float, dict[int, dict[int, tuple[float, float]]]] | None = None
_daywise_lock = threading.Lock()


def seconds_to_minutes(seconds: float | None) -> float:
    return round((seconds or 0.0) / 60.0, 1)


def shift_summary(
    shift_type: int,
    uptime_s: float,
    runtime_s: float,
    scheduled_min: float | None = None,
) -> dict[str, Any]:
    """
    Uptime / run for one shift (or the whole day) in minutes.
    utilization_pct (efficiency) = run / scheduled shift time. When the shift has no valid
    timing in ShiftDetails it falls back to run / uptime and says so in 'basis'.
    """
    uptime_min = seconds_to_minutes(uptime_s)
    runtime_min = seconds_to_minutes(runtime_s)
    run_vs_uptime = utilization_pct(runtime_s or 0.0, uptime_s or 0.0)

    if scheduled_min is None:
        basis, efficiency = "uptime", run_vs_uptime
    else:
        basis = "shift"
        efficiency = (
            round(min(100.0, (runtime_s or 0.0) / 60.0 / scheduled_min * 100.0), 1)
            if scheduled_min > 0
            else 0.0
        )

    return {
        "shift_type": shift_type,
        "name": SHIFT_TYPES.get(shift_type, f"Shift type {shift_type}"),
        "scheduled_min": round(scheduled_min, 1) if scheduled_min is not None else None,
        "uptime_min": uptime_min,
        "runtime_min": runtime_min,
        "idle_min": round(max(uptime_min - runtime_min, 0.0), 1),
        "utilization_pct": efficiency,        # run / shift total (or / uptime when basis == 'uptime')
        "run_vs_uptime_pct": run_vs_uptime,   # kept for reference
        "basis": basis,                       # 'shift' | 'uptime'
    }


def load_daywise(day: date) -> dict[int, dict[int, tuple[float, float]]]:
    """
    {Machine_ID: {shiftType: (uptime_seconds, runtime_seconds)}} for one date, all machines in ONE query.
    MAX() per (machine, shift) protects against duplicate rows (the table has no unique key).
    Raises when the optimizer database/table is unavailable - callers decide how to degrade.
    """
    global _daywise_cache
    now = time.monotonic()
    with _daywise_lock:
        cached = _daywise_cache
    if cached and cached[0] == day and now - cached[1] < DAYWISE_CACHE_SECONDS:
        return cached[2]

    if not SAFE_IDENT.match(DAYWISE_TABLE):
        raise ValueError(f"Unsafe daywise table name: {DAYWISE_TABLE!r}")

    with db_cursor(database=DB_OPTIMIZER) as cursor:
        cursor.execute(
            f"""
            SELECT [Machine_ID]            AS machine_id,
                   [shiftType]             AS shift_type,
                   MAX([Uptime])           AS uptime_s,
                   MAX([runtime])          AS runtime_s
            FROM dbo.[{DAYWISE_TABLE}]
            WHERE [Date] = ?
            GROUP BY [Machine_ID], [shiftType];
            """,
            (day,),
        )
        rows = cursor.fetchall()

    data: dict[int, dict[int, tuple[float, float]]] = {}
    for r in rows:
        if r.machine_id is None or r.shift_type is None:
            continue
        data.setdefault(int(r.machine_id), {})[int(r.shift_type)] = (
            float(r.uptime_s or 0),
            float(r.runtime_s or 0),
        )

    with _daywise_lock:
        _daywise_cache = (day, now, data)
    return data


def load_daywise_range(
    d_from: date, d_to: date, shift_type: int
) -> dict[int, dict[date, tuple[float, float]]]:
    """
    {Machine_ID: {date: (uptime_seconds, runtime_seconds)}} for ONE shiftType over a date range.
    MAX() per (machine, date) protects against duplicate rows (the table has no unique key).
    """
    if not SAFE_IDENT.match(DAYWISE_TABLE):
        raise ValueError(f"Unsafe daywise table name: {DAYWISE_TABLE!r}")

    with db_cursor(database=DB_OPTIMIZER) as cursor:
        cursor.execute(
            f"""
            SELECT [Machine_ID]   AS machine_id,
                   [Date]         AS report_date,
                   MAX([Uptime])  AS uptime_s,
                   MAX([runtime]) AS runtime_s
            FROM dbo.[{DAYWISE_TABLE}]
            WHERE [Date] >= ? AND [Date] <= ? AND [shiftType] = ?
            GROUP BY [Machine_ID], [Date];
            """,
            (d_from, d_to, shift_type),
        )
        rows = cursor.fetchall()

    data: dict[int, dict[date, tuple[float, float]]] = {}
    for r in rows:
        if r.machine_id is None or r.report_date is None:
            continue
        day = r.report_date.date() if isinstance(r.report_date, datetime) else r.report_date
        data.setdefault(int(r.machine_id), {})[day] = (float(r.uptime_s or 0), float(r.runtime_s or 0))
    return data


_shift_rows_cache: tuple[float, list[dict[str, Any]]] | None = None


def _norm_shift_name(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (name or "").strip().lower())


def _load_shift_rows() -> list[dict[str, Any]]:
    """ShiftDetails rows (cached briefly - the shift setup rarely changes)."""
    global _shift_rows_cache
    now = time.monotonic()
    with _daywise_lock:
        cached = _shift_rows_cache
    if cached and now - cached[0] < SHIFT_CONFIG_CACHE_SECONDS:
        return cached[1]

    if not SAFE_IDENT.match(ShiftTable):
        raise ValueError(f"Unsafe shift table name: {ShiftTable!r}")
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            SELECT [Shiftname], [IsTodayNextDay],
                   [shiftStartTimeHours], [shiftStartTimeMinutes],
                   [shiftEndTimeHours], [shiftEndTimeMinutes]
            FROM dbo.[{ShiftTable}]
            ORDER BY [ID];
            """
        )
        rows = [
            {
                "name": str(r.Shiftname or ""),
                "next_day": str(r.IsTodayNextDay or "").strip().lower() == "nextday",
                "sh": int(r.shiftStartTimeHours or 0),
                "sm": int(r.shiftStartTimeMinutes or 0),
                "eh": int(r.shiftEndTimeHours or 0),
                "em": int(r.shiftEndTimeMinutes or 0),
            }
            for r in cursor.fetchall()
        ]
    with _daywise_lock:
        _shift_rows_cache = (now, rows)
    return rows


def load_shift_windows(
    day: date, now: datetime | None = None, basis: str | None = None
) -> dict[int, float]:
    """
    {shiftType: scheduled minutes} for `day`, from ShiftDetails.
      Day Overall 00:00 -> 00:00 NextDay = 1440 min (24 h)
    SHIFT_EFFICIENCY_BASIS='elapsed' counts only the part of the shift that has already passed;
    pass basis='full' to always get the whole shift length (used by the history reports).
    Shifts that are not configured, not mapped, or whose end is not after the start are left out
    (the caller then falls back to uptime for them).
    """
    now = now or now_local()
    basis = (basis or SHIFT_EFFICIENCY_BASIS).lower()
    by_name = {_norm_shift_name(n): t for t, n in SHIFT_TYPES.items()}
    windows: dict[int, float] = {}
    for r in _load_shift_rows():
        shift_type = by_name.get(_norm_shift_name(r["name"]))
        if shift_type is None:
            continue
        start = datetime.combine(day, dtime(r["sh"] % 24, r["sm"] % 60))
        end_day = day + timedelta(days=1) if r["next_day"] else day
        end = datetime.combine(end_day, dtime(r["eh"] % 24, r["em"] % 60))
        if end <= start:
            continue
        if basis == "elapsed":
            end = min(end, now)
        windows[shift_type] = max((end - start).total_seconds() / 60.0, 0.0)
    return windows


def day_and_shifts(
    shift_data: dict[int, tuple[float, float]],
    scheduled: dict[int, float] | None = None,
    live_on_s: float | None = None,
    live_run_s: float | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """
    Builds (day, shifts) for one machine.
    day    -> the 'Day Overall' row from the optimizer table (source 'optimizer').
              If that row does not exist yet, falls back to the live JSON counters (source 'live'),
              or zeros (source 'none'). Shifts are NOT summed for the fallback, because
              General Shift overlaps Shift 1/2/3.
    shifts -> every shift row of the day, ordered by shiftType.
    Efficiency of each = run / its scheduled shift time (see shift_summary).
    """
    scheduled = scheduled or {}
    shifts = [shift_summary(t, *shift_data[t], scheduled.get(t)) for t in sorted(shift_data)]

    if DAY_OVERALL_SHIFT_TYPE in shift_data:
        source, up, run = "optimizer", *shift_data[DAY_OVERALL_SHIFT_TYPE]
    elif live_on_s or live_run_s:
        source, up, run = "live", live_on_s or 0.0, live_run_s or 0.0
    else:
        source, up, run = "none", 0.0, 0.0

    day = shift_summary(DAY_OVERALL_SHIFT_TYPE, up, run, scheduled.get(DAY_OVERALL_SHIFT_TYPE))
    return {"source": source, **day}, shifts