# backend/routes/machine/status_routes.py
"""
Machine status checker: is the data of each machine still being updated, and what are its signals?

The time checked is "last_update" INSIDE the JSON file (S1N{Tag_No}.json). The file's own modified
time is not used: when communication fails the gateway still rewrites the file with the old values
and only leaves "last_update" unchanged.

Each machine gets one 'check' result:
  updating      last_update is less than STATUS_CHECK_FRESH_SECONDS old and its signals are in the file
  not_updating  last_update is older than the limit, or there is no data for this machine at all
                (no <prefix>_..._STATUS parameter in the file, or the gateway never read the device);
                without any data last_update is null, because the file's time is not this machine's
  no_file       the JSON file is missing or cannot be read
Signals are returned only for 'updating', so old values can never be shown as live.
"""

from datetime import datetime
from typing import Any

from fastapi import APIRouter, HTTPException

from config.settings import (
    LOCAL_TZ,
    MACHINE_FIELDS,
    SOURCE_FILE_TEMPLATE,
    STATUS_CHECK_FRESH_SECONDS,
)
from routes.machine.machine_common import (
    AUTH_DEPS,
    is_active,
    load_machines,
    now_local,
    read_source,
    to_number,
)

router = APIRouter(prefix="/api/machine-status", tags=["Machine Status"], dependencies=AUTH_DEPS)

SIGNAL_SUFFIX = "_STATUS"
# ON and RUN are listed first, then the other inputs in the order of the file
MAIN_SIGNALS = [MACHINE_FIELDS["on_status"].upper(), MACHINE_FIELDS["run_status"].upper()]


def parse_last_update(value: Any) -> datetime | None:
    """'2026-12-10T15:58:50.993125' -> naive local datetime, None when missing or invalid."""
    try:
        parsed = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return parsed.astimezone(LOCAL_TZ).replace(tzinfo=None) if parsed.tzinfo else parsed


def read_signals(data: dict[str, Any], prefix: str) -> list[dict[str, Any]]:
    """Every <prefix>_<name>_STATUS parameter of one machine, e.g. M01_ON_STATUS -> name 'ON'."""
    params = data.get("parameters")
    if not isinstance(params, dict):
        return []
    marker = prefix.upper() + "_"
    found: dict[str, Any] = {}
    for key, raw in params.items():
        key = str(key).upper()
        if key.startswith(marker) and key.endswith(SIGNAL_SUFFIX):
            found[key[len(marker):]] = raw

    names = [n for n in MAIN_SIGNALS if n in found] + [n for n in found if n not in MAIN_SIGNALS]
    return [
        {"name": n[: -len(SIGNAL_SUFFIX)], "active": is_active(to_number(found[n]))} for n in names
    ]


def check_machine(
    machine: dict[str, Any], data: dict[str, Any] | None, now: datetime
) -> dict[str, Any]:
    tag_no = machine["tag_no"]
    item: dict[str, Any] = {
        "machine_id": machine["machine_id"],
        "name": machine["name"],
        "prefix": machine["prefix"],
        "file_name": SOURCE_FILE_TEMPLATE.format(tag_no=tag_no) if tag_no is not None else None,
        "check": "no_file",
        "last_update": None,
        "age_seconds": None,
        "gateway_status": None,
        "gateway_error": None,
        "signals": [],
    }
    if data is None:
        return item

    item["gateway_status"] = str(data.get("status") or "").strip() or None
    item["gateway_error"] = str(data.get("error") or "").strip() or None
    item["check"] = "not_updating"

    signals = read_signals(data, machine["prefix"])
    last_update = parse_last_update(data.get("last_update"))
    if not signals or last_update is None:
        return item
    age = (now - last_update).total_seconds()
    item["last_update"] = last_update.strftime("%Y-%m-%dT%H:%M:%S")
    item["age_seconds"] = max(0, int(age))

    # abs(): a time far in the future means a wrong clock, not fresh data
    if abs(age) < STATUS_CHECK_FRESH_SECONDS:
        item["signals"] = signals
        item["check"] = "updating"
    return item


@router.get("")
def machine_status() -> dict[str, Any]:
    try:
        machines = load_machines()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not read Machine Master: {exc}")

    # Several machines can share one file (same Tag_No), so each file is read once
    files: dict[int, dict[str, Any] | None] = {}
    for tag_no in {m["tag_no"] for m in machines if m["tag_no"] is not None}:
        source = read_source(tag_no)
        files[tag_no] = source[0] if source else None

    now = now_local()
    items = [check_machine(m, files.get(m["tag_no"]), now) for m in machines]
    return {
        "generated_at": now.strftime("%Y-%m-%dT%H:%M:%S"),
        "fresh_seconds": STATUS_CHECK_FRESH_SECONDS,
        "machines": items,
    }
