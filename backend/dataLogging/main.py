# backend/datalogging/main.py
"""
Machine data logging service.

Every LOG_INTERVAL_SECONDS (on exact clock boundaries) it:
  1. Reads the machine list from CUMI_MACHINE_MASTER_GATEWAY.dbo.MACHINE_MASTER
  2. For each machine reads <SOURCE_FOLDER>/S1N{Tag_No}.json
  3. Keeps only the parameters that start with the machine's prefix (e.g. "M01_")
  4. Stores the machine state and available parameters as one row, stamped with
     the rounded timestamp, in <DB_HISTORY>.dbo.S1N{Machine_ID}.

Run from this folder:   python main.py
"""

import json
import logging
import math
import re
import signal
import sys
import threading
import time
from datetime import datetime, timedelta
from logging.handlers import RotatingFileHandler
from typing import Any

from config.db_config import db_cursor, ensure_history_database
from config.settings import (
    DAYWISE_BACKFILL_DAYS,
    DAYWISE_INTERVAL_SECONDS,
    DAYWISE_TABLE,
    DB_GATEWAY,
    DB_HISTORY,
    DB_OPTIMIZER,
    HISTORY_STATUS_COLUMN,
    HISTORY_TABLE_TEMPLATE,
    LOCAL_TZ,
    LOG_DIR,
    LOG_FILE_NAME,
    LOG_INTERVAL_SECONDS,
    LOG_ONLY_WHEN_ONLINE,
    MACHINE_MASTER_TABLE,
    ON_STATUS_SUFFIX,
    RUN_STATUS_SUFFIX,
    SOURCE_FILE_TEMPLATE,
    SOURCE_FOLDER,
    SOURCE_STALE_AFTER_SECONDS,
    TIMESTAMP_COLUMN,
)
from daywise_aggregator import run_daywise_cycle

log = logging.getLogger("datalogging")

_stop = threading.Event()
_schema_cache: dict[str, set[str]] = {}  # table name -> known column names (lowercase)
_history_db_ready = False

_INVALID_COLUMN_CHARS = re.compile(r"[^0-9A-Za-z_]")


# ---------------------------------------------------------------------------
# Setup & scheduling
# ---------------------------------------------------------------------------
def setup_logging() -> None:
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

    log.setLevel(logging.INFO)
    log.addHandler(console)
    log.addHandler(file_handler)


def next_slot(interval: int) -> datetime:
    """Next interval boundary (aware, local time), counted from local midnight."""
    now = datetime.now(LOCAL_TZ)
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    elapsed = (now - midnight).total_seconds()
    slots = int(elapsed // interval) + 1
    return midnight + timedelta(seconds=slots * interval)


def sleep_until(target: datetime) -> None:
    """Sleeps in short steps so Ctrl+C / service stop is handled quickly."""
    while not _stop.is_set():
        remaining = (target - datetime.now(LOCAL_TZ)).total_seconds()
        if remaining <= 0:
            return
        _stop.wait(min(remaining, 1.0))


# ---------------------------------------------------------------------------
# Machine master & source JSON
# ---------------------------------------------------------------------------
def load_machines() -> list[dict[str, Any]]:
    """Reads the machine list on every cycle, so machines added from the UI are picked up."""
    with db_cursor(database=DB_GATEWAY) as cursor:
        cursor.execute(
            f"""
            SELECT [Machine_ID], [Tag_No], [Machine_name], [prefix], [input] AS [input_count]
            FROM dbo.[{MACHINE_MASTER_TABLE}]
            ORDER BY [Machine_ID];
            """
        )
        rows = cursor.fetchall()

    machines: list[dict[str, Any]] = []
    for row in rows:
        prefix = (row.prefix or "").strip()
        try:
            input_count = int(row.input_count)
        except (TypeError, ValueError):
            input_count = 0
        if input_count not in (1, 2):
            log.warning(
                "Machine_ID %s skipped: input must be 1 or 2 in %s.",
                row.Machine_ID,
                MACHINE_MASTER_TABLE,
            )
            continue
        if row.Tag_No is None or not prefix:
            log.warning(
                "Machine_ID %s skipped: Tag_No or prefix is empty in %s.",
                row.Machine_ID,
                MACHINE_MASTER_TABLE,
            )
            continue
        machines.append(
            {
                "machine_id": int(row.Machine_ID),
                "tag_no": int(row.Tag_No),
                "name": (row.Machine_name or "").strip(),
                "prefix": prefix,
                "input_count": input_count,
            }
        )
    return machines


def read_source(tag_no: int) -> tuple[dict[str, Any] | None, float | None]:
    """Reads S1N{tag_no}.json and returns its modification time."""
    primary = SOURCE_FOLDER / SOURCE_FILE_TEMPLATE.format(tag_no=tag_no)
    path = primary
    if not path.exists() and path.suffix:
        path = path.with_suffix("")
    if not path.exists():
        log.warning("Source file not found for Tag_No %s: %s", tag_no, primary)
        return None, None

    for attempt in range(3):  # the file may be mid-write by the gateway program
        try:
            with open(path, "r", encoding="utf-8-sig") as fh:
                data = json.load(fh)
            if isinstance(data, dict):
                return data, path.stat().st_mtime
            log.warning("%s does not contain a JSON object.", path.name)
            return None, None
        except (json.JSONDecodeError, OSError) as exc:
            if attempt == 2:
                log.warning("Could not read %s: %s", path.name, exc)
                return None, None
            time.sleep(0.2)
    return None, None


def to_float(value: Any) -> float | None:
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def extract_parameters(data: dict[str, Any], prefix: str) -> dict[str, float | None]:
    """Returns {column_name: value} for every parameter starting with '<prefix>_'."""
    params = data.get("parameters")
    if not isinstance(params, dict):
        return {}

    marker = prefix.upper() + "_"
    result: dict[str, float | None] = {}
    seen: set[str] = set()
    for key, value in params.items():
        if not str(key).upper().startswith(marker):
            continue
        column = _INVALID_COLUMN_CHARS.sub("_", str(key))
        if column.lower() in seen:
            continue
        seen.add(column.lower())
        result[column] = to_float(value)
    return result


def derive_machine_status(
    source_connected: bool,
    prefix: str,
    values: dict[str, float | None],
    input_count: int,
) -> str:
    """Maps source connectivity and configured ON/RUN inputs to the stored state."""
    if not source_connected:
        return "Disconnected"

    normalized_values = {key.upper(): value for key, value in values.items()}
    on_status = to_float(normalized_values.get(f"{prefix}_{ON_STATUS_SUFFIX}".upper()))
    run_status = to_float(normalized_values.get(f"{prefix}_{RUN_STATUS_SUFFIX}".upper()))

    if input_count == 1:
        single_status = run_status if run_status is not None else on_status
        if single_status is None:
            return "Disconnected"
        return "Running" if single_status == 1 else "Stopped"

    if input_count != 2 or on_status is None or run_status is None:
        return "Disconnected"
    if on_status != 1:
        return "Stopped"
    return "Running" if run_status == 1 else "Idle"


# ---------------------------------------------------------------------------
# Storage
# ---------------------------------------------------------------------------
def _load_columns(cursor: Any, table: str) -> set[str]:
    cursor.execute(
        """
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = ?;
        """,
        (table,),
    )
    return {str(r[0]).lower() for r in cursor.fetchall()}


def sync_schema(cursor: Any, table: str, columns: list[str]) -> None:
    """Creates the machine table if missing and adds any parameter columns it does not have yet."""
    known = _schema_cache.get(table)
    if known is None:
        cursor.execute(
            f"""
            IF OBJECT_ID(N'dbo.[{table}]', N'U') IS NULL
                CREATE TABLE dbo.[{table}] (
                    [{TIMESTAMP_COLUMN}] DATETIME2(0) NOT NULL PRIMARY KEY,
                    [{HISTORY_STATUS_COLUMN}] VARCHAR(20) NULL
                );
            """
        )
        known = _load_columns(cursor, table)
        _schema_cache[table] = known

    if HISTORY_STATUS_COLUMN.lower() not in known:
        cursor.execute(
            f"ALTER TABLE dbo.[{table}] ADD [{HISTORY_STATUS_COLUMN}] VARCHAR(20) NULL;"
        )
        known.add(HISTORY_STATUS_COLUMN.lower())

    missing = [c for c in columns if c.lower() not in known]
    if missing:
        cursor.execute(
            f"ALTER TABLE dbo.[{table}] ADD "
            + ", ".join(f"[{c}] FLOAT NULL" for c in missing)
            + ";"
        )
        known.update(c.lower() for c in missing)
        log.info("Table %s: added %d new column(s): %s", table, len(missing), ", ".join(missing))


def log_machine(machine: dict[str, Any], ts: datetime) -> bool:
    """Stores one row for the machine. Returns True if a row was written (or already existed)."""
    label = f"{machine['name'] or 'Machine'} (ID {machine['machine_id']}, Tag {machine['tag_no']})"

    data, modified_at = read_source(machine["tag_no"])
    source_status_online = (
        data is not None
        and str(data.get("status") or "").strip().lower() == "online"
    )
    source_age_seconds = (
        max(0.0, time.time() - modified_at)
        if modified_at is not None
        else None
    )
    source_connected = (
        source_status_online
        and source_age_seconds is not None
        and source_age_seconds <= SOURCE_STALE_AFTER_SECONDS
    )
    if data is not None and LOG_ONLY_WHEN_ONLINE and not source_connected:
        log.warning(
            "%s source is offline or stale (status='%s', age=%s); storing status without parameter values.",
            label,
            data.get("status"),
            int(source_age_seconds) if source_age_seconds is not None else "unknown",
        )

    values = (
        extract_parameters(data, machine["prefix"])
        if data is not None and (source_connected or not LOG_ONLY_WHEN_ONLINE)
        else {}
    )
    machine_status = derive_machine_status(
        source_connected,
        machine["prefix"],
        values,
        machine["input_count"],
    )
    if source_connected and not values:
        log.warning(
            "%s has no parameter values for this sample; storing status '%s'.",
            label,
            machine_status,
        )

    table = HISTORY_TABLE_TEMPLATE.format(machine_id=machine["machine_id"])
    columns = list(values.keys())
    parameter_columns_sql = (
        ", " + ", ".join(f"[{c}]" for c in columns)
        if columns
        else ""
    )
    parameter_placeholders = ", " + ", ".join("?" for _ in columns) if columns else ""

    try:
        with db_cursor(database=DB_HISTORY) as cursor:
            sync_schema(cursor, table, columns)
            # IF NOT EXISTS keeps one row per timestamp even if a slot is ever processed twice
            cursor.execute(
                f"""
                IF NOT EXISTS (SELECT 1 FROM dbo.[{table}] WHERE [{TIMESTAMP_COLUMN}] = ?)
                    INSERT INTO dbo.[{table}]
                        ([{TIMESTAMP_COLUMN}], [{HISTORY_STATUS_COLUMN}]{parameter_columns_sql})
                    VALUES (?, ?{parameter_placeholders});
                """,
                (ts, ts, machine_status, *values.values()),
            )
    except Exception:
        _schema_cache.pop(table, None)  # force a schema re-check next cycle
        raise
    return True


def run_cycle(slot: datetime) -> None:
    global _history_db_ready
    ts = slot.replace(tzinfo=None)  # rounded timestamp, naive IST for DATETIME2
    stamp = ts.strftime("%Y-%m-%d %H:%M:%S")

    try:
        if not _history_db_ready:
            ensure_history_database()
            _history_db_ready = True
        machines = load_machines()
    except Exception as exc:
        log.error("Cycle %s skipped: %s", stamp, exc)
        return

    stored = 0
    for machine in machines:
        if _stop.is_set():
            break
        try:
            if log_machine(machine, ts):
                stored += 1
        except Exception as exc:
            log.error(
                "Machine_ID %s (Tag %s): storing failed: %s",
                machine["machine_id"],
                machine["tag_no"],
                exc,
            )

    log.info("Cycle %s: stored %d/%d machine(s).", stamp, stored, len(machines))


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
def _daywise_worker(interval: int) -> None:
    """Runs daywise shift aggregation independently on DAYWISE_INTERVAL_SECONDS."""
    log.info(
        "Daywise aggregation started | interval=%ss | backfill=%sd | target=%s.dbo.%s",
        interval,
        DAYWISE_BACKFILL_DAYS,
        DB_OPTIMIZER,
        DAYWISE_TABLE,
    )
    if not _stop.is_set():
        try:
            run_daywise_cycle()
        except Exception as exc:
            log.error("Daywise initial cycle failed: %s", exc)

    while not _stop.is_set():
        slot = next_slot(interval)
        sleep_until(slot)
        if _stop.is_set():
            break

        started = time.monotonic()
        try:
            run_daywise_cycle(slot)
        except Exception as exc:
            log.error("Daywise cycle %s failed: %s", slot.strftime("%Y-%m-%d %H:%M:%S"), exc)
        took = time.monotonic() - started
        if took >= interval:
            log.warning(
                "Daywise cycle took %.1fs (interval %ss); at least one slot was skipped.",
                took,
                interval,
            )


def main() -> None:
    setup_logging()

    interval = int(LOG_INTERVAL_SECONDS)
    if interval < 1:
        log.error("LOG_INTERVAL_SECONDS must be at least 1.")
        sys.exit(1)

    daywise_interval = int(DAYWISE_INTERVAL_SECONDS)
    if daywise_interval < 1:
        log.error("DAYWISE_INTERVAL_SECONDS must be at least 1.")
        sys.exit(1)

    for sig_name in ("SIGINT", "SIGTERM", "SIGBREAK"):
        sig = getattr(signal, sig_name, None)
        if sig is not None:
            signal.signal(sig, lambda *_: _stop.set())

    log.info(
        "Data logging started | interval=%ss | source=%s | history DB=%s",
        interval,
        SOURCE_FOLDER,
        DB_HISTORY,
    )

    daywise_thread = threading.Thread(
        target=_daywise_worker,
        args=(daywise_interval,),
        name="daywise-aggregator",
        daemon=True,
    )
    daywise_thread.start()

    while not _stop.is_set():
        slot = next_slot(interval)
        sleep_until(slot)
        if _stop.is_set():
            break

        started = time.monotonic()
        run_cycle(slot)
        took = time.monotonic() - started
        if took >= interval:
            log.warning(
                "Cycle took %.1fs (interval %ss); at least one slot was skipped.",
                took,
                interval,
            )

    daywise_thread.join(timeout=5.0)
    log.info("Data logging stopped.")


if __name__ == "__main__":
    main()