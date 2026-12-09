# backend/routes/machine/history_routes.py
"""
History / report values, read from MACHINE_HISTORY (one table per machine: S1N{Machine_ID}).

ON_TIME / RUN_TIME / ON_COUNT / RUN_COUNT are running counters. Each period total is the sum of
the positive steps between consecutive rows, and a counter that drops (daily reset) restarts from
its new value - so it is correct whether the counters reset every midnight or keep accumulating.
Status durations (running / idle / stopped) are counted from the logged samples.

The /daywise/... endpoints at the bottom read MachineOptimizer.dbo.MachineDataDayWise instead
(one row per machine, day and shift; Uptime / runtime in seconds). They return minutes, and every
percentage is taken against the scheduled total time of the selected shift from ShiftDetails
(Day Overall = 24 h per day), multiplied by the number of days in the range.
"""

from datetime import date, datetime, time, timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from config.db_config import db_cursor
from config.settings import (
    DAY_OVERALL_SHIFT_TYPE,
    HISTORY_DB,
    HISTORY_MAX_PAGE_SIZE,
    HISTORY_MAX_RANGE_DAYS,
    HISTORY_SAMPLE_SECONDS,
    HISTORY_TABLE_PREFIX,
    HISTORY_TIMESTAMP_COLUMN,
    MACHINE_FIELDS,
    SHIFT_TYPES,
    STATUS_ACTIVE_VALUE,
    TARGET_HOURS_PER_DAY,
    TIME_VALUE_IN_SECONDS,
)
from routes.machine.machine_common import (
    AUTH_DEPS,
    SAFE_IDENT,
    derive_state,
    is_active,
    load_daywise_range,
    load_machines,
    load_shift_windows,
    now_local,
    seconds_to_minutes,
    utilization_pct,
)

router = APIRouter(prefix="/api/machine-history", tags=["Machine History"], dependencies=AUTH_DEPS)

TS = HISTORY_TIMESTAMP_COLUMN
ACTIVE = float(STATUS_ACTIVE_VALUE)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def parse_range(date_from: str | None, date_to: str | None) -> tuple[date, date, datetime, datetime, int]:
    today = now_local().date()
    try:
        d_from = date.fromisoformat(date_from) if date_from else today
        d_to = date.fromisoformat(date_to) if date_to else d_from
    except ValueError:
        raise HTTPException(status_code=400, detail="Dates must be in YYYY-MM-DD format.")
    if d_to < d_from:
        raise HTTPException(status_code=400, detail="'date_to' must not be before 'date_from'.")
    days = (d_to - d_from).days + 1
    if days > HISTORY_MAX_RANGE_DAYS:
        raise HTTPException(status_code=400, detail=f"Date range is limited to {HISTORY_MAX_RANGE_DAYS} days.")
    start = datetime.combine(d_from, time.min)
    end = datetime.combine(d_to + timedelta(days=1), time.min)  # exclusive
    return d_from, d_to, start, end, days


def get_machine_or_404(machine_id: int) -> dict[str, Any]:
    machines = load_machines(machine_id)
    if not machines:
        raise HTTPException(status_code=404, detail=f"Machine_ID {machine_id} not found.")
    return machines[0]


def history_table(machine: dict[str, Any]) -> str:
    table = HISTORY_TABLE_PREFIX.format(machine_id=machine["machine_id"])
    if not SAFE_IDENT.match(table):
        raise HTTPException(status_code=500, detail="Invalid history table name.")
    return table


def resolve_columns(cursor: Any, table: str, prefix: str) -> dict[str, str | None] | None:
    """Maps each field (on_status, run_time ...) to its real column name, or None if the column is missing.
    Returns None when the table does not exist yet."""
    cursor.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = ?;",
        (table,),
    )
    existing = {str(r[0]).lower(): str(r[0]) for r in cursor.fetchall()}
    if TS.lower() not in existing:
        return None
    return {
        field: existing.get(f"{prefix}_{suffix}".lower())
        for field, suffix in MACHINE_FIELDS.items()
    }


def num(column: str | None) -> str:
    if not column:
        return "CAST(NULL AS FLOAT)"
    return f"CAST([{column.replace(']', ']]')}] AS FLOAT)"


def step(cur: str, prev: str) -> str:
    """Increase of a counter between two rows; a drop (reset) restarts from the new value."""
    return (
        f"CASE WHEN {prev} IS NULL OR {cur} IS NULL THEN 0 "
        f"WHEN {cur} >= {prev} THEN {cur} - {prev} ELSE {cur} END"
    )


def finish(raw: dict[str, Any]) -> dict[str, Any]:
    on_s = round((raw["d_on_t"] or 0) * TIME_VALUE_IN_SECONDS, 1)
    run_s = round((raw["d_run_t"] or 0) * TIME_VALUE_IN_SECONDS, 1)
    return {
        "samples": int(raw["samples"] or 0),
        "on_time_s": on_s,
        "run_time_s": run_s,
        "idle_time_s": round(max(on_s - run_s, 0.0), 1),
        "utilization_pct": utilization_pct(run_s, on_s),
        "on_count": int(round(raw["d_on_c"] or 0)),
        "run_count": int(round(raw["d_run_c"] or 0)),
        "running_s": int((raw["running_samples"] or 0) * HISTORY_SAMPLE_SECONDS),
        "idle_s": int((raw["idle_samples"] or 0) * HISTORY_SAMPLE_SECONDS),
        "stopped_s": int((raw["stopped_samples"] or 0) * HISTORY_SAMPLE_SECONDS),
    }


def sum_rows(rows: list[dict[str, Any]]) -> dict[str, Any]:
    totals = {
        "samples": 0, "on_time_s": 0.0, "run_time_s": 0.0, "idle_time_s": 0.0,
        "on_count": 0, "run_count": 0, "running_s": 0, "idle_s": 0, "stopped_s": 0,
    }
    for r in rows:
        for key in totals:
            totals[key] += r[key]
    totals["on_time_s"] = round(totals["on_time_s"], 1)
    totals["run_time_s"] = round(totals["run_time_s"], 1)
    totals["idle_time_s"] = round(totals["idle_time_s"], 1)
    totals["utilization_pct"] = utilization_pct(totals["run_time_s"], totals["on_time_s"])
    return totals


def aggregate(
    cursor: Any, machine: dict[str, Any], start: datetime, end: datetime, group: str
) -> list[dict[str, Any]]:
    """Per-day or per-hour totals for one machine between start (inclusive) and end (exclusive)."""
    table = history_table(machine)
    cols = resolve_columns(cursor, table, machine["prefix"])
    if cols is None:
        return []

    on_s, run_s = num(cols["on_status"]), num(cols["run_status"])
    on_t, run_t = num(cols["on_time"]), num(cols["run_time"])
    on_c, run_c = num(cols["on_count"]), num(cols["run_count"])
    bucket = "CAST(ts AS DATE)" if group == "day" else "DATEADD(HOUR, DATEDIFF(HOUR, 0, ts), 0)"

    sql = f"""
    WITH base AS (
        SELECT [{TS}] AS ts,
               {on_s} AS on_s, {run_s} AS run_s,
               {on_t} AS on_t, {run_t} AS run_t, {on_c} AS on_c, {run_c} AS run_c,
               LAG({on_t})  OVER (ORDER BY [{TS}]) AS p_on_t,
               LAG({run_t}) OVER (ORDER BY [{TS}]) AS p_run_t,
               LAG({on_c})  OVER (ORDER BY [{TS}]) AS p_on_c,
               LAG({run_c}) OVER (ORDER BY [{TS}]) AS p_run_c
        FROM dbo.[{table}]
        WHERE [{TS}] >= ? AND [{TS}] < ?
    ),
    d AS (
        SELECT ts, on_s, run_s,
               {bucket} AS bucket,
               {step('on_t', 'p_on_t')}   AS d_on_t,
               {step('run_t', 'p_run_t')} AS d_run_t,
               {step('on_c', 'p_on_c')}   AS d_on_c,
               {step('run_c', 'p_run_c')} AS d_run_c
        FROM base
    )
    SELECT bucket,
           COUNT(*) AS samples,
           SUM(CASE WHEN on_s = {ACTIVE} AND run_s = {ACTIVE} THEN 1 ELSE 0 END) AS running_samples,
           SUM(CASE WHEN on_s = {ACTIVE} AND (run_s IS NULL OR run_s <> {ACTIVE}) THEN 1 ELSE 0 END) AS idle_samples,
           SUM(CASE WHEN on_s IS NOT NULL AND on_s <> {ACTIVE} THEN 1 ELSE 0 END) AS stopped_samples,
           SUM(d_on_t) AS d_on_t, SUM(d_run_t) AS d_run_t,
           SUM(d_on_c) AS d_on_c, SUM(d_run_c) AS d_run_c
    FROM d
    WHERE ts >= ?
    GROUP BY bucket
    ORDER BY bucket;
    """
    # one extra day of look-back so the first row of the range has a previous row to compare with
    cursor.execute(sql, (start - timedelta(days=1), end, start))

    rows: list[dict[str, Any]] = []
    for r in cursor.fetchall():
        b = r.bucket
        label = b.strftime("%Y-%m-%d") if group == "day" else b.strftime("%Y-%m-%d %H:00")
        rows.append(
            {
                "bucket": label,
                **finish(
                    {
                        "samples": r.samples,
                        "running_samples": r.running_samples,
                        "idle_samples": r.idle_samples,
                        "stopped_samples": r.stopped_samples,
                        "d_on_t": r.d_on_t,
                        "d_run_t": r.d_run_t,
                        "d_on_c": r.d_on_c,
                        "d_run_c": r.d_run_c,
                    }
                ),
            }
        )
    return rows


def availability_pct(on_time_s: float, days: int) -> float:
    target = days * TARGET_HOURS_PER_DAY * 3600
    return round(min(100.0, on_time_s / target * 100.0), 1) if target > 0 else 0.0


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@router.get("/machines")
def history_machines() -> dict[str, Any]:
    """Machine list for the dropdown."""
    try:
        machines = load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")
    return {"machines": machines}


@router.get("/overview")
def history_overview(
    date_from: str | None = Query(None, description="YYYY-MM-DD (default today)"),
    date_to: str | None = Query(None, description="YYYY-MM-DD (default = date_from)"),
) -> dict[str, Any]:
    """Totals for every machine over the selected dates."""
    d_from, d_to, start, end, days = parse_range(date_from, date_to)
    try:
        machines = load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")

    results: list[dict[str, Any]] = []
    try:
        with db_cursor(database=HISTORY_DB) as cursor:
            for m in machines:
                entry: dict[str, Any] = {
                    "machine_id": m["machine_id"],
                    "tag_no": m["tag_no"],
                    "name": m["name"],
                    "prefix": m["prefix"],
                    "error": None,
                }
                try:
                    totals = sum_rows(aggregate(cursor, m, start, end, "day"))
                    totals["availability_pct"] = availability_pct(totals["on_time_s"], days)
                    entry.update(totals)
                except Exception as exc:  # one broken table must not break the whole report
                    entry.update(sum_rows([]), availability_pct=0.0, error=str(exc))
                results.append(entry)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read history database: {exc}")

    return {"date_from": d_from.isoformat(), "date_to": d_to.isoformat(), "days": days, "machines": results}


@router.get("/machine/{machine_id}")
def history_machine(
    machine_id: int,
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    group: str = Query("day", pattern="^(day|hour)$"),
) -> dict[str, Any]:
    """Totals plus per-day (or per-hour) buckets for one machine."""
    d_from, d_to, start, end, days = parse_range(date_from, date_to)
    machine = get_machine_or_404(machine_id)
    try:
        with db_cursor(database=HISTORY_DB) as cursor:
            buckets = aggregate(cursor, machine, start, end, group)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read history: {exc}")

    totals = sum_rows(buckets)
    totals["availability_pct"] = availability_pct(totals["on_time_s"], days)
    return {
        "machine": machine,
        "date_from": d_from.isoformat(),
        "date_to": d_to.isoformat(),
        "group": group,
        "totals": totals,
        "buckets": buckets,
    }


@router.get("/machine/{machine_id}/records")
def history_records(
    machine_id: int,
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1),
) -> dict[str, Any]:
    """Raw logged rows (newest first) with the derived machine state."""
    _, _, start, end, _ = parse_range(date_from, date_to)
    page_size = min(page_size, HISTORY_MAX_PAGE_SIZE)
    machine = get_machine_or_404(machine_id)
    table = history_table(machine)

    try:
        with db_cursor(database=HISTORY_DB) as cursor:
            cols = resolve_columns(cursor, table, machine["prefix"])
            if cols is None:
                return {"page": page, "page_size": page_size, "total": 0, "records": []}

            where = f"WHERE [{TS}] >= ? AND [{TS}] < ?"
            cursor.execute(f"SELECT COUNT(*) FROM dbo.[{table}] {where};", (start, end))
            total = int(cursor.fetchone()[0])

            cursor.execute(
                f"""
                SELECT [{TS}] AS ts,
                       {num(cols['on_status'])}  AS on_status,
                       {num(cols['run_status'])} AS run_status,
                       {num(cols['on_time'])}    AS on_time,
                       {num(cols['run_time'])}   AS run_time,
                       {num(cols['on_count'])}   AS on_count,
                       {num(cols['run_count'])}  AS run_count
                FROM dbo.[{table}]
                {where}
                ORDER BY [{TS}] DESC
                OFFSET ? ROWS FETCH NEXT ? ROWS ONLY;
                """,
                (start, end, (page - 1) * page_size, page_size),
            )
            rows = cursor.fetchall()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read history: {exc}")

    records = []
    for r in rows:
        on_time_s = round((r.on_time or 0) * TIME_VALUE_IN_SECONDS, 1)
        run_time_s = round((r.run_time or 0) * TIME_VALUE_IN_SECONDS, 1)
        records.append(
            {
                "timestamp": r.ts.strftime("%Y-%m-%d %H:%M:%S"),
                "state": derive_state(r.on_status, r.run_status),
                "is_on": is_active(r.on_status),
                "is_running": is_active(r.run_status),
                "on_time_s": on_time_s,
                "run_time_s": run_time_s,
                "idle_time_s": round(max(on_time_s - run_time_s, 0.0), 1),
                "on_count": r.on_count,
                "run_count": r.run_count,
            }
        )
    return {"page": page, "page_size": page_size, "total": total, "records": records}


# ---------------------------------------------------------------------------
# Daywise report (MachineOptimizer.dbo.MachineDataDayWise) - day / shift based
# ---------------------------------------------------------------------------
def _report_row(uptime_s: float, run_s: float, window_min: float) -> dict[str, Any]:
    """Minutes plus each value as a percentage of the shift's total time (window_min)."""
    up = (uptime_s or 0.0) / 60.0
    run = (run_s or 0.0) / 60.0
    idle = max(window_min - run, 0.0)  # Total non-running time in the shift

    def pct(minutes: float) -> float:
        return round(min(100.0, minutes / window_min * 100.0), 1) if window_min > 0 else 0.0

    up_pct = pct(up)
    run_pct = pct(run)
    idle_pct = round(max(100.0 - run_pct, 0.0), 1) if window_min > 0 else 0.0

    return {
        "uptime_min": seconds_to_minutes(uptime_s),
        "runtime_min": seconds_to_minutes(run_s),
        "idle_min": round(idle, 1),
        "uptime_pct": up_pct,
        "run_pct": run_pct,
        "idle_pct": idle_pct,
    }

def _shift_context(shift_type: int, first_day: date) -> tuple[float, list[dict[str, Any]]]:
    """(scheduled minutes per day for the shift, list of configured shifts for the dropdown)."""
    if shift_type not in SHIFT_TYPES:
        raise HTTPException(status_code=400, detail=f"Unknown shift_type {shift_type}.")
    try:
        windows = load_shift_windows(first_day, basis="full")
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Shift Details: {exc}")
    per_day = windows.get(shift_type, TARGET_HOURS_PER_DAY * 60.0)
    available = [
        {"shift_type": t, "name": SHIFT_TYPES[t], "scheduled_min": round(windows[t], 1)}
        for t in sorted(windows)
    ]
    return per_day, available


@router.get("/daywise/overview")
def daywise_overview(
    date_from: str | None = Query(None, description="YYYY-MM-DD (default today)"),
    date_to: str | None = Query(None, description="YYYY-MM-DD (default = date_from)"),
    shift_type: int = Query(DAY_OVERALL_SHIFT_TYPE, ge=1, le=5),
) -> dict[str, Any]:
    """Uptime / run / idle of every machine for the selected shift over the selected dates."""
    d_from, d_to, _, _, days = parse_range(date_from, date_to)
    per_day, available = _shift_context(shift_type, d_from)
    try:
        machines = load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")
    try:
        data = load_daywise_range(d_from, d_to, shift_type)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read the daywise table: {exc}")

    window_min = per_day * days
    rows: list[dict[str, Any]] = []
    for m in machines:
        per_date = data.get(m["machine_id"], {})
        rows.append(
            {
                "machine_id": m["machine_id"],
                "name": m["name"],
                "error": None,
                "days_with_data": len(per_date),
                **_report_row(
                    sum(v[0] for v in per_date.values()),
                    sum(v[1] for v in per_date.values()),
                    window_min,
                ),
            }
        )

    return {
        "date_from": d_from.isoformat(),
        "date_to": d_to.isoformat(),
        "days": days,
        "shift_type": shift_type,
        "shift_name": SHIFT_TYPES[shift_type],
        "scheduled_min_per_day": round(per_day, 1),
        "available_shifts": available,
        "machines": rows,
    }


@router.get("/daywise/machine/{machine_id}")
def daywise_machine(
    machine_id: int,
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    shift_type: int = Query(DAY_OVERALL_SHIFT_TYPE, ge=1, le=5),
) -> dict[str, Any]:
    """Totals plus one row per day (days without data show zeros) for one machine and shift."""
    d_from, d_to, _, _, days = parse_range(date_from, date_to)
    per_day, available = _shift_context(shift_type, d_from)
    machine = get_machine_or_404(machine_id)
    try:
        data = load_daywise_range(d_from, d_to, shift_type)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read the daywise table: {exc}")

    per_date = data.get(machine_id, {})
    buckets: list[dict[str, Any]] = []
    day = d_from
    while day <= d_to:
        up, run = per_date.get(day, (0.0, 0.0))
        buckets.append(
            {"bucket": day.isoformat(), "has_data": day in per_date, **_report_row(up, run, per_day)}
        )
        day += timedelta(days=1)

    totals = _report_row(
        sum(v[0] for v in per_date.values()),
        sum(v[1] for v in per_date.values()),
        per_day * days,
    )
    return {
        "machine": machine,
        "date_from": d_from.isoformat(),
        "date_to": d_to.isoformat(),
        "days": days,
        "shift_type": shift_type,
        "shift_name": SHIFT_TYPES[shift_type],
        "scheduled_min_per_day": round(per_day, 1),
        "available_shifts": available,
        "totals": totals,
        "buckets": buckets,
    }