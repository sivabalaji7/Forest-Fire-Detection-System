import csv
import json
import os
import threading
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path

import firebase_admin
import serial
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from firebase_admin import credentials, db, messaging

from alert_dispatcher import clear_alert_reason, handle_alert_transition

PORT = "COM5"
BAUD = 115200
LOG_FILE = Path("events_log.csv")
LATEST_JSON_FILE = Path("latest_telemetry.json")
STREAM_JSONL_FILE = Path("telemetry_stream.jsonl")
MAX_MEMORY_EVENTS = 200

FIREBASE_CRED_PATH = os.environ.get("FIREBASE_CRED_PATH", "")
FIREBASE_DB_URL = os.environ.get("FIREBASE_DB_URL", "").rstrip("/")
FCM_TOPIC = os.environ.get("FCM_TOPIC", "forest_alerts")
FCM_DEVICE_TOKEN = os.environ.get("FCM_DEVICE_TOKEN", "")

# Temporary test threshold (revert TEMP_ALERT_C -> 42.0 after testing)
TEMP_ALERT_C = 27.0
USE_ANALOG_SMOKE = False      # False = digital DO (active-LOW), True = analog AO (ADC)
SMOKE_ADC_THRESH = 1800
CONFIRM_WINDOW = 3            # Recent samples to check for noisy alerts
CONFIRM_HITS = 2              # Required hits in window before raising SMOKE/HIGH_TEMP
LOG_COOLDOWN_SEC = 10.0       # Minimum gap between duplicate CSV rows per reason key

CSV_COLUMNS = [
    "timestamp",
    "id",
    "eventId",
    "trigger",
    "reasons",
    "status",
    "temp",
    "hum",
    "smoke",
    "smokeAlert",
    "motion",
    "motionEvent",
    "sos",
]

app = FastAPI(title="Forest Safety Bridge")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

lock = threading.Lock()
live_lock = threading.Lock()
events: list[dict] = []
temp_hits: deque[bool] = deque(maxlen=CONFIRM_WINDOW)
smoke_hits: deque[bool] = deque(maxlen=CONFIRM_WINDOW)
last_logged_at: dict[str, float] = {}
fcm_ready = False
db_ready = False

if FIREBASE_CRED_PATH and Path(FIREBASE_CRED_PATH).exists():
    try:
        if not firebase_admin._apps:
            cred = credentials.Certificate(FIREBASE_CRED_PATH)
            init_options = {"databaseURL": FIREBASE_DB_URL} if FIREBASE_DB_URL else None
            firebase_admin.initialize_app(cred, options=init_options)
        fcm_ready = True
        db_ready = bool(FIREBASE_DB_URL)
    except Exception as exc:
        print(f"[FCM_INIT_ERR] {exc}")

state: dict = {
    "id": "S-07",
    "temp": 0.0,
    "hum": 0.0,
    "smoke": 0,
    "smokeAlert": False,
    "motion": 0,
    "motionEvent": False,
    "eventId": 0,
    "trigger": "init",
    "reasons": [],
    "status": "WAITING",
    "sos": False,
    "sensorError": False,
    "updatedAt": None,
}


def evaluate_telemetry(parsed: dict, sos_active: bool) -> tuple[str, list[str], bool, bool]:
    sensor_error = bool(parsed.get("sensorError", False))
    temp = float(parsed.get("temp", 0.0))
    smoke_raw = int(parsed.get("smoke", 0))

    raw_high_temp = (not sensor_error) and (temp > TEMP_ALERT_C)
    raw_smoke = (not sensor_error) and (
        (smoke_raw > SMOKE_ADC_THRESH) if USE_ANALOG_SMOKE else (smoke_raw == 0)
    )

    temp_hits.append(raw_high_temp)
    smoke_hits.append(raw_smoke)

    confirmed_temp = sum(temp_hits) >= CONFIRM_HITS
    confirmed_smoke = sum(smoke_hits) >= CONFIRM_HITS

    reasons: list[str] = []
    if confirmed_temp:
        reasons.append("HIGH_TEMP")
    if confirmed_smoke:
        reasons.append("SMOKE")
    if sos_active:
        reasons.append("SOS")

    if reasons:
        status = "ALERT"
    elif sensor_error:
        status = "SENSOR_ERR"
    else:
        status = "OK"

    return status, reasons, confirmed_smoke, sensor_error


def append_event_csv(record: dict) -> None:
    file_exists = LOG_FILE.exists()
    row = {col: record.get(col, "") for col in CSV_COLUMNS}
    if isinstance(row["reasons"], list):
        row["reasons"] = "|".join(row["reasons"])

    with LOG_FILE.open("a", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_COLUMNS)
        if not file_exists:
            writer.writeheader()
        writer.writerow(row)


def write_live_files(snapshot: dict) -> None:
    payload = json.dumps(snapshot, ensure_ascii=False)
    tmp_file = LATEST_JSON_FILE.with_suffix(".tmp")

    with live_lock:
        with tmp_file.open("w", encoding="utf-8") as handle:
            handle.write(payload + "\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_file, LATEST_JSON_FILE)

        with STREAM_JSONL_FILE.open("a", encoding="utf-8") as handle:
            handle.write(payload + "\n")


def sync_rtdb_telemetry(snapshot: dict) -> None:
    if not (fcm_ready and db_ready and FIREBASE_DB_URL):
        return

    payload = {
        "id": snapshot["id"],
        "temp": snapshot["temp"],
        "hum": snapshot["hum"],
        "smoke": snapshot["smoke"],
        "smokeAlert": snapshot["smokeAlert"],
        "motion": snapshot["motion"],
        "motionEvent": snapshot["motionEvent"],
        "status": snapshot["status"],
        "reasons": snapshot["reasons"],
        "sos": snapshot["sos"],
        "sensorError": snapshot["sensorError"],
        "updatedAt": snapshot["updatedAt"],
    }
    try:
        db.reference(f"nodes/{snapshot['id']}", url=FIREBASE_DB_URL).set(payload)
    except Exception as exc:
        print(f"[RTDB_ERR] {exc}")


def should_log_event(motion_event: bool, reasons: list[str], now_mono: float) -> tuple[bool, str]:
    keys: list[str] = []
    if motion_event:
        keys.append("MOTION")
    for r in ("SMOKE", "HIGH_TEMP", "SOS"):
        if r in reasons:
            keys.append(r)

    if not keys:
        return False, ""

    due_keys = [k for k in keys if (now_mono - last_logged_at.get(k, -1e9)) >= LOG_COOLDOWN_SEC]
    if not due_keys:
        return False, ""

    for k in due_keys:
        last_logged_at[k] = now_mono
    return True, "+".join(due_keys)


def read_serial() -> None:
    global state
    while True:
        try:
            with serial.Serial(PORT, BAUD, timeout=1) as ser:
                while True:
                    raw_line = ser.readline().decode("utf-8", errors="ignore").strip()
                    if not (raw_line.startswith("{") and raw_line.endswith("}")):
                        continue

                    try:
                        parsed = json.loads(raw_line)
                    except json.JSONDecodeError:
                        continue

                    if "boot" in parsed:
                        continue

                    now_iso = datetime.now(timezone.utc).isoformat()
                    now_mono = time.monotonic()

                    with lock:
                        sos_active = bool(state["sos"])
                        status, reasons, confirmed_smoke, sensor_error = evaluate_telemetry(
                            parsed, sos_active
                        )
                        motion_event = bool(parsed.get("motionEvent", False))

                        temp_val = (
                            state["temp"]
                            if (sensor_error and state["updatedAt"] is not None)
                            else float(parsed.get("temp", 0.0))
                        )
                        hum_val = (
                            state["hum"]
                            if (sensor_error and state["updatedAt"] is not None)
                            else float(parsed.get("hum", 0.0))
                        )

                        updated = {
                            "id": parsed.get("id", state["id"]),
                            "temp": temp_val,
                            "hum": hum_val,
                            "smoke": int(parsed.get("smoke", 0)),
                            "smokeAlert": confirmed_smoke,
                            "motion": int(parsed.get("motion", 0)),
                            "motionEvent": motion_event,
                            "eventId": int(parsed.get("eventId", state["eventId"])),
                            "trigger": str(parsed.get("trigger", "poll")),
                            "reasons": reasons,
                            "status": status,
                            "sos": sos_active,
                            "sensorError": sensor_error,
                            "updatedAt": now_iso,
                        }
                        state = updated
                        write_live_files(updated)
                        threading.Thread(
                            target=sync_rtdb_telemetry,
                            args=(dict(updated),),
                            daemon=True,
                        ).start()
                        handle_alert_transition(updated)

                        log_it, log_trigger = should_log_event(motion_event, reasons, now_mono)
                        if log_it:
                            record = dict(updated)
                            record["timestamp"] = now_iso
                            record["trigger"] = log_trigger
                            events.append(record)
                            if len(events) > MAX_MEMORY_EVENTS:
                                del events[: len(events) - MAX_MEMORY_EVENTS]
                            append_event_csv(record)
        except Exception as exc:
            with lock:
                state = {
                    **state,
                    "status": f"SERIAL_ERR: {exc}",
                    "updatedAt": datetime.now(timezone.utc).isoformat(),
                }
            time.sleep(2)


threading.Thread(target=read_serial, daemon=True).start()


@app.get("/status")
def get_status():
    with lock:
        return dict(state)


@app.get("/events")
def get_events(limit: int = 50):
    safe_limit = max(1, min(limit, MAX_MEMORY_EVENTS))
    with lock:
        return {"count": len(events), "events": events[-safe_limit:]}


@app.post("/sos")
def trigger_sos():
    now_iso = datetime.now(timezone.utc).isoformat()
    with lock:
        state["sos"] = True
        if "SOS" not in state["reasons"]:
            state["reasons"] = [*state["reasons"], "SOS"]
        state["status"] = "ALERT"
        state["updatedAt"] = now_iso
        snapshot = dict(state)
        threading.Thread(
            target=sync_rtdb_telemetry,
            args=(snapshot,),
            daemon=True,
        ).start()
        handle_alert_transition(snapshot, force_reasons=[*snapshot["reasons"], "SOS"])
        record = dict(snapshot)
        record["timestamp"] = now_iso
        record["trigger"] = "SOS"
        events.append(record)
        if len(events) > MAX_MEMORY_EVENTS:
            del events[: len(events) - MAX_MEMORY_EVENTS]
        append_event_csv(record)
        return {"ok": True, "sos": True}


@app.post("/sos/clear")
def clear_sos():
    with lock:
        state["sos"] = False
        state["reasons"] = [r for r in state["reasons"] if r != "SOS"]
        if state["reasons"]:
            state["status"] = "ALERT"
        elif state["sensorError"]:
            state["status"] = "SENSOR_ERR"
        else:
            state["status"] = "OK"
        state["updatedAt"] = datetime.now(timezone.utc).isoformat()
        snapshot = dict(state)
        threading.Thread(
            target=sync_rtdb_telemetry,
            args=(snapshot,),
            daemon=True,
        ).start()
        clear_alert_reason("SOS")
        handle_alert_transition(snapshot)
        return {"ok": True, "sos": False}