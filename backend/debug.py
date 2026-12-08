# backend/debug_json.py
#
# Run from the backend folder:
#     python debug_json.py
# Optional: check one specific file
#     python debug_json.py 1222358.json
#
# It tells you, step by step, where the fetching breaks.

import json
import sys
from pathlib import Path

from config.settings import (
    ONLINE_JSON_PATH,
    DB_MASTER,
    MACHINE_MASTER_TABLE,
)

EXPECTED_KEYS = [
    "Availability", "RunStatus", "MachineCondition", "EmergencyStop",
    "Mode", "Program", "SpindleSpeed", "SpindleLoad",
    "RapidOverride", "FeedrateOverride",
    "X_Axis_Load", "Y_Axis_Load", "Z_Axis_Load",
    "X_Axis_Actual_Position", "Y_Axis_Actual_Position", "Z_Axis_Actual_Position",
    "MachineRunTime", "SpindleTime", "M30Counter1", "ActiveAlarms",
]


def hr(title: str) -> None:
    print("\n" + "=" * 70)
    print(title)
    print("=" * 70)


# ---------------------------------------------------------------------------
# STEP 1: folder
# ---------------------------------------------------------------------------
def step1_folder() -> list[Path]:
    hr("STEP 1: JSON folder")
    base = Path(ONLINE_JSON_PATH)
    print("ONLINE_JSON_PATH :", base)
    print("Exists           :", base.exists())
    print("Is directory     :", base.is_dir())

    if not base.is_dir():
        print("\n[FAIL] Folder not found. Fix ONLINE_JSON_PATH in settings.py")
        return []

    files = sorted(p for p in base.iterdir() if p.is_file())
    print(f"Files found      : {len(files)}")
    for p in files:
        # repr() shows hidden things like double extensions or trailing spaces
        print(f"  - {p.name!r}  | suffix={p.suffix!r} | {p.stat().st_size} bytes")

    json_files = [p for p in files if p.suffix.lower() == ".json"]
    if not json_files:
        print("\n[FAIL] No file ends with .json. Windows may be hiding the real name.")
    return json_files


# ---------------------------------------------------------------------------
# STEP 2: read + parse each file
# ---------------------------------------------------------------------------
def step2_read(path: Path) -> dict | None:
    hr(f"STEP 2: Reading {path.name}")

    raw = path.read_bytes()
    print("Size (bytes)     :", len(raw))
    print("Starts with BOM  :", raw.startswith(b"\xef\xbb\xbf"))
    print("First 150 bytes  :", raw[:150])

    if len(raw) == 0:
        print("[FAIL] File is empty (collector may be mid-write).")
        return None

    for enc in ("utf-8-sig", "utf-16", "latin-1"):
        try:
            text = raw.decode(enc)
            data = json.loads(text)
            print(f"[OK] Parsed with encoding: {enc}")
            break
        except Exception as exc:
            print(f"[..] {enc} failed: {exc}")
    else:
        print("[FAIL] Could not parse JSON with any encoding.")
        return None

    print("Top-level type   :", type(data).__name__)
    if not isinstance(data, dict):
        print("[FAIL] Top level is not an object {}. Backend expects a dict.")
        return None

    print("Top-level keys   :", list(data.keys()))
    return data


# ---------------------------------------------------------------------------
# STEP 3: structure of "values"
# ---------------------------------------------------------------------------
def step3_values(data: dict) -> None:
    hr("STEP 3: 'values' structure")

    if "values" not in data:
        print("[FAIL] No 'values' key at top level.")
        print("       Keys that exist:", list(data.keys()))
        return

    vals = data["values"]
    print("'values' type    :", type(vals).__name__)

    flat: dict = {}
    if isinstance(vals, dict):
        flat = vals
        print("Number of keys   :", len(flat))
        print("First 15 keys    :", list(flat.keys())[:15])
    elif isinstance(vals, list):
        print("Number of items  :", len(vals))
        print("First item       :", vals[0] if vals else None)
        for it in vals:
            if isinstance(it, dict):
                k = it.get("name") or it.get("id") or it.get("dataItemId")
                if k is not None:
                    flat[str(k)] = it.get("value")
    else:
        print("[FAIL] 'values' is neither dict nor list.")
        return

    print("\nExpected key check (case-insensitive):")
    lower = {k.lower(): k for k in flat}
    for key in EXPECTED_KEYS:
        real = lower.get(key.lower())
        if real is None:
            print(f"  [MISSING] {key}")
        else:
            val = flat[real]
            shown = str(val)
            if len(shown) > 70:
                shown = shown[:70] + "..."
            exact = "" if real == key else f"  (actual key: {real!r})"
            print(f"  [OK]      {key} = {shown}{exact}")

    print("\nDevice block     :", data.get("device"))
    print("extracted_at     :", data.get("extracted_at"))


# ---------------------------------------------------------------------------
# STEP 4: DB machines vs files
# ---------------------------------------------------------------------------
def step4_db(json_files: list[Path]) -> None:
    hr("STEP 4: MachineMaster rows vs JSON files")
    try:
        from config.db_config import db_cursor

        with db_cursor(database=DB_MASTER) as cursor:
            cursor.execute(
                f"""
                SELECT [SL_NO], [TAG_NO], [MachineName], [DisplayName]
                FROM dbo.[{MACHINE_MASTER_TABLE}]
                ORDER BY [order_no] ASC, [SL_NO] ASC;
                """
            )
            rows = cursor.fetchall()
    except Exception as exc:
        print("[FAIL] Could not read MachineMaster:", exc)
        return

    print(f"MachineMaster rows: {len(rows)}")
    index = {p.stem.strip().lower(): p for p in json_files}

    matched = 0
    for r in rows:
        names = [str(x).strip() for x in (r.SL_NO, r.TAG_NO, r.MachineName, r.DisplayName) if x]
        hit = next((index[n.lower()] for n in names if n.lower() in index), None)
        flag = "MATCH " if hit else "NO FILE"
        if hit:
            matched += 1
        print(
            f"  [{flag}] SL_NO={r.SL_NO!r:<10} TAG={r.TAG_NO!r:<8} "
            f"tried={[n + '.json' for n in names]} -> {hit.name if hit else None}"
        )

    print(f"\nMachines matched to a file: {matched}/{len(rows)}")
    if matched == 0:
        print("[FAIL] No machine row maps to any file in the folder.")
        print("       Either rename the JSON to <SL_NO>.json or fix SL_NO in MachineMaster.")


# ---------------------------------------------------------------------------
def main() -> None:
    json_files = step1_folder()

    targets = json_files
    if len(sys.argv) > 1:
        targets = [Path(ONLINE_JSON_PATH) / sys.argv[1]]

    for p in targets:
        data = step2_read(p)
        if data is not None:
            step3_values(data)

    step4_db(json_files)
    print("\nDone. Paste this whole output back and I can pinpoint the issue.")


if __name__ == "__main__":
    main()