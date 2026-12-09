# backend/routes/machine/live_routes.py
"""
Live instance values.

For every machine in MACHINE_MASTER:
  - the file is found with Tag_No      -> S1N{Tag_No}.json
  - parameter names start with prefix  -> <prefix>_ON_STATUS, <prefix>_RUN_TIME ...

Today's uptime / run totals (whole day and every shift) come from the optimizer table
MachineOptimizer.dbo.MachineDataDayWise, converted to minutes. Efficiency = run / scheduled shift
time from ShiftDetails (Day Overall 24 h = 1440 min).
The JSON file is still used for the live state (Running / Idle / Stopped / Offline) and the
extra parameters.
"""

import logging
from datetime import date
from typing import Any

from fastapi import APIRouter, HTTPException

from config.settings import (
    LIVE_REQUIRE_ONLINE_STATUS,
    LIVE_STALE_AFTER_SECONDS,
    MACHINE_FIELDS,
    TARGET_HOURS_PER_DAY,
)
from routes.machine.machine_common import (
    AUTH_DEPS,
    day_and_shifts,
    derive_state,
    is_active,
    load_daywise,
    load_machines,
    load_shift_windows,
    now_local,
    read_source,
    time_to_seconds,
    to_number,
    utilization_pct,
)

log = logging.getLogger("machine")

router = APIRouter(prefix="/api/machine-live", tags=["Machine Live"], dependencies=AUTH_DEPS)


def load_daywise_safe(day: date) -> tuple[dict[int, dict[int, tuple[float, float]]], str | None]:
    """The live page must keep working when the optimizer table is not available yet."""
    try:
        return load_daywise(day), None
    except Exception as exc:
        log.warning("Could not read daywise table for %s: %s", day, exc)
        return {}, f"Could not read MachineDataDayWise: {exc}"


def load_schedule_safe(day: date) -> dict[int, float]:
    """Scheduled minutes per shiftType. Without ShiftDetails, efficiency falls back to run / uptime."""
    try:
        return load_shift_windows(day)
    except Exception as exc:
        log.warning("Could not read shift timings: %s", exc)
        return {}


def build_live_machine(
    machine: dict[str, Any],
    daywise: dict[int, dict[int, tuple[float, float]]] | None = None,
    scheduled: dict[int, float] | None = None,
) -> dict[str, Any]:
    shift_data = (daywise or {}).get(machine["machine_id"], {})
    day, shifts = day_and_shifts(shift_data, scheduled)   # live fallback is applied below

    item: dict[str, Any] = {
        "machine_id": machine["machine_id"],
        "tag_no": machine["tag_no"],
        "name": machine["name"],
        "prefix": machine["prefix"],
        "state": "Offline",          # Running | Idle | Stopped | Offline
        "online": False,
        "json_found": False,
        "source_status": None,
        "extracted_at": None,
        "data_age_seconds": None,
        "is_on": None,
        "is_running": None,
        "on_status": None,
        "run_status": None,
        # live counters straight from the JSON (kept for reference)
        "on_time_s": 0.0,
        "run_time_s": 0.0,
        "idle_time_s": 0.0,
        "utilization_pct": 0.0,
        "on_count": None,
        "run_count": None,
        "target_hours": TARGET_HOURS_PER_DAY,
        # today's totals in MINUTES from the optimizer table
        "day": day,                  # {source, uptime_min, runtime_min, idle_min, utilization_pct, ...}
        "shifts": shifts,            # one entry per shift of the day, same fields
        "parameters": {},
    }
    if machine["tag_no"] is None:
        return item

    source = read_source(machine["tag_no"])
    if source is None:
        return item
    data, modified = source
    item["json_found"] = True
    item["extracted_at"] = modified.strftime("%Y-%m-%d %H:%M:%S")
    item["data_age_seconds"] = max(0, int((now_local() - modified).total_seconds()))

    # Keep only the parameters of this machine and show them without the prefix
    params = data.get("parameters")
    marker = machine["prefix"].upper() + "_"
    values: dict[str, Any] = {}
    if isinstance(params, dict):
        for key, raw in params.items():
            key = str(key)
            if key.upper().startswith(marker):
                number = to_number(raw)
                values[key[len(marker):].upper()] = number if number is not None else (
                    raw if isinstance(raw, str) else None
                )
    item["parameters"] = values

    def get(field: str) -> float | None:
        return to_number(values.get(MACHINE_FIELDS[field].upper()))

    on_status, run_status = get("on_status"), get("run_status")
    on_time_s = time_to_seconds(get("on_time"))
    run_time_s = time_to_seconds(get("run_time"))

    source_status = str(data.get("status") or "").strip()
    item["source_status"] = source_status or None
    online = item["data_age_seconds"] <= LIVE_STALE_AFTER_SECONDS
    if LIVE_REQUIRE_ONLINE_STATUS and source_status.lower() != "online":
        online = False

    # No 'Day Overall' row in the optimizer table yet -> fall back to the live counters
    if day["source"] != "optimizer":
        item["day"], _ = day_and_shifts(shift_data, scheduled, on_time_s, run_time_s)

    item.update(
        online=online,
        is_on=is_active(on_status),
        is_running=is_active(run_status),
        on_status=on_status,
        run_status=run_status,
        on_time_s=on_time_s,
        run_time_s=run_time_s,
        idle_time_s=round(max(on_time_s - run_time_s, 0.0), 1),
        utilization_pct=utilization_pct(run_time_s, on_time_s),
        on_count=get("on_count"),
        run_count=get("run_count"),
        state=derive_state(on_status, run_status) if online else "Offline",
    )
    return item


@router.get("")
def live_all() -> dict[str, Any]:
    try:
        machines = load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")

    today = now_local().date()
    daywise, daywise_error = load_daywise_safe(today)
    scheduled = load_schedule_safe(today)

    items = [build_live_machine(m, daywise, scheduled) for m in machines]
    summary = {"total": len(items), "running": 0, "idle": 0, "stopped": 0, "offline": 0}
    for it in items:
        summary[it["state"].lower()] += 1

    return {
        "generated_at": now_local().strftime("%Y-%m-%d %H:%M:%S"),
        "daywise_date": today.isoformat(),
        "daywise_error": daywise_error,
        "summary": summary,
        "machines": items,
    }


@router.get("/{machine_id}")
def live_one(machine_id: int) -> dict[str, Any]:
    try:
        machines = load_machines(machine_id)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")
    if not machines:
        raise HTTPException(status_code=404, detail=f"Machine_ID {machine_id} not found.")

    today = now_local().date()
    daywise, _ = load_daywise_safe(today)
    return build_live_machine(machines[0], daywise, load_schedule_safe(today))