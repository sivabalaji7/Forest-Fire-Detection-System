import json
import threading
import time
from datetime import datetime, timezone
import bridge

SAMPLES = [
    {"id": "S-07", "temp": 28.4, "hum": 55.0, "smoke": 1, "motion": 0, "motionEvent": False, "eventId": 0, "trigger": "poll"},
    {"id": "S-07", "temp": 29.0, "hum": 54.0, "smoke": 0, "motion": 0, "motionEvent": False, "eventId": 0, "trigger": "poll"},
    {"id": "S-07", "temp": 30.2, "hum": 52.0, "smoke": 0, "motion": 1, "motionEvent": True,  "eventId": 1, "trigger": "motion"},
    {"id": "S-07", "temp": 44.5, "hum": 40.0, "smoke": 0, "motion": 0, "motionEvent": False, "eventId": 1, "trigger": "poll"},
]

def inject_samples():
    time.sleep(0.5)
    for raw in SAMPLES:
        line = json.dumps(raw)
        parsed = json.loads(line)
        now_iso = datetime.now(timezone.utc).isoformat()
        now_mono = time.monotonic()
        with bridge.lock:
            sos_active = bool(bridge.state["sos"])
            status, reasons, confirmed_smoke = bridge.evaluate_telemetry(parsed, sos_active)
            motion_event = bool(parsed.get("motionEvent", False))
            updated = {
                "id": parsed["id"],
                "temp": parsed["temp"],
                "hum": parsed["hum"],
                "smoke": parsed["smoke"],
                "smokeAlert": confirmed_smoke,
                "motion": parsed["motion"],
                "motionEvent": motion_event,
                "eventId": parsed["eventId"],
                "trigger": parsed["trigger"],
                "reasons": reasons,
                "status": status,
                "sos": sos_active,
                "updatedAt": now_iso,
            }
            bridge.state = updated
            log_it, log_trigger = bridge.should_log_event(motion_event, reasons, now_mono)
            if log_it:
                rec = {**updated, "timestamp": now_iso, "trigger": log_trigger}
                bridge.events.append(rec)
                bridge.append_event_csv(rec)
        print("INJECTED ->", bridge.state["status"], bridge.state["reasons"])
        time.sleep(1.0)

if __name__ == "__main__":
    threading.Thread(target=inject_samples, daemon=True).start()
    import uvicorn
    uvicorn.run(bridge.app, host="127.0.0.1", port=8000)