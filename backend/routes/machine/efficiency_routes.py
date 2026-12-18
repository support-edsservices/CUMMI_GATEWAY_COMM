# backend/routes/machine/efficiency_routes.py
"""
Machine efficiency reports (day-wise and month-wise), read from
MachineOptimizer.dbo.MachineDataDayWise (Uptime / runtime in seconds).

Efficiency % = running time / scheduled time of the selected shift (ShiftDetails).
  Day Overall = 1440 min per day.

Total Plant efficiency = sum of running time of ALL machines
                         / (scheduled time per day x number of machines in MACHINE_MASTER)
A machine with no row for a day counts as 0 running time for that day.

Endpoints
  GET /api/machine-efficiency/daywise?date=YYYY-MM-DD&shift_type=1
  GET /api/machine-efficiency/monthwise?year=2026&month=12&shift_type=1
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
    load_daywise,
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


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _pct(part_min: float, total_min: float) -> float:
    if total_min <= 0:
        return 0.0
    return round(min(100.0, max(0.0, part_min / total_min * 100.0)), 1)


def _metrics(uptime_s: float, runtime_s: float, window_min: float) -> dict[str, Any]:
    """Minutes + percentages of one machine (or the whole plant) against window_min."""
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


def _shift_context(
    shift_type: int, ref_day: date
) -> tuple[float, dict[int, float], list[dict[str, Any]]]:
    """(scheduled minutes per day of the shift, all shift windows, dropdown list)."""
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
    return per_day, windows, available


def _load_machines_or_503() -> list[dict[str, Any]]:
    try:
        return load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")


# ---------------------------------------------------------------------------
# Day-wise: every machine + total plant for ONE date
# ---------------------------------------------------------------------------
@router.get("/daywise")
def daywise_efficiency(
    day_str: str | None = Query(None, alias="date", description="YYYY-MM-DD (default today)"),
    shift_type: int = Query(DAY_OVERALL_SHIFT_TYPE, ge=1, le=5),
) -> dict[str, Any]:
    today = now_local().date()
    try:
        day = date.fromisoformat(day_str) if day_str else today
    except ValueError:
        raise HTTPException(status_code=400, detail="'date' must be in YYYY-MM-DD format.")

    per_day, windows, available = _shift_context(shift_type, day)
    machines = _load_machines_or_503()
    try:
        all_shifts = load_daywise(day)  # {machine_id: {shiftType: (uptime_s, runtime_s)}}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read the daywise table: {exc}")

    rows: list[dict[str, Any]] = []
    total_up = total_run = 0.0
    with_data = 0

    for m in machines:
        shift_data = all_shifts.get(m["machine_id"], {})
        up_s, run_s = shift_data.get(shift_type, (0.0, 0.0))
        total_up += up_s
        total_run += run_s
        has_data = shift_type in shift_data
        with_data += 1 if has_data else 0

        # efficiency of the same machine in every configured shift (for the table columns)
        per_shift = []
        for t in sorted(windows):
            s_up, s_run = shift_data.get(t, (0.0, 0.0))
            per_shift.append(
                {
                    "shift_type": t,
                    "name": SHIFT_TYPES[t],
                    "efficiency_pct": _pct(s_run / 60.0, windows[t]),
                    "has_data": t in shift_data,
                }
            )

        rows.append(
            {
                "machine_id": m["machine_id"],
                "name": m["name"],
                "has_data": has_data,
                **_metrics(up_s, run_s, per_day),
                "shifts": per_shift,
            }
        )

    n = len(machines)
    plant = {
        "machine_count": n,
        "machines_with_data": with_data,
        **_metrics(total_up, total_run, per_day * n),
    }

    return {
        "date": day.isoformat(),
        "shift_type": shift_type,
        "shift_name": SHIFT_TYPES[shift_type],
        "scheduled_min_per_day": round(per_day, 1),
        "available_shifts": available,
        "machines": rows,
        "plant": plant,
    }


# ---------------------------------------------------------------------------
# Month-wise: every machine + total plant, one value per day of the month
# ---------------------------------------------------------------------------
@router.get("/monthwise")
def monthwise_efficiency(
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
    # days that have already started (the rest of the month is shown empty)
    elapsed_days = 0 if first > today else (min(last, today) - first).days + 1

    per_day, _, available = _shift_context(shift_type, first)
    machines = _load_machines_or_503()
    try:
        data = load_daywise_range(first, last, shift_type)  # {machine_id: {date: (up_s, run_s)}}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read the daywise table: {exc}")

    n = len(machines)
    machine_rows: list[dict[str, Any]] = []
    plant_daily: list[dict[str, Any]] = []
    plant_up = plant_run = 0.0

    # ---- per machine ----
    for m in machines:
        per_date = data.get(m["machine_id"], {})
        daily: list[dict[str, Any]] = []
        sum_up = sum_run = 0.0
        for d in range(1, days_in_month + 1):
            day = date(year, month, d)
            if day > today:  # future day -> no point, the chart line stops here
                daily.append(
                    {"day": d, "date": day.isoformat(), "efficiency_pct": None,
                     "runtime_min": 0.0, "uptime_min": 0.0, "has_data": False}
                )
                continue
            up_s, run_s = per_date.get(day, (0.0, 0.0))
            sum_up += up_s
            sum_run += run_s
            daily.append(
                {
                    "day": d,
                    "date": day.isoformat(),
                    "efficiency_pct": _pct(run_s / 60.0, per_day),
                    "runtime_min": round(run_s / 60.0, 1),
                    "uptime_min": round(up_s / 60.0, 1),
                    "has_data": day in per_date,
                }
            )
        plant_up += sum_up
        plant_run += sum_run
        machine_rows.append(
            {
                "machine_id": m["machine_id"],
                "name": m["name"],
                "days_with_data": sum(1 for x in daily if x["has_data"]),
                "summary": _metrics(sum_up, sum_run, per_day * elapsed_days),
                "daily": daily,
            }
        )

    # ---- total plant, per day ----
    for d in range(1, days_in_month + 1):
        day = date(year, month, d)
        if day > today:
            plant_daily.append(
                {"day": d, "date": day.isoformat(), "efficiency_pct": None,
                 "runtime_min": 0.0, "uptime_min": 0.0, "has_data": False}
            )
            continue
        up_s = run_s = 0.0
        any_data = False
        for m in machines:
            pair = data.get(m["machine_id"], {}).get(day)
            if pair is not None:
                any_data = True
                up_s += pair[0]
                run_s += pair[1]
        plant_daily.append(
            {
                "day": d,
                "date": day.isoformat(),
                "efficiency_pct": _pct(run_s / 60.0, per_day * n),
                "runtime_min": round(run_s / 60.0, 1),
                "uptime_min": round(up_s / 60.0, 1),
                "has_data": any_data,
            }
        )

    return {
        "year": year,
        "month": month,
        "month_label": first.strftime("%B %Y"),
        "days_in_month": days_in_month,
        "elapsed_days": elapsed_days,
        "shift_type": shift_type,
        "shift_name": SHIFT_TYPES[shift_type],
        "scheduled_min_per_day": round(per_day, 1),
        "available_shifts": available,
        "machines": machine_rows,
        "plant": {
            "machine_count": n,
            "summary": _metrics(plant_up, plant_run, per_day * n * elapsed_days),
            "daily": plant_daily,
        },
    }