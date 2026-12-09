# backend/datalogging/config/settings.py

from datetime import timedelta, timezone
from pathlib import Path

_BASE_DIR = Path(__file__).resolve().parent.parent  # backend/datalogging

# ---------------------------------------------------------------------------
# SQL Server connection
# ---------------------------------------------------------------------------
SERVER_NAME: str = r"EDS\SQLEXPRESSCUMI"

# Leave DB_UID empty to use Windows Trusted_Connection
DB_UID: str = ""
DB_PWD: str = ""
DB_LOGIN_TIMEOUT_SECONDS: int = 15

# ---------------------------------------------------------------------------
# Machine master & shift details (read-only)
# MACHINE_MASTER columns used: Machine_ID, Tag_No, Machine_name, prefix, input
# ShiftDetails columns used: ID, Shiftname, IsTodayNextDay,
#   shiftStartTimeHours, shiftStartTimeMinutes, shiftEndTimeHours, shiftEndTimeMinutes
# ---------------------------------------------------------------------------
DB_GATEWAY: str = "CUMI_MACHINE_MASTER_GATEWAY"
MACHINE_MASTER_TABLE: str = "MACHINE_MASTER"
SHIFT_DETAILS_TABLE: str = "ShiftDetails"

# ---------------------------------------------------------------------------
# History database (created automatically if it does not exist)
# One table per machine, named from HISTORY_TABLE_TEMPLATE, e.g. S1N1
# ---------------------------------------------------------------------------
DB_HISTORY: str = "MACHINE_HISTORY"
HISTORY_TABLE_TEMPLATE: str = "S1N{machine_id}"
TIMESTAMP_COLUMN: str = "Timestamp"
HISTORY_STATUS_COLUMN: str = "MachineStatus"
ON_STATUS_SUFFIX: str = "ON_STATUS"
RUN_STATUS_SUFFIX: str = "RUN_STATUS"
ON_TIME_SUFFIX: str = "ON_TIME"
RUN_TIME_SUFFIX: str = "RUN_TIME"
TIME_VALUE_IN_SECONDS: float = 1.0

# ---------------------------------------------------------------------------
# Daywise shift summary database & table (MachineOptimizer.dbo.MachineDataDayWise)
# ---------------------------------------------------------------------------
DB_OPTIMIZER: str = "MachineOptimizer"
DAYWISE_TABLE: str = "MachineDataDayWise"

# Interval (seconds) for checking history tables and updating daywise shift totals
DAYWISE_INTERVAL_SECONDS: int = 120

# Number of past days to continuously backfill in addition to today (2 -> today-2, today-1, today)
DAYWISE_BACKFILL_DAYS: int = 2

# ---------------------------------------------------------------------------
# Source JSON files (one per machine, named from Tag_No), e.g. S1N1.json
# Change SOURCE_FOLDER to an absolute path if the files live elsewhere,
# e.g. Path(r"D:\gateway\source")
# ---------------------------------------------------------------------------
SOURCE_FOLDER: Path = Path(r"D:\MeterConfig\Backend\data")
SOURCE_FILE_TEMPLATE: str = "S1N{tag_no}.json"

# ---------------------------------------------------------------------------
# Logging behaviour
# ---------------------------------------------------------------------------
# Seconds between records. Records are stamped on exact interval boundaries
# (20 -> hh:mm:00, hh:mm:20, hh:mm:40). Restart the service after changing it.
LOG_INTERVAL_SECONDS: int = 120

# A source file older than this is treated as a communication disconnect.
SOURCE_STALE_AFTER_SECONDS: int = 120

# True  -> skip parameter values when the JSON source is not Online (status is still logged)
# False -> always store whatever the JSON contains
LOG_ONLY_WHEN_ONLINE: bool = True

# Timestamps are stored in IST (UTC+05:30), same as the auth tables
TIMEZONE_OFFSET_MINUTES: int = 330
LOCAL_TZ = timezone(timedelta(minutes=TIMEZONE_OFFSET_MINUTES))

# Service log file (rotating)
LOG_DIR: Path = _BASE_DIR / "logs"
LOG_FILE_NAME: str = "datalogging.log"