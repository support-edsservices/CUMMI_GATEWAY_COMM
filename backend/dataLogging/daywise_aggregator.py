# backend/dataLogging/daywise_aggregator.py
"""
Daywise & shift-wise machine uptime / runtime aggregator.

Every DAYWISE_INTERVAL_SECONDS it:
  1. Reads machines from CUMI_MACHINE_MASTER_GATEWAY.dbo.MACHINE_MASTER
  2. Reads shift definitions from CUMI_MACHINE_MASTER_GATEWAY.dbo.ShiftDetails
  3. For today and the previous DAYWISE_BACKFILL_DAYS days, reads each machine's
     history table (MACHINE_HISTORY.dbo.S1N{Machine_ID}) within each shift's
     [start, end] window for every completed prior-day shift and every shift
     started today. Missing history samples are stored as zero totals.
     Counter resets are handled safely.
  4. Upserts the totals into MachineOptimizer.dbo.MachineDataDayWise

Can also be run standalone:
  python daywise_aggregator.py --once
  python daywise_aggregator.py
"""

import argparse
from bisect import bisect_left, bisect_right
from datetime import date, datetime, timedelta
import logging
from logging.handlers import RotatingFileHandler
import re
import signal
import sys
import threading
import time
from typing import Any

from config.db_config import db_cursor, ensure_database
from config.settings import (
    DAYWISE_BACKFILL_DAYS,
    DAYWISE_INTERVAL_SECONDS,
    DAYWISE_TABLE,
    DB_GATEWAY,
    DB_HISTORY,
    DB_OPTIMIZER,
    HISTORY_TABLE_TEMPLATE,
    LOCAL_TZ,
    LOG_DIR,
    LOG_FILE_NAME,
    MACHINE_MASTER_TABLE,
    ON_TIME_SUFFIX,
    RUN_TIME_SUFFIX,
    SHIFT_DETAILS_TABLE,
    TIME_VALUE_IN_SECONDS,
    TIMESTAMP_COLUMN,
)

log = logging.getLogger("datalogging.daywise")

SHIFT_TYPE_MAP: dict[str, int] = {
    "Day Overall": 1,
    "General Shift": 2,
    "Shift 1": 3,
    "Shift 2": 4,
    "Shift 3": 5,
}

_SAFE_IDENT = re.compile(r"^[A-Za-z0-9_]+$")
_NON_ALNUM = re.compile(r"[^a-z0-9]")

_optimizer_ready = False
_stop = threading.Event()


def _normalize_shift_key(name: str) -> str:
    return _NON_ALNUM.sub("", name.strip().lower())


def _safe_identifier(name: str) -> str:
    if not _SAFE_IDENT.match(name):
        raise ValueError(f"Unsafe SQL identifier: {name!r}")
    return name


def ensure_daywise_storage() -> None:
    """Creates MachineOptimizer database and dbo.MachineDataDayWise table if missing."""
    global _optimizer_ready
    if _optimizer_ready:
        return

    ensure_database(DB_OPTIMIZER)
    table = _safe_identifier(DAYWISE_TABLE)
    with db_cursor(database=DB_OPTIMIZER) as cursor:
        cursor.execute(
            f"""
            IF OBJECT_ID(N'dbo.[{table}]', N'U') IS NULL
                CREATE TABLE dbo.[{table}] (
                    [Date] DATE,
                    [Machine_ID] INT,
                    [MachineName] VARCHAR(100),
                    [Uptime] INT,
                    [runtime] INT,
                    [shiftType] INT
                );
            """
        )
    _optimizer_ready = True


def load_machines_for_daywise() -> list[dict[str, Any]]:
    """Reads Machine_ID, Machine_name, and prefix from MACHINE_MASTER."""
    table = _safe_identifier(MACHINE_MASTER_TABLE)
    with db_cursor(database=DB_GATEWAY) as cursor:
        cursor.execute(
            f"""
            SELECT [Machine_ID], [Machine_name], [prefix]
            FROM dbo.[{table}]
            ORDER BY [Machine_ID];
            """
        )
        rows = cursor.fetchall()

    machines: list[dict[str, Any]] = []
    for row in rows:
        prefix = (row.prefix or "").strip()
        if not prefix or not _SAFE_IDENT.match(prefix):
            log.warning(
                "Daywise: Machine_ID %s skipped because prefix %r is empty or invalid.",
                row.Machine_ID,
                row.prefix,
            )
            continue
        machines.append(
            {
                "machine_id": int(row.Machine_ID),
                "name": (row.Machine_name or "").strip()[:100],
                "prefix": prefix,
            }
        )
    return machines


def load_shifts() -> list[dict[str, Any]]:
    """Reads ShiftDetails and maps Shiftname to shiftType (1..5)."""
    table = _safe_identifier(SHIFT_DETAILS_TABLE)
    with db_cursor(database=DB_GATEWAY) as cursor:
        cursor.execute(
            f"""
            SELECT [ID],
                   [Shiftname],
                   [IsTodayNextDay],
                   [shiftStartTimeHours],
                   [shiftStartTimeMinutes],
                   [shiftEndTimeHours],
                   [shiftEndTimeMinutes]
            FROM dbo.[{table}]
            ORDER BY [ID];
            """
        )
        rows = cursor.fetchall()

    shifts: list[dict[str, Any]] = []
    shift_types_by_name = {
        _normalize_shift_key(name): shift_type
        for name, shift_type in SHIFT_TYPE_MAP.items()
    }
    for row in rows:
        shift_name = (row.Shiftname or "").strip()
        shift_type = shift_types_by_name.get(_normalize_shift_key(shift_name))
        if shift_type is None:
            log.warning(
                "Daywise: Shift '%s' (ID=%s) has no shiftType mapping; skipping.",
                shift_name,
                row.ID,
            )
            continue

        is_next_day = str(row.IsTodayNextDay or "").strip().lower() == "nextday"
        shifts.append(
            {
                "id": int(row.ID),
                "name": shift_name,
                "shift_type": shift_type,
                "is_next_day": is_next_day,
                "start_hour": int(row.shiftStartTimeHours or 0),
                "start_minute": int(row.shiftStartTimeMinutes or 0),
                "end_hour": int(row.shiftEndTimeHours or 0),
                "end_minute": int(row.shiftEndTimeMinutes or 0),
            }
        )
    return shifts


def shift_window(shift_date: date, shift: dict[str, Any]) -> tuple[datetime, datetime] | None:
    """Computes naive local (start_dt, end_dt) for a given shift date."""
    start_dt = datetime(
        shift_date.year,
        shift_date.month,
        shift_date.day,
        shift["start_hour"],
        shift["start_minute"],
        0,
    )
    end_base = shift_date + timedelta(days=1) if shift["is_next_day"] else shift_date
    end_dt = datetime(
        end_base.year,
        end_base.month,
        end_base.day,
        shift["end_hour"],
        shift["end_minute"],
        0,
    )
    if end_dt <= start_dt:
        return None
    return start_dt, end_dt


def compute_counter_delta(values: list[float]) -> int:
    """
    Computes elapsed seconds from an ordered sequence of counter readings.

    When counters increase monotonically, this equals (last - first).
    If a counter resets mid-shift, positive increments across the reset are preserved.
    """
    if len(values) < 2:
        return 0
    total = 0.0
    prev = values[0]
    for cur in values[1:]:
        if cur >= prev:
            total += cur - prev
        else:
            total += cur
        prev = cur
    return int(round(total * TIME_VALUE_IN_SECONDS))


def _resolve_counter_columns(cursor: Any, table: str, prefix: str) -> tuple[str | None, str | None] | None:
    """Returns (on_time_col, run_time_col) if the history table exists, else None."""
    cursor.execute(
        """
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = ?;
        """,
        (table,),
    )
    existing = {str(r[0]).lower(): str(r[0]) for r in cursor.fetchall()}
    if not existing or TIMESTAMP_COLUMN.lower() not in existing:
        return None

    on_col = existing.get(f"{prefix}_{ON_TIME_SUFFIX}".lower())
    run_col = existing.get(f"{prefix}_{RUN_TIME_SUFFIX}".lower())
    return on_col, run_col


def _fetch_machine_history(
    cursor: Any,
    machine: dict[str, Any],
    min_dt: datetime,
    max_dt: datetime,
) -> list[tuple[datetime, float | None, float | None]]:
    """Fetches ordered (Timestamp, on_time, run_time) rows for one machine over [min_dt, max_dt]."""
    table = HISTORY_TABLE_TEMPLATE.format(machine_id=machine["machine_id"])
    _safe_identifier(table)

    cols = _resolve_counter_columns(cursor, table, machine["prefix"])
    if cols is None:
        return []
    on_col, run_col = cols
    if on_col is None and run_col is None:
        return []

    on_expr = f"CAST([{on_col}] AS FLOAT)" if on_col else "CAST(NULL AS FLOAT)"
    run_expr = f"CAST([{run_col}] AS FLOAT)" if run_col else "CAST(NULL AS FLOAT)"
    ts_col = _safe_identifier(TIMESTAMP_COLUMN)

    cursor.execute(
        f"""
        SELECT [{ts_col}] AS ts,
               {on_expr} AS on_time,
               {run_expr} AS run_time
        FROM dbo.[{table}]
        WHERE [{ts_col}] >= ? AND [{ts_col}] <= ?
        ORDER BY [{ts_col}] ASC;
        """,
        (min_dt, max_dt),
    )

    rows: list[tuple[datetime, float | None, float | None]] = []
    for r in cursor.fetchall():
        on_val = float(r.on_time) if r.on_time is not None else None
        run_val = float(r.run_time) if r.run_time is not None else None
        rows.append((r.ts, on_val, run_val))
    return rows


def _upsert_daywise_rows(records: list[tuple[date, int, str, int, int, int]]) -> None:
    """Upserts (Date, Machine_ID, MachineName, Uptime, runtime, shiftType) rows."""
    if not records:
        return

    table = _safe_identifier(DAYWISE_TABLE)
    sql = f"""
    IF EXISTS (
        SELECT 1 FROM dbo.[{table}]
        WHERE [Date] = ? AND [Machine_ID] = ? AND [shiftType] = ?
    )
        UPDATE dbo.[{table}]
        SET [MachineName] = ?, [Uptime] = ?, [runtime] = ?
        WHERE [Date] = ? AND [Machine_ID] = ? AND [shiftType] = ?;
    ELSE
        INSERT INTO dbo.[{table}]
            ([Date], [Machine_ID], [MachineName], [Uptime], [runtime], [shiftType])
        VALUES (?, ?, ?, ?, ?, ?);
    """

    with db_cursor(database=DB_OPTIMIZER) as cursor:
        for shift_date, machine_id, machine_name, uptime, runtime, shift_type in records:
            cursor.execute(
                sql,
                (
                    shift_date,
                    machine_id,
                    shift_type,
                    machine_name,
                    uptime,
                    runtime,
                    shift_date,
                    machine_id,
                    shift_type,
                    shift_date,
                    machine_id,
                    machine_name,
                    uptime,
                    runtime,
                    shift_type,
                ),
            )


def run_daywise_cycle(reference_dt: datetime | None = None) -> int:
    """
    Recomputes and stores daywise shift totals for the last DAYWISE_BACKFILL_DAYS + today.
    Returns the number of (Date, Machine_ID, shiftType) rows upserted.
    """
    global _optimizer_ready
    now_local = (
        reference_dt.replace(tzinfo=None)
        if reference_dt is not None
        else datetime.now(LOCAL_TZ).replace(tzinfo=None)
    )
    today = now_local.date()
    backfill_days = max(0, int(DAYWISE_BACKFILL_DAYS))
    target_dates = [today - timedelta(days=offset) for offset in range(backfill_days, -1, -1)]

    try:
        ensure_daywise_storage()
        machines = load_machines_for_daywise()
        shifts = load_shifts()
    except Exception as exc:
        _optimizer_ready = False
        log.error("Daywise cycle skipped during setup/master load: %s", exc)
        return 0

    if not machines or not shifts:
        log.info("Daywise cycle: nothing to process (machines=%d, shifts=%d).", len(machines), len(shifts))
        return 0

    # Build valid (date, shift, start_dt, end_dt) windows across the backfill range
    windows: list[tuple[date, dict[str, Any], datetime, datetime]] = []
    invalid_shifts: set[str] = set()
    for shift_date in target_dates:
        for shift in shifts:
            win = shift_window(shift_date, shift)
            if win is None:
                invalid_shifts.add(shift["name"])
                continue
            start_dt, end_dt = win
            if start_dt > now_local:
                continue  # shift has not started yet
            windows.append((shift_date, shift, start_dt, min(end_dt, now_local)))

    for name in sorted(invalid_shifts):
        log.warning(
            "Daywise: Shift '%s' has end time <= start time for its Today/NextDay setting; skipping.",
            name,
        )

    if not windows:
        return 0

    min_dt = min(w[2] for w in windows)
    max_dt = max(w[3] for w in windows)

    records_to_upsert: list[tuple[date, int, str, int, int, int]] = []
    try:
        with db_cursor(database=DB_HISTORY) as hist_cursor:
            for machine in machines:
                try:
                    history = _fetch_machine_history(hist_cursor, machine, min_dt, max_dt)
                except Exception as exc:
                    log.error(
                        "Daywise: failed reading history for Machine_ID %s: %s",
                        machine["machine_id"],
                        exc,
                    )
                    continue

                timestamps = [row[0] for row in history]
                for shift_date, shift, start_dt, end_dt in windows:
                    lo = bisect_left(timestamps, start_dt)
                    hi = bisect_right(timestamps, end_dt)
                    slice_rows = history[lo:hi]
                    on_values = [r[1] for r in slice_rows if r[1] is not None]
                    run_values = [r[2] for r in slice_rows if r[2] is not None]

                    uptime_s = compute_counter_delta(on_values)
                    runtime_s = compute_counter_delta(run_values)
                    records_to_upsert.append(
                        (
                            shift_date,
                            machine["machine_id"],
                            machine["name"],
                            uptime_s,
                            runtime_s,
                            shift["shift_type"],
                        )
                    )
    except Exception as exc:
        log.error("Daywise cycle failed reading %s: %s", DB_HISTORY, exc)
        return 0

    try:
        _upsert_daywise_rows(records_to_upsert)
    except Exception as exc:
        _optimizer_ready = False
        log.error("Daywise cycle failed writing %s.dbo.%s: %s", DB_OPTIMIZER, DAYWISE_TABLE, exc)
        return 0

    log.info(
        "Daywise cycle complete: upserted %d row(s) for dates %s..%s into %s.dbo.%s.",
        len(records_to_upsert),
        target_dates[0].isoformat(),
        target_dates[-1].isoformat(),
        DB_OPTIMIZER,
        DAYWISE_TABLE,
    )
    return len(records_to_upsert)


def _setup_standalone_logging() -> None:
    root_log = logging.getLogger("datalogging")
    if root_log.handlers:
        return
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    formatter = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")

    console = logging.StreamHandler(sys.stdout)
    console.setFormatter(formatter)

    file_handler = RotatingFileHandler(
        LOG_DIR / LOG_FILE_NAME,
        maxBytes=5 * 1024 * 1024,
        backupCount=5,
        encoding="utf-8",
    )
    file_handler.setFormatter(formatter)

    root_log.setLevel(logging.INFO)
    root_log.addHandler(console)
    root_log.addHandler(file_handler)


def _next_slot(interval: int) -> datetime:
    now = datetime.now(LOCAL_TZ)
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    elapsed = (now - midnight).total_seconds()
    slots = int(elapsed // interval) + 1
    return midnight + timedelta(seconds=slots * interval)


def _sleep_until(target: datetime) -> None:
    while not _stop.is_set():
        remaining = (target - datetime.now(LOCAL_TZ)).total_seconds()
        if remaining <= 0:
            return
        _stop.wait(min(remaining, 1.0))


def main() -> None:
    parser = argparse.ArgumentParser(description="Daywise shift uptime/runtime aggregator.")
    parser.add_argument("--once", action="store_true", help="Run a single backfill cycle and exit.")
    args = parser.parse_args()

    _setup_standalone_logging()

    if args.once:
        run_daywise_cycle()
        return

    interval = max(1, int(DAYWISE_INTERVAL_SECONDS))
    for sig_name in ("SIGINT", "SIGTERM", "SIGBREAK"):
        sig = getattr(signal, sig_name, None)
        if sig is not None:
            signal.signal(sig, lambda *_: _stop.set())

    log.info(
        "Daywise aggregator started | interval=%ss | backfill=%sd | target=%s.dbo.%s",
        interval,
        DAYWISE_BACKFILL_DAYS,
        DB_OPTIMIZER,
        DAYWISE_TABLE,
    )
    run_daywise_cycle()

    while not _stop.is_set():
        slot = _next_slot(interval)
        _sleep_until(slot)
        if _stop.is_set():
            break
        run_daywise_cycle(slot)
        time.sleep(0)

    log.info("Daywise aggregator stopped.")


if __name__ == "__main__":
    main()
