# backend/routes/timeline/timeline_routes.py
"""
Machine Status Timeline routes.

Reads raw logged rows from MACHINE_HISTORY.dbo.S1N{Machine_ID} using the
[MachineStatus] column (Running | Idle | Stopped | Disconnected) and merges
contiguous samples into timeline segments. Falls back to ON_STATUS / RUN_STATUS
only if [MachineStatus] is not present on a legacy table.
"""

from datetime import date, datetime, time, timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from config.db_config import db_cursor
from config.settings import (
    DAY_OVERALL_SHIFT_TYPE,
    HISTORY_DB,
    HISTORY_MAX_RANGE_DAYS,
    HISTORY_SAMPLE_SECONDS,
    HISTORY_TABLE_PREFIX,
    HISTORY_TIMESTAMP_COLUMN,
    MACHINE_FIELDS,
    SHIFT_TYPES,
)
from routes.machine.machine_common import (
    AUTH_DEPS,
    SAFE_IDENT,
    _load_shift_rows,
    _norm_shift_name,
    derive_state,
    load_machines,
    now_local,
    to_number,
)

router = APIRouter(
    prefix="/api/machine-timeline",
    tags=["Machine Timeline"],
    dependencies=AUTH_DEPS,
)

TS = HISTORY_TIMESTAMP_COLUMN
STATUS_COLUMN = "MachineStatus"


class TimelineRequest(BaseModel):
    machine_ids: list[int] | None = None
    start_dt: str | None = None    # "YYYY-MM-DD HH:MM:SS" or "YYYY-MM-DDTHH:MM"
    end_dt: str | None = None      # "YYYY-MM-DD HH:MM:SS" or "YYYY-MM-DDTHH:MM"
    date: str | None = None        # fallback YYYY-MM-DD when using shift_type
    shift_type: int | None = None  # 1=Day Overall, 2=General Shift, 3=Shift 1, 4=Shift 2, 5=Shift 3


def _table_name(machine_id: int) -> str:
    table = HISTORY_TABLE_PREFIX.format(machine_id=machine_id)
    if not SAFE_IDENT.match(table):
        raise HTTPException(status_code=500, detail="Invalid history table name.")
    return table


def _resolve_columns(
    cursor: Any, table: str, prefix: str
) -> dict[str, str | None] | None:
    """
    Resolves [MachineStatus] (and fallback ON_STATUS / RUN_STATUS) for dbo.S1N{machine_id}.
    Returns None when the history table does not exist yet.
    """
    cursor.execute(
        """
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = ?;
        """,
        (table,),
    )
    existing = {str(r[0]).lower(): str(r[0]) for r in cursor.fetchall()}
    if TS.lower() not in existing:
        return None

    return {
        "machine_status": existing.get(STATUS_COLUMN.lower()),
        "on_status": existing.get(f"{prefix}_{MACHINE_FIELDS['on_status']}".lower()),
        "run_status": existing.get(f"{prefix}_{MACHINE_FIELDS['run_status']}".lower()),
    }


def _col_expr(column: str | None) -> str:
    if not column:
        return "NULL"
    return f"[{column.replace(']', ']]')}]"


def _normalize_machine_status(
    raw_status: Any,
    on_val: Any = None,
    run_val: Any = None,
) -> str:
    """
    Normalizes [MachineStatus] values ('running', 'idle', 'stopped', 'disconnected')
    to canonical UI states: Running | Idle | Stopped | Disconnected.
    """
    if raw_status is not None:
        cleaned = str(raw_status).strip().lower()
        if cleaned in ("running", "run"):
            return "Running"
        if cleaned == "idle":
            return "Idle"
        if cleaned in ("stopped", "stop", "off"):
            return "Stopped"
        if cleaned in ("disconnected", "offline", "disconnect"):
            return "Disconnected"

    # Fallback if [MachineStatus] is NULL or column didn't exist on older rows
    on_num = to_number(on_val)
    run_num = to_number(run_val)
    if on_num is not None or run_num is not None:
        state = derive_state(on_num, run_num)
        return "Disconnected" if state == "Offline" else state

    return "Disconnected"


def _get_shift_windows_for_date(target_day: date) -> list[dict[str, Any]]:
    by_name = {_norm_shift_name(n): t for t, n in SHIFT_TYPES.items()}
    windows: list[dict[str, Any]] = []
    for r in _load_shift_rows():
        st = by_name.get(_norm_shift_name(r["name"]))
        if st is None:
            continue
        start = datetime.combine(target_day, time(r["sh"] % 24, r["sm"] % 60))
        end_day = target_day + timedelta(days=1) if r["next_day"] else target_day
        end = datetime.combine(end_day, time(r["eh"] % 24, r["em"] % 60))
        if end > start:
            windows.append(
                {
                    "shift_type": st,
                    "name": SHIFT_TYPES[st],
                    "start": start,
                    "end": end,
                }
            )
    windows.sort(key=lambda x: x["shift_type"])
    return windows


def _resolve_window(payload: TimelineRequest) -> tuple[datetime, datetime]:
    """Resolves exact [start, end] from explicit timestamps or (date + shift_type)."""
    now = now_local()
    if payload.start_dt and payload.end_dt:
        try:
            start = datetime.fromisoformat(payload.start_dt.replace("T", " "))
            end = datetime.fromisoformat(payload.end_dt.replace("T", " "))
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid start_dt or end_dt format.")
        if end <= start:
            raise HTTPException(status_code=400, detail="'end_dt' must be after 'start_dt'.")
        if (end - start).days > HISTORY_MAX_RANGE_DAYS:
            raise HTTPException(
                status_code=400,
                detail=f"Timeline range cannot exceed {HISTORY_MAX_RANGE_DAYS} days.",
            )
        return start, end

    try:
        target_day = date.fromisoformat(payload.date) if payload.date else now.date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Date must be in YYYY-MM-DD format.")

    st = payload.shift_type or DAY_OVERALL_SHIFT_TYPE
    for w in _get_shift_windows_for_date(target_day):
        if w["shift_type"] == st:
            return w["start"], w["end"]

    start = datetime.combine(target_day, time.min)
    return start, start + timedelta(days=1)


def _build_machine_timeline(
    cursor: Any,
    machine: dict[str, Any],
    start: datetime,
    end: datetime,
) -> dict[str, Any]:
    """
    Builds continuous Running | Idle | Stopped | Disconnected segments across [start, end].
    Each 2-minute sample carries its state continuously until the next logged sample unless
    an actual logging outage (> 2.5x sample interval) occurs.
    """
    now = now_local()
    effective_end = min(end, now)
    total_window_s = max((end - start).total_seconds(), 1.0)
    sample_interval_s = max(float(HISTORY_SAMPLE_SECONDS), 120.0)
    gap_threshold_s = sample_interval_s * 2.5  # 300s (5 mins) for 2-minute logging

    summary = {"Running": 0.0, "Idle": 0.0, "Stopped": 0.0, "Disconnected": 0.0}

    if effective_end <= start:
        return {
            "machine_id": machine["machine_id"],
            "name": machine["name"],
            "prefix": machine["prefix"],
            "total_window_s": round(total_window_s, 1),
            "segments": [],
            "summary_s": summary,
        }

    table = _table_name(machine["machine_id"])
    cols = _resolve_columns(cursor, table, machine["prefix"])

    def full_disconnected() -> dict[str, Any]:
        dur = (effective_end - start).total_seconds()
        summary["Disconnected"] = round(dur, 1)
        return {
            "machine_id": machine["machine_id"],
            "name": machine["name"],
            "prefix": machine["prefix"],
            "total_window_s": round(total_window_s, 1),
            "segments": [
                {
                    "state": "Disconnected",
                    "start": start.strftime("%Y-%m-%d %H:%M:%S"),
                    "end": effective_end.strftime("%Y-%m-%d %H:%M:%S"),
                    "duration_s": round(dur, 1),
                }
            ],
            "summary_s": summary,
        }

    if cols is None:
        return full_disconnected()

    status_expr = _col_expr(cols["machine_status"])
    on_expr = _col_expr(cols["on_status"])
    run_expr = _col_expr(cols["run_status"])

    # Include the last sample right before `start` so the state at shift start is known
    cursor.execute(
        f"""
        SELECT TOP 1 [{TS}] AS ts,
               {status_expr} AS machine_status,
               {on_expr}     AS on_status,
               {run_expr}    AS run_status
        FROM dbo.[{table}]
        WHERE [{TS}] >= ? AND [{TS}] < ?
        ORDER BY [{TS}] DESC;
        """,
        (start - timedelta(seconds=gap_threshold_s), start),
    )
    prev_row = cursor.fetchone()

    cursor.execute(
        f"""
        SELECT [{TS}] AS ts,
               {status_expr} AS machine_status,
               {on_expr}     AS on_status,
               {run_expr}    AS run_status
        FROM dbo.[{table}]
        WHERE [{TS}] >= ? AND [{TS}] <= ?
        ORDER BY [{TS}] ASC;
        """,
        (start, effective_end),
    )
    rows = cursor.fetchall()

    if not rows and not prev_row:
        return full_disconnected()

    raw_blocks: list[tuple[datetime, datetime, str]] = []

    # Handle start of window -> first sample in window
    if rows:
        first_ts: datetime = rows[0].ts
        first_state = _normalize_machine_status(
            rows[0].machine_status, rows[0].on_status, rows[0].run_status
        )
        if first_ts > start:
            if prev_row is not None and (first_ts - prev_row.ts).total_seconds() <= gap_threshold_s:
                prev_state = _normalize_machine_status(
                    prev_row.machine_status, prev_row.on_status, prev_row.run_status
                )
                raw_blocks.append((start, first_ts, prev_state))
            elif (first_ts - start).total_seconds() <= gap_threshold_s:
                raw_blocks.append((start, first_ts, first_state))
            else:
                raw_blocks.append((start, first_ts, "Disconnected"))
    elif prev_row is not None:
        # Only a prior boundary sample exists within threshold
        prev_state = _normalize_machine_status(
            prev_row.machine_status, prev_row.on_status, prev_row.run_status
        )
        hold_end = min(prev_row.ts + timedelta(seconds=sample_interval_s), effective_end)
        if hold_end > start:
            raw_blocks.append((start, hold_end, prev_state))
        if effective_end > hold_end:
            raw_blocks.append((hold_end, effective_end, "Disconnected"))

    # Span each sample continuously to the next sample
    for idx, r in enumerate(rows):
        cur_ts: datetime = r.ts
        cur_state = _normalize_machine_status(
            r.machine_status, r.on_status, r.run_status
        )
        nxt_ts: datetime = rows[idx + 1].ts if idx + 1 < len(rows) else effective_end
        delta_s = (nxt_ts - cur_ts).total_seconds()

        if delta_s <= 0:
            continue

        if delta_s > gap_threshold_s:
            # Hold the logged state for one full 2-minute logging period, then Disconnected
            hold_end = min(cur_ts + timedelta(seconds=sample_interval_s), nxt_ts)
            if hold_end > cur_ts:
                raw_blocks.append((cur_ts, hold_end, cur_state))
            if nxt_ts > hold_end:
                raw_blocks.append((hold_end, nxt_ts, "Disconnected"))
        else:
            # Continuous solid bar across the entire 2-minute interval
            raw_blocks.append((cur_ts, nxt_ts, cur_state))

    # Merge adjacent blocks with identical state
    merged: list[dict[str, Any]] = []
    for b_start, b_end, b_state in raw_blocks:
        dur = (b_end - b_start).total_seconds()
        if dur <= 0:
            continue
        summary[b_state] += dur
        if merged and merged[-1]["state"] == b_state:
            merged[-1]["end"] = b_end.strftime("%Y-%m-%d %H:%M:%S")
            merged[-1]["duration_s"] = round(merged[-1]["duration_s"] + dur, 1)
        else:
            merged.append(
                {
                    "state": b_state,
                    "start": b_start.strftime("%Y-%m-%d %H:%M:%S"),
                    "end": b_end.strftime("%Y-%m-%d %H:%M:%S"),
                    "duration_s": round(dur, 1),
                }
            )

    return {
        "machine_id": machine["machine_id"],
        "name": machine["name"],
        "prefix": machine["prefix"],
        "total_window_s": round(total_window_s, 1),
        "segments": merged,
        "summary_s": {k: round(v, 1) for k, v in summary.items()},
    }

# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@router.get("/machines")
def timeline_machines() -> dict[str, Any]:
    """Returns all machines from MACHINE_MASTER for the sidebar checklist."""
    try:
        machines = load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")
    return {"machines": machines}


@router.get("/shift-windows")
def timeline_shift_windows(
    date_str: str | None = Query(None, alias="date", description="YYYY-MM-DD (default today)"),
) -> dict[str, Any]:
    """Returns shift start/end timestamps for the selected date."""
    try:
        target = date.fromisoformat(date_str) if date_str else now_local().date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Date must be in YYYY-MM-DD format.")

    try:
        windows = _get_shift_windows_for_date(target)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Shift Details: {exc}")

    return {
        "date": target.isoformat(),
        "shifts": [
            {
                "shift_type": w["shift_type"],
                "name": w["name"],
                "start_dt": w["start"].strftime("%Y-%m-%dT%H:%M"),
                "end_dt": w["end"].strftime("%Y-%m-%dT%H:%M"),
            }
            for w in windows
        ],
    }


@router.post("/segments")
def timeline_segments(payload: TimelineRequest) -> dict[str, Any]:
    """Returns merged Running / Idle / Stopped / Disconnected segments from [MachineStatus]."""
    start, end = _resolve_window(payload)
    try:
        machines = load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")

    if payload.machine_ids:
        selected = set(payload.machine_ids)
        machines = [m for m in machines if m["machine_id"] in selected]

    results: list[dict[str, Any]] = []
    try:
        with db_cursor(database=HISTORY_DB) as cursor:
            for m in machines:
                try:
                    results.append(_build_machine_timeline(cursor, m, start, end))
                except Exception as exc:
                    results.append(
                        {
                            "machine_id": m["machine_id"],
                            "name": m["name"],
                            "prefix": m["prefix"],
                            "error": str(exc),
                            "segments": [],
                            "summary_s": {
                                "Running": 0.0,
                                "Idle": 0.0,
                                "Stopped": 0.0,
                                "Disconnected": 0.0,
                            },
                        }
                    )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read history database: {exc}")

    return {
        "start_dt": start.strftime("%Y-%m-%d %H:%M:%S"),
        "end_dt": end.strftime("%Y-%m-%d %H:%M:%S"),
        "machines": results,
    }