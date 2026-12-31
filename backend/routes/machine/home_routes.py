# backend/routes/machine/home_routes.py
"""
The two panels at the bottom of the first page.

  GET /api/home/efficiency?view=day                         every hour of today
  GET /api/home/efficiency?view=month                       every date of this month
  GET /api/home/efficiency?view=custom&from=...&to=...      every date of the selected range
  GET /api/home/shifts                                      Shift 1 / 2 / 3 and the day total, all machines

Efficiency = run time / scheduled time, the same rule as the Machine Efficiency pages.
  month, custom, shifts -> MachineOptimizer.dbo.MachineDataDayWise
  day                   -> the RUN_TIME counter in the history tables, because the optimizer table has
                           no hours. The hours of a day add up to the 'Day Overall' run time of that table.

"Today" is the production day: it starts at the Day Overall start time of Shift Entry (06:00), so at
02:00 it is still yesterday's day and Shift 3 stays visible until it ends.
"""

import calendar
from datetime import date, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query

from config.db_config import db_cursor
from config.settings import (
    DAY_OVERALL_SHIFT_TYPE,
    HISTORY_DB,
    HISTORY_MAX_RANGE_DAYS,
    HISTORY_SAMPLE_SECONDS,
    MACHINE_FIELDS,
)
from routes.machine.efficiency_routes import (
    _machines_or_503,
    _pct,
    _range_or_503,
    _shift_context,
)
from routes.machine.machine_common import (
    AUTH_DEPS,
    load_daywise,
    load_shift_windows,
    now_local,
    time_to_seconds,
)
from routes.timeline.timeline_routes import (
    STATUS_COLUMN,
    TS,
    _col_expr,
    _get_shift_windows_for_date,
    _table_name,
)

router = APIRouter(prefix="/api/home", tags=["First Page"], dependencies=AUTH_DEPS)

# General Shift is left out: it overlaps Shift 1 and Shift 2
SUMMARY_SHIFT_TYPES = (3, 4, 5)
HOUR = timedelta(hours=1)
# Longer than this without a sample = the data was lost (same rule as the Machine Timeline)
MAX_GAP_SECONDS = max(HISTORY_SAMPLE_SECONDS, 120) * 2.5


def _day_window(day: date) -> tuple[datetime, datetime]:
    """Day Overall of one date from Shift Entry (06:00 -> 06:00), or midnight to midnight."""
    for w in _get_shift_windows_for_date(day):
        if w["shift_type"] == DAY_OVERALL_SHIFT_TYPE:
            return w["start"], w["end"]
    start = datetime.combine(day, datetime.min.time())
    return start, start + timedelta(days=1)


def _production_day(now: datetime) -> date:
    today = now.date()
    return today if now >= _day_window(today)[0] else today - timedelta(days=1)


def _setup_error(exc: Exception) -> HTTPException:
    return HTTPException(status_code=503, detail=f"Could not read Shift Details: {exc}")


# ---------------------------------------------------------------------------
# Efficiency of every hour (view=day)
# ---------------------------------------------------------------------------
def _hour_buckets(start: datetime, end: datetime) -> list[tuple[datetime, datetime]]:
    buckets = []
    while start < end:
        stop = min(start.replace(minute=0, second=0, microsecond=0) + HOUR, end)
        buckets.append((start, stop))
        start = stop
    return buckets


def _run_counter_rows(
    cursor: Any, machine: dict[str, Any], start: datetime, end: datetime
) -> list[tuple[datetime, float]]:
    """(time, RUN_TIME in seconds) of every connected sample, or [] when the machine has none."""
    table = _table_name(machine["machine_id"])
    cursor.execute(
        """
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = ?;
        """,
        (table,),
    )
    existing = {str(r[0]).lower(): str(r[0]) for r in cursor.fetchall()}
    run = existing.get(f"{machine['prefix']}_{MACHINE_FIELDS['run_time']}".lower())
    if run is None or TS.lower() not in existing:
        return []
    status = _col_expr(existing.get(STATUS_COLUMN.lower()))
    cursor.execute(
        f"""
        SELECT [{TS}] AS ts, CAST({_col_expr(run)} AS FLOAT) AS run_time
        FROM dbo.[{table}]
        WHERE [{TS}] >= ? AND [{TS}] <= ? AND {_col_expr(run)} IS NOT NULL
          AND ({status} IS NULL OR {status} <> 'Disconnected')
        ORDER BY [{TS}];
        """,
        (start, end),
    )
    return [(r.ts, time_to_seconds(r.run_time)) for r in cursor.fetchall()]


def hourly_efficiency(
    rows: list[tuple[datetime, float]], buckets: list[tuple[datetime, datetime]], now: datetime
) -> tuple[list[float | None], float]:
    """
    ([efficiency % of every hour], run seconds of the day). None = no data in that hour.
    What the counter gained between two samples is shared over the hours between them.
    """
    run_s = [0.0] * len(buckets)
    known = [False] * len(buckets)
    first = 0
    for (t0, v0), (t1, v1) in zip(rows, rows[1:]):
        gained = v1 - v0 if v1 >= v0 else v1  # a lower value means the counter was reset
        length = (t1 - t0).total_seconds()
        if length <= 0 or (gained == 0 and length > MAX_GAP_SECONDS):
            continue  # data was lost and the counter does not tell anything about it
        while first < len(buckets) and buckets[first][1] <= t0:
            first += 1
        for i in range(first, len(buckets)):
            start, stop = buckets[i]
            if start >= t1:
                break
            part = (min(t1, stop) - max(t0, start)).total_seconds()
            run_s[i] += gained * part / length
            known[i] = True

    last = rows[-1][0] if rows else None
    values: list[float | None] = []
    for i, (start, stop) in enumerate(buckets):
        # The hour that is still going on is compared with the minutes that have passed
        going_on = last is not None and start < last < stop and (now - last).total_seconds() <= MAX_GAP_SECONDS
        total = ((last if going_on else stop) - start).total_seconds()
        values.append(_pct(run_s[i], total) if known[i] else None)
    return values, sum(run_s)


def _day_view(machines: list[dict[str, Any]], now: datetime) -> dict[str, Any]:
    try:
        day = _production_day(now)
        start, end = _day_window(day)
    except Exception as exc:
        raise _setup_error(exc)

    buckets = _hour_buckets(start, end)
    rows_out = []
    try:
        with db_cursor(database=HISTORY_DB) as cursor:
            for m in machines:
                values, _ = hourly_efficiency(
                    _run_counter_rows(cursor, m, start, min(end, now)), buckets, now
                )
                rows_out.append(
                    {
                        "machine_id": m["machine_id"],
                        "name": m["name"],
                        "has_data": any(v is not None for v in values),
                        "values": values,
                    }
                )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read history database: {exc}")

    return {
        "period_label": day.strftime("%d %b %Y"),
        "points": [
            {"label": a.strftime("%H:%M"), "title": f"{a:%d %b}, {a:%H:%M} - {b:%H:%M}"}
            for a, b in buckets
        ],
        "machines": rows_out,
    }


# ---------------------------------------------------------------------------
# Efficiency of every date (view=month, view=custom)
# ---------------------------------------------------------------------------
def _dates_view(
    machines: list[dict[str, Any]], first: date, last: date, today: date, label_format: str
) -> dict[str, Any]:
    """Same values as the Day-wise Efficiency page: a date without data is 0, a future date is empty."""
    per_day, _ = _shift_context(DAY_OVERALL_SHIFT_TYPE, first)
    data = _range_or_503(first, last, DAY_OVERALL_SHIFT_TYPE)
    days = [first + timedelta(days=i) for i in range((last - first).days + 1)]
    rows_out = []
    for m in machines:
        per_date = data.get(m["machine_id"], {})
        rows_out.append(
            {
                "machine_id": m["machine_id"],
                "name": m["name"],
                "has_data": any(up or run for up, run in per_date.values()),
                "values": [
                    None if d > today else _pct(per_date.get(d, (0.0, 0.0))[1] / 60.0, per_day)
                    for d in days
                ],
            }
        )
    return {
        "period_label": f"{first:%d %b} - {last:%d %b %Y}",
        "points": [
            {"label": d.strftime(label_format).lstrip("0"), "title": d.strftime("%d %b %Y")} for d in days
        ],
        "machines": rows_out,
    }


@router.get("/efficiency")
def home_efficiency(
    view: Literal["day", "month", "custom"] = Query("day"),
    from_date: date | None = Query(None, alias="from", description="YYYY-MM-DD, only for custom"),
    to_date: date | None = Query(None, alias="to", description="YYYY-MM-DD, only for custom"),
) -> dict[str, Any]:
    now = now_local()
    machines = _machines_or_503()
    if view == "day":
        return _day_view(machines, now)

    today = now.date()
    if view == "month":
        last = today.replace(day=calendar.monthrange(today.year, today.month)[1])
        return _dates_view(machines, today.replace(day=1), last, today, "%d")

    if from_date is None or to_date is None:
        raise HTTPException(status_code=400, detail="Select both dates.")
    if to_date < from_date:
        raise HTTPException(status_code=400, detail="'To' date must not be before the 'From' date.")
    if (to_date - from_date).days >= HISTORY_MAX_RANGE_DAYS:
        raise HTTPException(status_code=400, detail=f"Select {HISTORY_MAX_RANGE_DAYS} days or less.")
    return _dates_view(machines, from_date, to_date, today, "%d %b")


# ---------------------------------------------------------------------------
# Shift summary
# ---------------------------------------------------------------------------
@router.get("/shifts")
def home_shifts() -> dict[str, Any]:
    """
    Every shift of today and the whole day, for all machines together (the 'Total Plant' rule):
    efficiency = run time of all machines / (shift time x number of machines).
    day_total is the 'Day Overall' row of the table, the same run time as the machine cards.
    """
    now = now_local()
    machines = _machines_or_503()
    try:
        day = _production_day(now)
        windows = {w["shift_type"]: w for w in _get_shift_windows_for_date(day)}
        scheduled = load_shift_windows(day, now)
    except Exception as exc:
        raise _setup_error(exc)
    try:
        daywise = load_daywise(day)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read the daywise table: {exc}")

    count = len(machines)

    def item(shift_type: int) -> dict[str, Any] | None:
        w = windows.get(shift_type)
        if w is None:
            return None  # no valid timing in Shift Entry
        run_min = (
            sum(daywise.get(m["machine_id"], {}).get(shift_type, (0.0, 0.0))[1] for m in machines) / 60.0
        )
        return {
            "shift_type": shift_type,
            "name": w["name"],
            "start": w["start"].strftime("%H:%M"),
            "end": w["end"].strftime("%H:%M"),
            "status": "upcoming" if now < w["start"] else "running" if now < w["end"] else "done",
            "efficiency_pct": _pct(run_min, scheduled.get(shift_type, 0.0) * count),
            "average_run_min": round(run_min / count, 1) if count else 0.0,
        }

    return {
        "date_label": day.strftime("%d %b %Y"),
        "machine_count": count,
        "shifts": [s for s in map(item, SUMMARY_SHIFT_TYPES) if s],
        "day_total": item(DAY_OVERALL_SHIFT_TYPE),
    }
