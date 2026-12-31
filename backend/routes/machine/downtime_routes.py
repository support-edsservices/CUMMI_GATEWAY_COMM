# backend/routes/machine/downtime_routes.py
"""
Downtime analysis: how much time each machine lost, when it was lost, and every single stop.

The numbers come from the same blocks as the Machine Timeline page, so both pages always agree:
  one stop   = one continuous Idle or Stopped block inside the selected dates and shift
  lost time  = Idle + Stopped
  recorded   = Running + Idle + Stopped
Disconnected time is NOT lost time: nobody knows what the machine did then, so it is reported
on its own. Status is logged every HISTORY_SAMPLE_SECONDS, so shorter stops cannot be seen.
"""

from datetime import date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from config.db_config import db_cursor
from config.settings import (
    DAY_OVERALL_SHIFT_TYPE,
    HISTORY_DB,
    HISTORY_MAX_RANGE_DAYS,
    HISTORY_SAMPLE_SECONDS,
    SHIFT_TYPES,
)
from routes.machine.machine_common import AUTH_DEPS, load_machines, now_local
from routes.timeline.timeline_routes import (
    TS,
    _build_machine_timeline,
    _col_expr,
    _get_shift_windows_for_date,
    _resolve_columns,
    _table_name,
)

router = APIRouter(prefix="/api/downtime", tags=["Downtime"], dependencies=AUTH_DEPS)

LOST_STATES = ("Idle", "Stopped")
MAX_STOPS = 2000  # only the longest ones are sent when there are more

Window = tuple[datetime, datetime]
Block = tuple[datetime, datetime, str]


def selected_windows(d_from: date, d_to: date, shift_type: int, now: datetime) -> list[Window]:
    """
    The time of one shift on every selected day, up to now. Windows that touch are joined
    (Day Overall 06:00 -> 06:00), so a stop over the day change stays one stop.
    """
    windows: list[Window] = []
    for offset in range((d_to - d_from).days + 1):
        for w in _get_shift_windows_for_date(d_from + timedelta(days=offset)):
            if w["shift_type"] != shift_type or w["start"] >= now:
                continue
            end = min(w["end"], now)
            if windows and w["start"] <= windows[-1][1]:
                windows[-1] = (windows[-1][0], max(windows[-1][1], end))
            else:
                windows.append((w["start"], end))
    return windows


def clip_blocks(segments: list[dict[str, Any]], windows: list[Window]) -> list[Block]:
    """Keeps only the parts of the timeline segments that are inside the windows (both sorted)."""
    blocks: list[Block] = []
    first = 0
    for seg in segments:
        seg_start, seg_end = datetime.fromisoformat(seg["start"]), datetime.fromisoformat(seg["end"])
        while first < len(windows) and windows[first][1] <= seg_start:
            first += 1
        for w_start, w_end in windows[first:]:
            if w_start >= seg_end:
                break
            blocks.append((max(seg_start, w_start), min(seg_end, w_end), seg["state"]))
    return blocks


def shift_hours(windows: list[Window]) -> list[int]:
    """Hours of the day inside the shift, in shift order: Shift 1 06:00-14:30 -> 6, 7 ... 14."""
    hours: list[int] = []
    for start, end in windows:
        hour = start.replace(minute=0, second=0, microsecond=0)
        while hour < end and len(hours) < 24:
            if hour.hour not in hours:
                hours.append(hour.hour)
            hour += timedelta(hours=1)
    return hours


def add_to_hours(by_hour: dict[int, dict[str, float]], block: Block) -> None:
    start, end, state = block
    while start < end:
        next_hour = start.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        part_end = min(end, next_hour)
        by_hour[start.hour][state] += (part_end - start).total_seconds()
        start = part_end


def last_recorded(cursor: Any, machines: list[dict[str, Any]]) -> str | None:
    """Time of the newest sample with a real machine status, to help when the dates are empty."""
    newest: datetime | None = None
    for m in machines:
        table = _table_name(m["machine_id"])
        cols = _resolve_columns(cursor, table, m["prefix"])
        if cols is None:
            continue
        status, on = _col_expr(cols["machine_status"]), _col_expr(cols["on_status"])
        cursor.execute(
            f"""
            SELECT MAX([{TS}]) AS ts
            FROM dbo.[{table}]
            WHERE {status} IN ('Running', 'Idle', 'Stopped') OR ({status} IS NULL AND {on} IS NOT NULL);
            """
        )
        ts = cursor.fetchone().ts
        if ts and (newest is None or ts > newest):
            newest = ts
    return newest.strftime("%Y-%m-%dT%H:%M:%S") if newest else None


def summarize(name_and_id: dict[str, Any], blocks: list[Block]) -> dict[str, Any]:
    """Totals of one machine (or of the whole plant when the blocks of all machines are given)."""
    seconds = {"Running": 0.0, "Idle": 0.0, "Stopped": 0.0, "Disconnected": 0.0}
    stops = []
    for start, end, state in blocks:
        duration = (end - start).total_seconds()
        seconds[state] += duration
        if state in LOST_STATES:
            stops.append(duration)
    lost = seconds["Idle"] + seconds["Stopped"]
    recorded = lost + seconds["Running"]
    return {
        **name_and_id,
        "running_s": round(seconds["Running"]),
        "idle_s": round(seconds["Idle"]),
        "stopped_s": round(seconds["Stopped"]),
        "disconnected_s": round(seconds["Disconnected"]),
        "lost_s": round(lost),
        "recorded_s": round(recorded),
        "lost_pct": round(lost / recorded * 100, 1) if recorded else None,
        "stops": len(stops),
        "longest_s": round(max(stops, default=0)),
        "average_s": round(sum(stops) / len(stops)) if stops else 0,
    }


@router.get("")
def downtime(
    from_date: date = Query(..., alias="from", description="YYYY-MM-DD"),
    to_date: date = Query(..., alias="to", description="YYYY-MM-DD"),
    shift_type: int = Query(DAY_OVERALL_SHIFT_TYPE),
) -> dict[str, Any]:
    if to_date < from_date:
        raise HTTPException(status_code=400, detail="'To' date must not be before the 'From' date.")
    if (to_date - from_date).days >= HISTORY_MAX_RANGE_DAYS:
        raise HTTPException(
            status_code=400, detail=f"Select {HISTORY_MAX_RANGE_DAYS} days or less."
        )
    if shift_type not in SHIFT_TYPES:
        raise HTTPException(status_code=400, detail="Unknown shift.")

    now = now_local().replace(microsecond=0)
    try:
        machines = load_machines()
        shifts = _get_shift_windows_for_date(from_date)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read the machine or shift setup: {exc}")
    if shift_type not in {s["shift_type"] for s in shifts}:
        raise HTTPException(
            status_code=400, detail=f"{SHIFT_TYPES[shift_type]} has no valid timing in Shift Entry."
        )

    windows = selected_windows(from_date, to_date, shift_type, now)
    hours = shift_hours(windows)
    by_hour = {h: {state: 0.0 for state in LOST_STATES} for h in hours}
    items: list[dict[str, Any]] = []
    all_blocks: list[Block] = []
    stops: list[dict[str, Any]] = []
    last_data: str | None = None

    try:
        with db_cursor(database=HISTORY_DB) as cursor:
            for m in machines if windows else []:
                who = {"machine_id": m["machine_id"], "name": m["name"]}
                try:
                    timeline = _build_machine_timeline(cursor, m, windows[0][0], windows[-1][1])
                except Exception as exc:
                    items.append({**summarize(who, []), "error": str(exc)})
                    continue
                blocks = clip_blocks(timeline["segments"], windows)
                all_blocks += blocks
                items.append({**summarize(who, blocks), "error": None})
                for i, block in enumerate(blocks):
                    start, end, state = block
                    if state not in LOST_STATES:
                        continue
                    add_to_hours(by_hour, block)
                    stops.append(
                        {
                            **who,
                            "state": state,
                            "start": start.strftime("%Y-%m-%dT%H:%M:%S"),
                            "end": end.strftime("%Y-%m-%dT%H:%M:%S"),
                            "duration_s": round((end - start).total_seconds()),
                            # The block reaches this moment, so the machine is still not running
                            "ongoing": end >= now,
                            # The data ends here, so the real stop may be longer
                            "data_lost_after": i + 1 < len(blocks)
                            and blocks[i + 1][0] == end
                            and blocks[i + 1][2] == "Disconnected",
                        }
                    )
            if not any(i["recorded_s"] for i in items):
                last_data = last_recorded(cursor, machines)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read history database: {exc}")

    items.sort(key=lambda i: (-i["lost_s"], -i["recorded_s"], i["machine_id"]))
    stops.sort(key=lambda s: (-s["duration_s"], s["start"], s["machine_id"]))
    return {
        "from": from_date.isoformat(),
        "to": to_date.isoformat(),
        "shift_type": shift_type,
        "shift_name": SHIFT_TYPES[shift_type],
        "available_shifts": [
            {
                "shift_type": s["shift_type"],
                "name": s["name"],
                "scheduled_min": round((s["end"] - s["start"]).total_seconds() / 60, 1),
            }
            for s in shifts
        ],
        "sample_seconds": HISTORY_SAMPLE_SECONDS,
        "total": summarize({}, all_blocks),
        "machines": items,
        "by_hour": [
            {
                "hour": h,
                "idle_s": round(by_hour[h]["Idle"]),
                "stopped_s": round(by_hour[h]["Stopped"]),
            }
            for h in hours
        ],
        "stops": stops[:MAX_STOPS],
        "last_data": last_data,
    }
