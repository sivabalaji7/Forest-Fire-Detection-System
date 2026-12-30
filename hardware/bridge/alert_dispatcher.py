import json
import os
import threading
from datetime import datetime, timezone
from pathlib import Path

import firebase_admin
from firebase_admin import credentials, db, messaging

ALERT_FILE = Path("active_alert.json")
ALERT_TEMP_C = float(os.environ.get("ALERT_TEMP_C", "27.0"))
FIREBASE_CRED_PATH = os.environ.get("FIREBASE_CRED_PATH", "")
FIREBASE_DB_URL = os.environ.get("FIREBASE_DB_URL", "").rstrip("/")
FCM_TOPIC = os.environ.get("FCM_TOPIC", "forest_alerts")
FCM_DEVICE_TOKEN = os.environ.get("FCM_DEVICE_TOKEN", "")

_file_lock = threading.Lock()
_state_lock = threading.Lock()
_active_reasons: set[str] = set()
_firebase_ready = False


def _init_firebase() -> None:
    global _firebase_ready
    if _firebase_ready:
        return
    if not FIREBASE_CRED_PATH or not Path(FIREBASE_CRED_PATH).exists():
        return
    try:
        if not firebase_admin._apps:
            cred = credentials.Certificate(FIREBASE_CRED_PATH)
            options = {"databaseURL": FIREBASE_DB_URL} if FIREBASE_DB_URL else None
            firebase_admin.initialize_app(cred, options=options)
        _firebase_ready = True
    except Exception as exc:
        print(f"[ALERT_FB_INIT_ERR] {exc}")


_init_firebase()


def write_alert_file(alert_doc: dict) -> None:
    tmp_file = ALERT_FILE.with_suffix(".tmp")
    payload = json.dumps(alert_doc, indent=2, ensure_ascii=False)
    with _file_lock:
        with tmp_file.open("w", encoding="utf-8") as handle:
            handle.write(payload + "\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_file, ALERT_FILE)


def _sync_alert_to_firebase(alert_doc: dict, newly_raised: list[str]) -> None:
    _init_firebase()
    if not _firebase_ready:
        return

    sensor_id = str(alert_doc["sensorId"])

    if FIREBASE_DB_URL:
        try:
            db.reference("alerts/latest", url=FIREBASE_DB_URL).set(alert_doc)
            db.reference(f"nodes/{sensor_id}/alert", url=FIREBASE_DB_URL).set(alert_doc)
        except Exception as exc:
            print(f"[ALERT_RTDB_ERR] {exc}")

    if not newly_raised:
        return

    data_payload = {
        "sensorId": sensor_id,
        "reasons": ", ".join(alert_doc["reasons"]),
        "temp": str(alert_doc["temp"]),
        "hum": str(alert_doc["hum"]),
        "status": str(alert_doc["status"]),
        "smoke": str(alert_doc["smoke"]),
        "sos": str(alert_doc["sos"]).lower(),
        "message": str(alert_doc["message"]),
        "updatedAt": str(alert_doc["updatedAt"]),
    }

    msg_kwargs = {
        "data": data_payload,
        "android": messaging.AndroidConfig(priority="high"),
    }
    if FCM_DEVICE_TOKEN:
        msg_kwargs["token"] = FCM_DEVICE_TOKEN
    else:
        msg_kwargs["topic"] = FCM_TOPIC

    try:
        msg_id = messaging.send(messaging.Message(**msg_kwargs))
        print(f"[ALERT_FCM_SENT] {msg_id} -> {newly_raised}")
    except Exception as exc:
        print(f"[ALERT_FCM_ERR] {exc}")


def handle_alert_transition(snapshot: dict, force_reasons: list[str] | None = None) -> dict:
    temp = float(snapshot.get("temp", 0.0))
    sensor_error = bool(snapshot.get("sensorError", False))
    sos = bool(snapshot.get("sos", False))

    reasons = set(force_reasons or snapshot.get("reasons") or [])
    if (not sensor_error) and (temp > ALERT_TEMP_C):
        reasons.add("HIGH_TEMP")

    ordered_reasons = sorted(r for r in reasons if r in ("HIGH_TEMP", "SMOKE", "SOS"))

    with _state_lock:
        newly_raised = sorted(set(ordered_reasons) - _active_reasons)
        _active_reasons.clear()
        _active_reasons.update(ordered_reasons)

    if not ordered_reasons:
        return {"triggered": False, "reasons": []}

    status = "SOS" if "SOS" in ordered_reasons else "CRITICAL"
    now_iso = snapshot.get("updatedAt") or datetime.now(timezone.utc).isoformat()
    sensor_id = str(snapshot.get("id", "S-07"))

    alert_doc = {
        "active": True,
        "sensorId": sensor_id,
        "status": status,
        "reasons": ordered_reasons,
        "newlyRaised": newly_raised,
        "message": (
            f"{sensor_id} alert: {', '.join(ordered_reasons)} "
            f"(Temp {temp}C, Hum {snapshot.get('hum', 0)}%, Smoke {snapshot.get('smoke', 0)})"
        ),
        "temp": temp,
        "hum": snapshot.get("hum", 0.0),
        "smoke": snapshot.get("smoke", 0),
        "smokeAlert": bool(snapshot.get("smokeAlert", False)),
        "sos": sos,
        "updatedAt": now_iso,
    }

    write_alert_file(alert_doc)
    threading.Thread(
        target=_sync_alert_to_firebase,
        args=(alert_doc, newly_raised),
        daemon=True,
    ).start()

    return {"triggered": True, "reasons": ordered_reasons, "newlyRaised": newly_raised}


def clear_alert_reason(reason: str) -> None:
    with _state_lock:
        _active_reasons.discard(reason)