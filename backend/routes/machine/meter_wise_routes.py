# backend/routes/machine/meter_wise_routes.py
"""
Meter-wise / Machine-wise single-meter dashboard endpoint.
Combines:
  - Live JSON status (Running / Idle / Stopped / Offline)
  - Today's Day Overall & Shift-wise totals from MachineOptimizer.dbo.MachineDataDayWise
  - Scheduled shift durations from CUMI_MACHINE_MASTER.dbo.ShiftDetails (Day Overall = shift_type 1)
  - Current month-to-date total running minutes & % against (Day Overall scheduled * elapsed days)
  - Today's Stopped / Disconnected time from [MachineStatus] in MACHINE_HISTORY.dbo.S1N{Machine_ID}
"""

import logging
from datetime import date, datetime, time, timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from config.db_config import db_cursor
from config.settings import (
    DAY_OVERALL_SHIFT_TYPE,
    HISTORY_DB,
    LIVE_REQUIRE_ONLINE_STATUS,
    LIVE_STALE_AFTER_SECONDS,
    MACHINE_FIELDS,
    SHIFT_TYPES,
    TARGET_HOURS_PER_DAY,
)
from routes.machine.machine_common import (
    AUTH_DEPS,
    derive_state,
    is_active,
    load_daywise,
    load_daywise_range,
    load_machines,
    load_shift_windows,
    now_local,
    read_source,
    seconds_to_minutes,
    to_number,
)
from routes.timeline.timeline_routes import _build_machine_timeline, _get_shift_windows_for_date

log = logging.getLogger("machine")

router = APIRouter(
    prefix="/api/machine-meter",
    tags=["Machine Meter Wise"],
    dependencies=AUTH_DEPS,
)


def _pct(part: float, total: float) -> float:
    if total <= 0:
        return 0.0
    return round(min(100.0, max(0.0, (part / total) * 100.0)), 1)


def _split_off_time(
    machine: dict[str, Any], today: date, day_scheduled_min: float, counted_s: float
) -> tuple[float, float, float]:
    """
    Splits the part of today's Day Overall that is not uptime into seconds of
    (stopped, disconnected, remaining). Together with counted_s they add up to the whole day.
      stopped      -> machine was connected but OFF       ([MachineStatus] = Stopped)
      disconnected -> no connection or no logged sample   (same rule as the Machine Timeline page)
      remaining    -> hours that have not happened yet (plus the last minutes not logged yet)
    """
    start = datetime.combine(today, time.min)
    end = start + timedelta(minutes=day_scheduled_min)
    try:
        for w in _get_shift_windows_for_date(today):
            if w["shift_type"] == DAY_OVERALL_SHIFT_TYPE:
                start, end = w["start"], w["end"]
    except Exception as exc:
        log.warning("Could not read ShiftDetails: %s", exc)

    total_s = (end - start).total_seconds()
    elapsed_s = max((min(now_local(), end) - start).total_seconds(), 0.0)
    off_s = max(elapsed_s - counted_s, 0.0)
    try:
        with db_cursor(database=HISTORY_DB) as cursor:
            status_s = _build_machine_timeline(cursor, machine, start, end)["summary_s"]
    except Exception as exc:
        log.warning("Could not read status history for machine %s: %s", machine["machine_id"], exc)
        status_s = {"Stopped": 0.0, "Disconnected": off_s}  # no status available for this time

    stopped_s = min(status_s["Stopped"], off_s)
    disconnected_s = min(status_s["Disconnected"], off_s - stopped_s)
    remaining_s = max(total_s - counted_s - stopped_s - disconnected_s, 0.0)
    return stopped_s, disconnected_s, remaining_s


def _build_meter_payload(machine: dict[str, Any], today: date) -> dict[str, Any]:
    machine_id: int = machine["machine_id"]

    # 1. Load ShiftDetails configuration (Day Overall + individual shifts)
    try:
        scheduled_windows = load_shift_windows(today, basis="full")
    except Exception as exc:
        log.warning("Could not read ShiftDetails: %s", exc)
        scheduled_windows = {}

    day_overall_configured = DAY_OVERALL_SHIFT_TYPE in scheduled_windows
    day_scheduled_min = round(
        scheduled_windows.get(DAY_OVERALL_SHIFT_TYPE, TARGET_HOURS_PER_DAY * 60.0),
        1,
    )

    # 2. Load today's optimizer data (MachineOptimizer.dbo.MachineDataDayWise)
    daywise_error: str | None = None
    try:
        today_all = load_daywise(today)
    except Exception as exc:
        log.warning("Could not read daywise table for %s: %s", today, exc)
        today_all = {}
        daywise_error = str(exc)

    machine_shifts_raw = today_all.get(machine_id, {})

    # 3. Live JSON state (status and counts only - its time counters do not reset at midnight)
    live_state = "Offline"
    online = False
    is_on: bool | None = None
    is_running: bool | None = None
    extracted_at: str | None = None
    data_age_seconds: int | None = None
    on_count: float | None = None
    run_count: float | None = None

    if machine["tag_no"] is not None:
        source = read_source(machine["tag_no"])
        if source is not None:
            data, modified = source
            extracted_at = modified.strftime("%Y-%m-%d %H:%M:%S")
            data_age_seconds = max(0, int((now_local() - modified).total_seconds()))

            params = data.get("parameters")
            marker = machine["prefix"].upper() + "_"
            values: dict[str, Any] = {}
            if isinstance(params, dict):
                for key, raw in params.items():
                    k_str = str(key)
                    if k_str.upper().startswith(marker):
                        num = to_number(raw)
                        values[k_str[len(marker) :].upper()] = (
                            num if num is not None else (raw if isinstance(raw, str) else None)
                        )

            def get_val(field: str) -> float | None:
                return to_number(values.get(MACHINE_FIELDS[field].upper()))

            on_status = get_val("on_status")
            run_status = get_val("run_status")
            on_count = get_val("on_count")
            run_count = get_val("run_count")

            source_status = str(data.get("status") or "").strip()
            online = data_age_seconds <= LIVE_STALE_AFTER_SECONDS
            if LIVE_REQUIRE_ONLINE_STATUS and source_status.lower() != "online":
                online = False

            is_on = is_active(on_status)
            is_running = is_active(run_status)
            live_state = derive_state(on_status, run_status) if online else "Offline"

    # 4. Today's Day Overall metrics (optimizer table only; zeros when today has no row)
    if DAY_OVERALL_SHIFT_TYPE in machine_shifts_raw:
        day_source = "optimizer"
        up_s, run_s = machine_shifts_raw[DAY_OVERALL_SHIFT_TYPE]
    else:
        day_source = "none"
        up_s, run_s = 0.0, 0.0

    today_uptime_min = seconds_to_minutes(up_s)
    today_runtime_min = seconds_to_minutes(run_s)
    # Total Idle Today = Day Overall Scheduled Total - Running Today
    today_total_idle_min = round(max(day_scheduled_min - today_runtime_min, 0.0), 1)
    # Pie breakdown: powered-on idle (uptime - runtime), then the rest of the day by machine status
    today_powered_idle_min = round(max(today_uptime_min - today_runtime_min, 0.0), 1)
    today_stopped_min, today_disconnected_min, today_remaining_min = (
        seconds_to_minutes(s)
        for s in _split_off_time(machine, today, day_scheduled_min, max(up_s, run_s))
    )

    today_uptime_pct = _pct(today_uptime_min, day_scheduled_min)
    today_runtime_pct = _pct(today_runtime_min, day_scheduled_min)
    today_total_idle_pct = round(max(100.0 - today_runtime_pct, 0.0), 1)

    # 5. Month-to-Date (1st of current month -> today) using Day Overall (shift_type = 1)
    month_start = today.replace(day=1)
    days_elapsed_in_month = (today - month_start).days + 1
    month_scheduled_min = round(day_scheduled_min * days_elapsed_in_month, 1)

    month_runtime_min = 0.0
    month_uptime_min = 0.0
    month_days_with_data = 0
    try:
        month_data = load_daywise_range(month_start, today, DAY_OVERALL_SHIFT_TYPE)
        per_date = month_data.get(machine_id, {})
        month_days_with_data = len(per_date)
        month_uptime_min = seconds_to_minutes(sum(v[0] for v in per_date.values()))
        month_runtime_min = seconds_to_minutes(sum(v[1] for v in per_date.values()))
    except Exception as exc:
        log.warning("Could not read monthly daywise range for machine %s: %s", machine_id, exc)

    month_runtime_pct = _pct(month_runtime_min, month_scheduled_min)

    # 6. Shift-wise horizontal summary (Day Overall + configured shifts)
    all_shift_ids = sorted(set(scheduled_windows.keys()) | set(machine_shifts_raw.keys()))
    if not all_shift_ids:
        all_shift_ids = sorted(SHIFT_TYPES.keys())

    shifts_list: list[dict[str, Any]] = []
    for st in all_shift_ids:
        s_up_s, s_run_s = machine_shifts_raw.get(st, (0.0, 0.0))
        s_sched = scheduled_windows.get(st)
        s_up_min = seconds_to_minutes(s_up_s)
        s_run_min = seconds_to_minutes(s_run_s)
        # Idle inside shift (powered on - run) and total non-running vs scheduled
        s_idle_min = round(max(s_up_min - s_run_min, 0.0), 1)
        s_non_run_min = (
            round(max(s_sched - s_run_min, 0.0), 1)
            if s_sched is not None
            else s_idle_min
        )
        eff_base = s_sched if (s_sched is not None and s_sched > 0) else s_up_min
        efficiency_pct = _pct(s_run_min, eff_base)

        shifts_list.append(
            {
                "shift_type": st,
                "name": SHIFT_TYPES.get(st, f"Shift {st}"),
                "scheduled_min": round(s_sched, 1) if s_sched is not None else None,
                "uptime_min": s_up_min,
                "runtime_min": s_run_min,
                "idle_min": s_idle_min,
                "non_running_min": s_non_run_min,
                "efficiency_pct": efficiency_pct,
            }
        )

    return {
        "date": today.isoformat(),
        "daywise_error": daywise_error,
        "machine": {
            "machine_id": machine_id,
            "tag_no": machine["tag_no"],
            "name": machine["name"],
            "prefix": machine["prefix"],
            "state": live_state,
            "online": online,
            "is_on": is_on,
            "is_running": is_running,
            "extracted_at": extracted_at,
            "data_age_seconds": data_age_seconds,
            "on_count": on_count,
            "run_count": run_count,
        },
        "day_config": {
            "shift_name": SHIFT_TYPES.get(DAY_OVERALL_SHIFT_TYPE, "Day Overall"),
            "configured": day_overall_configured,
            "scheduled_min": day_scheduled_min,
            "source": day_source,
        },
        "today": {
            "scheduled_min": day_scheduled_min,
            "uptime_min": today_uptime_min,
            "uptime_pct": today_uptime_pct,
            "runtime_min": today_runtime_min,
            "runtime_pct": today_runtime_pct,
            "total_idle_min": today_total_idle_min,      # Day Overall Total - Running
            "total_idle_pct": today_total_idle_pct,
            "powered_idle_min": today_powered_idle_min,  # Uptime - Running
            "stopped_min": today_stopped_min,            # connected but OFF
            "disconnected_min": today_disconnected_min,  # no connection / nothing logged
            "remaining_min": today_remaining_min,        # hours of today still to come
        },
        "month": {
            "month_label": today.strftime("%B %Y"),
            "from_date": month_start.isoformat(),
            "to_date": today.isoformat(),
            "days_elapsed": days_elapsed_in_month,
            "days_with_data": month_days_with_data,
            "scheduled_min": month_scheduled_min,
            "uptime_min": month_uptime_min,
            "runtime_min": month_runtime_min,
            "runtime_pct": month_runtime_pct,
        },
        "shifts": shifts_list,
    }


@router.get("/machines")
def list_meter_machines() -> dict[str, Any]:
    """Returns ordered machines from MACHINE_MASTER so the UI defaults to the first meter."""
    try:
        machines = load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")
    return {
        "default_machine_id": machines[0]["machine_id"] if machines else None,
        "machines": machines,
    }


@router.get("")
def get_meter_dashboard(
    machine_id: int | None = Query(None, description="Defaults to first meter in MACHINE_MASTER"),
) -> dict[str, Any]:
    """Returns complete meter-wise stats, pie breakdown, month-to-date running, and shift bars."""
    try:
        machines = load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")

    if not machines:
        raise HTTPException(status_code=404, detail="No machines configured in Machine Master.")

    selected = next((m for m in machines if m["machine_id"] == machine_id), None)
    if machine_id is not None and selected is None:
        raise HTTPException(status_code=404, detail=f"Machine_ID {machine_id} not found.")
    if selected is None:
        selected = machines[0]

    today = now_local().date()
    payload = _build_meter_payload(selected, today)
    payload["machines"] = machines
    return payload