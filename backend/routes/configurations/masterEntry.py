# backend/routes/configurations/masterEntry.py

import ipaddress
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator

from config.db_config import db_cursor
from config.settings import DB_MASTER, MACHINE_MASTER_TABLE
from utils.security import get_current_user

router = APIRouter(
    prefix="/api/configurations/machine-master",
    tags=["Machine Master Configuration"],
)

_COLUMNS = "[Machine_ID], [Tag_No], [Machine_name], [prefix], [input], [ip], [port], [device_id]"
_OUTPUT_COLUMNS = (
    "INSERTED.[Machine_ID], INSERTED.[Tag_No], INSERTED.[Machine_name], "
    "INSERTED.[prefix], INSERTED.[input], INSERTED.[ip], INSERTED.[port], "
    "INSERTED.[device_id]"
)


class MachineMasterPayload(BaseModel):
    Machine_ID: int = Field(..., ge=1)
    Tag_No: int = Field(..., ge=0)
    Machine_name: str = Field(..., min_length=1, max_length=100)
    prefix: str | None = Field(default=None, max_length=10)
    input: Literal[1, 2]
    ip: str = Field(..., min_length=7, max_length=20)
    port: int = Field(..., ge=1, le=65535)
    device_id: int | None = Field(default=None, ge=0)

    @field_validator("Machine_name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Machine name cannot be blank.")
        return cleaned

    @field_validator("prefix")
    @classmethod
    def clean_prefix(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @field_validator("ip")
    @classmethod
    def validate_ip(cls, v: str) -> str:
        cleaned = v.strip()
        try:
            ipaddress.IPv4Address(cleaned)
        except ValueError as exc:
            raise ValueError(f"Invalid IPv4 address '{cleaned}'.") from exc
        return cleaned


def _opt_int(value: Any) -> int | None:
    return int(value) if value is not None else None


def _row_to_machine(row: Any) -> dict[str, Any]:
    return {
        "Machine_ID": int(row.Machine_ID),
        "Tag_No": _opt_int(row.Tag_No),
        "Machine_name": str(row.Machine_name).strip() if row.Machine_name else "",
        "prefix": str(row.prefix).strip() if row.prefix else "",
        "input": _opt_int(row.input),
        "ip": str(row.ip).strip() if row.ip else "",
        "port": _opt_int(row.port),
        "device_id": _opt_int(row.device_id),
    }


def _params(payload: MachineMasterPayload) -> tuple:
    return (
        payload.Machine_ID,
        payload.Tag_No,
        payload.Machine_name,
        payload.prefix,
        payload.input,
        payload.ip,
        payload.port,
        payload.device_id,
    )


def ensure_machine_master_table() -> None:
    """Creates dbo.MACHINE_MASTER in the gateway database if it does not exist."""
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            IF OBJECT_ID(N'dbo.[{MACHINE_MASTER_TABLE}]', N'U') IS NULL
            BEGIN
                CREATE TABLE dbo.[{MACHINE_MASTER_TABLE}] (
                    Machine_ID INT PRIMARY KEY,
                    Tag_No INT,
                    Machine_name VARCHAR(100),
                    prefix VARCHAR(10),
                    input INT,
                    ip VARCHAR(20),
                    port INT,
                    device_id INT
                );
            END
            """
        )


def _require_admin_role(user: dict[str, Any]) -> None:
    if user.get("role") not in ("admin", "superadmin", "manager"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admin, superadmin, or manager can modify Machine Master records.",
        )


@router.get("")
def list_machines(
    _current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Returns all rows from [CUMI_MACHINE_MASTER_GATEWAY].[dbo].[MACHINE_MASTER]."""
    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"""
            SELECT {_COLUMNS}
            FROM dbo.[{MACHINE_MASTER_TABLE}]
            ORDER BY [Machine_ID] ASC;
            """
        )
        machines = [_row_to_machine(r) for r in cursor.fetchall()]
        return {
            "machines": machines,
            "total": len(machines),
            "next_machine_id": max((m["Machine_ID"] for m in machines), default=0) + 1,
        }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_machine(
    payload: MachineMasterPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Inserts a new machine with a user-specified Machine_ID."""
    _require_admin_role(current_user)

    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"SELECT TOP 1 [Machine_ID] FROM dbo.[{MACHINE_MASTER_TABLE}] WHERE [Machine_ID] = ?;",
            (payload.Machine_ID,),
        )
        if cursor.fetchone():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Machine ID '{payload.Machine_ID}' already exists.",
            )

        cursor.execute(
            f"""
            INSERT INTO dbo.[{MACHINE_MASTER_TABLE}] ({_COLUMNS})
            OUTPUT {_OUTPUT_COLUMNS}
            VALUES (?, ?, ?, ?, ?, ?, ?, ?);
            """,
            _params(payload),
        )
        created = _row_to_machine(cursor.fetchone())

    return {"message": "Machine added successfully.", "machine": created}


@router.put("/{original_machine_id}")
def update_machine(
    original_machine_id: int,
    payload: MachineMasterPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Updates the machine identified by original_machine_id (Machine_ID itself may change)."""
    _require_admin_role(current_user)

    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"SELECT TOP 1 [Machine_ID] FROM dbo.[{MACHINE_MASTER_TABLE}] WHERE [Machine_ID] = ?;",
            (original_machine_id,),
        )
        if not cursor.fetchone():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Machine with ID {original_machine_id} not found.",
            )

        if payload.Machine_ID != original_machine_id:
            cursor.execute(
                f"SELECT TOP 1 [Machine_ID] FROM dbo.[{MACHINE_MASTER_TABLE}] WHERE [Machine_ID] = ?;",
                (payload.Machine_ID,),
            )
            if cursor.fetchone():
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Machine ID '{payload.Machine_ID}' is already used by another machine.",
                )

        cursor.execute(
            f"""
            UPDATE dbo.[{MACHINE_MASTER_TABLE}]
            SET [Machine_ID] = ?,
                [Tag_No] = ?,
                [Machine_name] = ?,
                [prefix] = ?,
                [input] = ?,
                [ip] = ?,
                [port] = ?,
                [device_id] = ?
            OUTPUT {_OUTPUT_COLUMNS}
            WHERE [Machine_ID] = ?;
            """,
            _params(payload) + (original_machine_id,),
        )
        updated = _row_to_machine(cursor.fetchone())

    return {"message": "Machine updated successfully.", "machine": updated}


@router.delete("/{machine_id}")
def delete_machine(
    machine_id: int,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    """Deletes a machine by Machine_ID."""
    _require_admin_role(current_user)

    with db_cursor(database=DB_MASTER) as cursor:
        cursor.execute(
            f"DELETE FROM dbo.[{MACHINE_MASTER_TABLE}] WHERE [Machine_ID] = ?;",
            (machine_id,),
        )
        if cursor.rowcount == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Machine with ID {machine_id} not found.",
            )
    return {"message": f"Machine ID {machine_id} deleted successfully."}