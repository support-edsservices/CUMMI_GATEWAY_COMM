# backend/routes/machine/efficiency_routes.py
"""
Machine efficiency trends, read from MachineOptimizer.dbo.MachineDataDayWise
(Uptime / runtime are stored in seconds).

  DAY-WISE    -> selected YEAR + MONTH : one value for EVERY DATE of that month (1..28/30/31)
  MONTH-WISE  -> selected YEAR         : one value for EVERY MONTH of that year (Jan..Dec)

Each response has one entry per machine plus a "Total Plant" entry.

Efficiency % = running time / scheduled time of the selected shift (ShiftDetails).
               Day Overall = 1440 min per day.
Total Plant  = running time of ALL machines / (scheduled time x number of machines in MACHINE_MASTER)

Days / months that have not started yet return efficiency_pct = null (the chart line stops there).
A past day with no row in the table counts as 0 running time.

Endpoints
  GET /api/machine-efficiency/daywise?year=2026&month=12&shift_type=1
  GET /api/machine-efficiency/monthwise?year=2026&shift_type=1
"""

import calendar
from datetime import date
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from config.settings import (
    DAY_OVERALL_SHIFT_TYPE,
    SHIFT_TYPES,
    TARGET_HOURS_PER_DAY,
)
from routes.machine.machine_common import (
    AUTH_DEPS,
    load_daywise_range,
    load_machines,
    load_shift_windows,
    now_local,
)

router = APIRouter(
    prefix="/api/machine-efficiency",
    tags=["Machine Efficiency"],
    dependencies=AUTH_DEPS,
)

MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _pct(part_min: float, total_min: float) -> float:
    if total_min <= 0:
        return 0.0
    return round(min(100.0, max(0.0, part_min / total_min * 100.0)), 1)


def _metrics(uptime_s: float, runtime_s: float, window_min: float) -> dict[str, Any]:
    """Minutes + percentages against window_min (the scheduled minutes)."""
    up = (uptime_s or 0.0) / 60.0
    run = (runtime_s or 0.0) / 60.0
    eff = _pct(run, window_min)
    return {
        "scheduled_min": round(window_min, 1),
        "uptime_min": round(up, 1),
        "runtime_min": round(run, 1),
        "idle_min": round(max(window_min - run, 0.0), 1),
        "uptime_pct": _pct(up, window_min),
        "efficiency_pct": eff,
        "idle_pct": round(max(100.0 - eff, 0.0), 1) if window_min > 0 else 0.0,
    }


def _point(
    index: int,
    label: str,
    title: str,
    up_s: float,
    run_s: float,
    window_min: float,
    has_data: bool,
) -> dict[str, Any]:
    """One chart / table cell (one date or one month)."""
    return {
        "index": index,
        "label": label,
        "title": title,
        "efficiency_pct": _pct(run_s / 60.0, window_min),
        "runtime_min": round(run_s / 60.0, 1),
        "uptime_min": round(up_s / 60.0, 1),
        "has_data": has_data,
    }


def _future_point(index: int, label: str, title: str) -> dict[str, Any]:
    return {
        "index": index,
        "label": label,
        "title": title,
        "efficiency_pct": None,
        "runtime_min": 0.0,
        "uptime_min": 0.0,
        "has_data": False,
    }


def _shift_context(shift_type: int, ref_day: date) -> tuple[float, list[dict[str, Any]]]:
    """(scheduled minutes per day of the shift, shift list for the dropdown)."""
    if shift_type not in SHIFT_TYPES:
        raise HTTPException(status_code=400, detail=f"Unknown shift_type {shift_type}.")
    try:
        windows = load_shift_windows(ref_day, basis="full")
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Shift Details: {exc}")

    default_day_min = TARGET_HOURS_PER_DAY * 60.0
    if shift_type in windows:
        per_day = windows[shift_type]
    elif shift_type == DAY_OVERALL_SHIFT_TYPE:
        per_day = default_day_min
    else:
        raise HTTPException(
            status_code=400,
            detail=f"{SHIFT_TYPES[shift_type]} is not configured in Shift Details.",
        )

    available = [
        {"shift_type": t, "name": SHIFT_TYPES[t], "scheduled_min": round(windows[t], 1)}
        for t in sorted(windows)
    ]
    if DAY_OVERALL_SHIFT_TYPE not in windows:
        available.insert(
            0,
            {
                "shift_type": DAY_OVERALL_SHIFT_TYPE,
                "name": SHIFT_TYPES[DAY_OVERALL_SHIFT_TYPE],
                "scheduled_min": round(default_day_min, 1),
            },
        )
    return per_day, available


def _machines_or_503() -> list[dict[str, Any]]:
    try:
        return load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")


def _range_or_503(d_from: date, d_to: date, shift_type: int):
    try:
        return load_daywise_range(d_from, d_to, shift_type)  # {machine_id: {date: (up_s, run_s)}}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read the daywise table: {exc}")


# ---------------------------------------------------------------------------
# DAY-WISE  ->  every date of the selected month
# ---------------------------------------------------------------------------
@router.get("/daywise")
def daywise_efficiency(
    year: int | None = Query(None, ge=2000, le=2100),
    month: int | None = Query(None, ge=1, le=12),
    shift_type: int = Query(DAY_OVERALL_SHIFT_TYPE, ge=1, le=5),
) -> dict[str, Any]:
    today = now_local().date()
    year = year or today.year
    month = month or today.month

    days_in_month = calendar.monthrange(year, month)[1]
    first = date(year, month, 1)
    last = date(year, month, days_in_month)
    elapsed_days = 0 if first > today else (min(last, today) - first).days + 1

    per_day, available = _shift_context(shift_type, first)
    machines = _machines_or_503()
    data = _range_or_503(first, last, shift_type)
    n = len(machines)

    machine_rows: list[dict[str, Any]] = []
    plant_up = plant_run = 0.0

    # ---- every machine, every date ----
    for m in machines:
        per_date = data.get(m["machine_id"], {})
        points: list[dict[str, Any]] = []
        sum_up = sum_run = 0.0
        for d in range(1, days_in_month + 1):
            day = date(year, month, d)
            if day > today:
                points.append(_future_point(d, str(d), day.isoformat()))
                continue
            up_s, run_s = per_date.get(day, (0.0, 0.0))
            sum_up += up_s
            sum_run += run_s
            points.append(_point(d, str(d), day.isoformat(), up_s, run_s, per_day, day in per_date))
        plant_up += sum_up
        plant_run += sum_run
        machine_rows.append(
            {
                "machine_id": m["machine_id"],
                "name": m["name"],
                "periods_with_data": sum(1 for p in points if p["has_data"]),
                "summary": _metrics(sum_up, sum_run, per_day * elapsed_days),
                "points": points,
            }
        )

    # ---- Total Plant, every date ----
    plant_points: list[dict[str, Any]] = []
    for d in range(1, days_in_month + 1):
        day = date(year, month, d)
        if day > today:
            plant_points.append(_future_point(d, str(d), day.isoformat()))
            continue
        up_s = run_s = 0.0
        any_data = False
        for m in machines:
            pair = data.get(m["machine_id"], {}).get(day)
            if pair is not None:
                any_data = True
                up_s += pair[0]
                run_s += pair[1]
        plant_points.append(_point(d, str(d), day.isoformat(), up_s, run_s, per_day * n, any_data))

    return {
        "view": "daywise",
        "period_label": first.strftime("%B %Y"),
        "x_axis_label": "Day",
        "summary_label": "Month %",
        "shift_type": shift_type,
        "shift_name": SHIFT_TYPES[shift_type],
        "scheduled_min_per_day": round(per_day, 1),
        "elapsed_days": elapsed_days,
        "available_shifts": available,
        "machines": machine_rows,
        "plant": {
            "machine_count": n,
            "summary": _metrics(plant_up, plant_run, per_day * n * elapsed_days),
            "points": plant_points,
        },
    }


# ---------------------------------------------------------------------------
# MONTH-WISE  ->  every month (Jan..Dec) of the selected year
# ---------------------------------------------------------------------------
@router.get("/monthwise")
def monthwise_efficiency(
    year: int | None = Query(None, ge=2000, le=2100),
    shift_type: int = Query(DAY_OVERALL_SHIFT_TYPE, ge=1, le=5),
) -> dict[str, Any]:
    today = now_local().date()
    year = year or today.year

    jan1 = date(year, 1, 1)
    dec31 = date(year, 12, 31)

    per_day, available = _shift_context(shift_type, jan1)
    machines = _machines_or_503()
    data = _range_or_503(jan1, dec31, shift_type)
    n = len(machines)

    # days that have already started in each month (0 for months in the future)
    elapsed: dict[int, int] = {}
    for mo in range(1, 13):
        first = date(year, mo, 1)
        last = date(year, mo, calendar.monthrange(year, mo)[1])
        elapsed[mo] = 0 if first > today else (min(last, today) - first).days + 1
    total_elapsed = sum(elapsed.values())

    def month_title(mo: int) -> str:
        return f"{calendar.month_name[mo]} {year}"

    machine_rows: list[dict[str, Any]] = []
    plant_up_m = {mo: 0.0 for mo in range(1, 13)}
    plant_run_m = {mo: 0.0 for mo in range(1, 13)}
    plant_has = {mo: False for mo in range(1, 13)}

    for m in machines:
        up_m = {mo: 0.0 for mo in range(1, 13)}
        run_m = {mo: 0.0 for mo in range(1, 13)}
        cnt_m = {mo: 0 for mo in range(1, 13)}
        for day, (up_s, run_s) in data.get(m["machine_id"], {}).items():
            if day.year != year or day > today:
                continue
            up_m[day.month] += up_s
            run_m[day.month] += run_s
            cnt_m[day.month] += 1

        points: list[dict[str, Any]] = []
        for mo in range(1, 13):
            if elapsed[mo] == 0:
                points.append(_future_point(mo, MONTH_SHORT[mo - 1], month_title(mo)))
                continue
            plant_up_m[mo] += up_m[mo]
            plant_run_m[mo] += run_m[mo]
            plant_has[mo] = plant_has[mo] or cnt_m[mo] > 0
            points.append(
                _point(
                    mo,
                    MONTH_SHORT[mo - 1],
                    month_title(mo),
                    up_m[mo],
                    run_m[mo],
                    per_day * elapsed[mo],
                    cnt_m[mo] > 0,
                )
            )
        machine_rows.append(
            {
                "machine_id": m["machine_id"],
                "name": m["name"],
                "periods_with_data": sum(1 for p in points if p["has_data"]),
                "summary": _metrics(sum(up_m.values()), sum(run_m.values()), per_day * total_elapsed),
                "points": points,
            }
        )

    plant_points: list[dict[str, Any]] = []
    for mo in range(1, 13):
        if elapsed[mo] == 0:
            plant_points.append(_future_point(mo, MONTH_SHORT[mo - 1], month_title(mo)))
        else:
            plant_points.append(
                _point(
                    mo,
                    MONTH_SHORT[mo - 1],
                    month_title(mo),
                    plant_up_m[mo],
                    plant_run_m[mo],
                    per_day * n * elapsed[mo],
                    plant_has[mo],
                )
            )

    return {
        "view": "monthwise",
        "period_label": str(year),
        "x_axis_label": "Month",
        "summary_label": "Year %",
        "shift_type": shift_type,
        "shift_name": SHIFT_TYPES[shift_type],
        "scheduled_min_per_day": round(per_day, 1),
        "elapsed_days": total_elapsed,
        "available_shifts": available,
        "machines": machine_rows,
        "plant": {
            "machine_count": n,
            "summary": _metrics(
                sum(plant_up_m.values()), sum(plant_run_m.values()), per_day * n * total_elapsed
            ),
            "points": plant_points,
        },
    }