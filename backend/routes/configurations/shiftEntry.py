# backend/routes/configurations/shiftEntry.py

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator

from config.db_config import db_cursor
from config.settings import DB_MASTER, ShiftTable
from utils.security import get_current_user

router = APIRouter(
    prefix="/api/configurations/shift-details",
    tags=["Shift Details Configuration"],
)

ALLOWED_SHIFTS = (
    "Shift 1",
    "Shift 2",
    "Shift 3",
    "General Shift",
    "Day Overall",
)

_COLUMNS = (
    "[ID], [Shiftname], [IsTodayNextDay], "
    "[shiftStartTimeHours], [shiftStartTimeMinutes], "
    "[shiftEndTimeHours], [shiftEndTimeMinutes]"
)
_INSERT_COLUMNS = (
    "[Shiftname], [IsTodayNextDay], "
    "[shiftStartTimeHours], [shiftStartTimeMinutes], "
    "[shiftEndTimeHours], [shiftEndTimeMinutes]"
)
_OUTPUT_COLUMNS = (
    "INSERTED.[ID], INSERTED.[Shiftname], INSERTED.[IsTodayNextDay], "
    "INSERTED.[shiftStartTimeHours], INSERTED.[shiftStartTimeMinutes], "
    "INSERTED.[shiftEndTimeHours], INSERTED.[shiftEndTimeMinutes]"
)


class ShiftDetailsPayload(BaseModel):
    Shiftname: str = Field(..., min_length=1, max_length=50)
    IsTodayNextDay: Literal["Today", "NextDay"]
    shiftStartTimeHours: int = Field(..., ge=0, le=23)
    shiftStartTimeMinutes: int = Field(..., ge=0, le=59)
    shiftEndTimeHours: int = Field(..., ge=0, le=23)
    shiftEndTimeMinutes: int = Field(..., ge=0, le=59)

    @field_validator("Shiftname")
    @classmethod
    def validate_shiftname(cls, v: str) -> str:
        cleaned = v.strip()
        canonical_map = {s.lower(): s for s in ALLOWED_SHIFTS}
        if cleaned.lower() not in canonical_map:
            raise ValueError(
                f"Invalid shift '{cleaned}'. Allowed shifts: {', '.join(ALLOWED_SHIFTS)}."
            )
        return canonical_map[cleaned.lower()]


def _row_to_shift(row: Any) -> dict[str, Any]:
    return {
        "ID": int(row.ID),
        "Shiftname": str(row.Shiftname).strip() if row.Shiftname else "",
        "IsTodayNextDay": str(row.IsTodayNextDay).strip() if row.IsTodayNextDay else "Today",
        "shiftStartTimeHours": int(row.shiftStartTimeHours) if row.shiftStartTimeHours is not None else 0,
        "shiftStartTimeMinutes": int(row.shiftStartTimeMinutes) if row.shiftStartTimeMinutes is not None else 0,
        "shiftEndTimeHours": int(row.shiftEndTimeHours) if row.shiftEndTimeHours is not None else 0,
        "shiftEndTimeMinutes": int(row.shiftEndTimeMinutes) if row.shiftEndTimeMinutes is not None else 0,
    }


def _params(payload: ShiftDetailsPayload) -> tuple:
    return (
        payload.Shiftname,
        payload.IsTodayNextDay,
        payload.shiftStartTimeHours,
        payload.shiftStartTimeMinutes,
        payload.shiftEndTimeHours,
        payload.shiftEndTimeMinutes,
    )


def ensure_shift_details_table() -> None:
    """Creates dbo.ShiftDetails in the gateway database if it does not exist."""
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            IF OBJECT_ID(N'dbo.[{ShiftTable}]', N'U') IS NULL
            BEGIN
                CREATE TABLE dbo.[{ShiftTable}] (
                    ID INT IDENTITY(1,1) PRIMARY KEY,
                    Shiftname VARCHAR(50),
                    IsTodayNextDay VARCHAR(30),
                    shiftStartTimeHours INT,
                    shiftStartTimeMinutes INT,
                    shiftEndTimeHours INT,
                    shiftEndTimeMinutes INT
                );
            END
            """
        )


def _require_admin_role(user: dict[str, Any]) -> None:
    if user.get("role") not in ("admin", "superadmin", "manager"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admin, superadmin, or manager can modify Shift Details records.",
        )


@router.get("")
def list_shifts(
    _current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Returns all configured shifts plus remaining unconfigured shifts."""
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            SELECT {_COLUMNS}
            FROM dbo.[{ShiftTable}]
            ORDER BY [ID] ASC;
            """
        )
        shifts = [_row_to_shift(r) for r in cursor.fetchall()]

    existing_lower = {s["Shiftname"].lower() for s in shifts}
    available_shifts = [s for s in ALLOWED_SHIFTS if s.lower() not in existing_lower]

    return {
        "shifts": shifts,
        "available_shifts": available_shifts,
        "total": len(shifts),
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_shift(
    payload: ShiftDetailsPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Inserts a new shift record if not already present."""
    _require_admin_role(current_user)

    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"SELECT TOP 1 [ID] FROM dbo.[{ShiftTable}] WHERE LOWER(LTRIM(RTRIM([Shiftname]))) = LOWER(?);",
            (payload.Shiftname,),
        )
        if cursor.fetchone():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Shift '{payload.Shiftname}' is already configured.",
            )

        cursor.execute(
            f"""
            INSERT INTO dbo.[{ShiftTable}] ({_INSERT_COLUMNS})
            OUTPUT {_OUTPUT_COLUMNS}
            VALUES (?, ?, ?, ?, ?, ?);
            """,
            _params(payload),
        )
        created = _row_to_shift(cursor.fetchone())

    return {"message": "Shift added successfully.", "shift": created}


@router.put("/{shift_id}")
def update_shift(
    shift_id: int,
    payload: ShiftDetailsPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Updates an existing shift identified by ID."""
    _require_admin_role(current_user)

    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"SELECT TOP 1 [ID] FROM dbo.[{ShiftTable}] WHERE [ID] = ?;",
            (shift_id,),
        )
        if not cursor.fetchone():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Shift with ID {shift_id} not found.",
            )

        cursor.execute(
            f"SELECT TOP 1 [ID] FROM dbo.[{ShiftTable}] WHERE LOWER(LTRIM(RTRIM([Shiftname]))) = LOWER(?) AND [ID] <> ?;",
            (payload.Shiftname, shift_id),
        )
        if cursor.fetchone():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Shift '{payload.Shiftname}' is already configured in another row.",
            )

        cursor.execute(
            f"""
            UPDATE dbo.[{ShiftTable}]
            SET [Shiftname] = ?,
                [IsTodayNextDay] = ?,
                [shiftStartTimeHours] = ?,
                [shiftStartTimeMinutes] = ?,
                [shiftEndTimeHours] = ?,
                [shiftEndTimeMinutes] = ?
            OUTPUT {_OUTPUT_COLUMNS}
            WHERE [ID] = ?;
            """,
            _params(payload) + (shift_id,),
        )
        updated = _row_to_shift(cursor.fetchone())

    return {"message": "Shift updated successfully.", "shift": updated}


@router.delete("/{shift_id}")
def delete_shift(
    shift_id: int,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    """Deletes a shift by ID."""
    _require_admin_role(current_user)

    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"DELETE FROM dbo.[{ShiftTable}] WHERE [ID] = ?;",
            (shift_id,),
        )
        if cursor.rowcount == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Shift with ID {shift_id} not found.",
            )
    return {"message": f"Shift ID {shift_id} deleted successfully."}