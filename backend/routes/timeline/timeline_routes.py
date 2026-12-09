# backend/routes/timeline/timeline_routes.py
"""
Machine Status Timeline routes.

Reads raw logged rows from MACHINE_HISTORY.dbo.S1N{Machine_ID} and converts them into
merged contiguous timeline segments:
  - Running      (ON=1, RUN=1)
  - Idle         (ON=1, RUN=0)
  - Stopped      (ON=0)
  - Disconnected (missing samples / polling gap > threshold / table missing)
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
)

router = APIRouter(
    prefix="/api/machine-timeline",
    tags=["Machine Timeline"],
    dependencies=AUTH_DEPS,
)

TS = HISTORY_TIMESTAMP_COLUMN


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


def _resolve_status_columns(
    cursor: Any, table: str, prefix: str
) -> tuple[str | None, str | None] | None:
    """Returns (on_status_col, run_status_col), or None if the history table does not exist."""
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
    on_col = existing.get(f"{prefix}_{MACHINE_FIELDS['on_status']}".lower())
    run_col = existing.get(f"{prefix}_{MACHINE_FIELDS['run_status']}".lower())
    return on_col, run_col


def _col_expr(column: str | None) -> str:
    if not column:
        return "CAST(NULL AS FLOAT)"
    return f"CAST([{column.replace(']', ']]')}] AS FLOAT)"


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


def _map_state(on_val: float | None, run_val: float | None) -> str:
    state = derive_state(on_val, run_val)
    return "Disconnected" if state == "Offline" else state


def _build_machine_timeline(
    cursor: Any,
    machine: dict[str, Any],
    start: datetime,
    end: datetime,
) -> dict[str, Any]:
    """Builds merged Running | Idle | Stopped | Disconnected segments for one machine."""
    now = now_local()
    effective_end = min(end, now)
    total_window_s = max((end - start).total_seconds(), 1.0)
    gap_threshold_s = max(HISTORY_SAMPLE_SECONDS * 2.5, 45.0)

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
    cols = _resolve_status_columns(cursor, table, machine["prefix"])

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

    on_col, run_col = cols
    cursor.execute(
        f"""
        SELECT [{TS}] AS ts,
               {_col_expr(on_col)}  AS on_status,
               {_col_expr(run_col)} AS run_status
        FROM dbo.[{table}]
        WHERE [{TS}] >= ? AND [{TS}] <= ?
        ORDER BY [{TS}] ASC;
        """,
        (start, effective_end),
    )
    rows = cursor.fetchall()
    if not rows:
        return full_disconnected()

    raw_blocks: list[tuple[datetime, datetime, str]] = []

    first_ts: datetime = rows[0].ts
    if (first_ts - start).total_seconds() > gap_threshold_s:
        raw_blocks.append((start, first_ts, "Disconnected"))
    elif first_ts > start:
        raw_blocks.append((start, first_ts, _map_state(rows[0].on_status, rows[0].run_status)))

    for idx, r in enumerate(rows):
        cur_ts: datetime = r.ts
        cur_state = _map_state(r.on_status, r.run_status)
        nxt_ts: datetime = rows[idx + 1].ts if idx + 1 < len(rows) else effective_end
        delta_s = (nxt_ts - cur_ts).total_seconds()

        if delta_s <= 0:
            continue

        if delta_s > gap_threshold_s:
            hold_end = min(cur_ts + timedelta(seconds=HISTORY_SAMPLE_SECONDS), nxt_ts)
            if hold_end > cur_ts:
                raw_blocks.append((cur_ts, hold_end, cur_state))
            if nxt_ts > hold_end:
                raw_blocks.append((hold_end, nxt_ts, "Disconnected"))
        else:
            raw_blocks.append((cur_ts, nxt_ts, cur_state))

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
    """Returns merged Running / Idle / Stopped / Disconnected segments from S1N{Machine_ID}."""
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