# backend/main.py

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

from config.db_config import check_db_health, ensure_auth_tables
from config.settings import (
    BACKEND_HOST,
    BACKEND_PORT,
    CORS_ORIGINS,
    CORS_ORIGIN_REGEX,
)
from routes.auth.auth_routes import router as auth_router

from routes.configurations.masterEntry import router as machine_master_router, ensure_machine_master_table
from routes.configurations.shiftEntry import router as shift_router, ensure_shift_details_table

from routes.timeline.timeline_routes import router as timeline_router
from routes.machine.meter_wise_routes import router as machine_meter_router
from routes.machine.live_routes import router as machine_live_router
from routes.machine.history_routes import router as machine_history_router
from routes.machine.efficiency_routes import router as machine_efficiency_router
from routes.machine.status_routes import router as machine_status_router
from routes.machine.downtime_routes import router as downtime_router
from routes.machine.home_routes import router as home_router



@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        ensure_auth_tables()
        print("[STARTUP] Auth tables verified in CUMI_MACHINE_MASTER.")
    except Exception as exc:
        print(f"[STARTUP WARNING] Could not verify auth tables: {exc}")
    yield


app = FastAPI(
    title="CUMI_PMMS API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(timeline_router)
app.include_router(machine_meter_router)

# Master Routes
app.include_router(machine_master_router)
app.include_router(shift_router)

app.include_router(machine_efficiency_router)

app.include_router(machine_live_router)
app.include_router(machine_history_router)
app.include_router(machine_status_router)
app.include_router(downtime_router)
app.include_router(home_router)


@app.get("/health")
def health_check():
    db_ok = check_db_health()
    return {
        "status": "ok" if db_ok else "degraded",
        "database": "connected" if db_ok else "unavailable",
    }


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host=BACKEND_HOST,
        port=BACKEND_PORT,
        reload=False,
    )
