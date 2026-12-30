# Forest Guard

Real-time forest fire and smoke monitoring with ESP32 sensors, a FastAPI guard alert bridge, Firebase RTDB/FCM, and an Android Tourist Mode app.

## Repository Layout

- `hardware/firmware/` — ESP32 Arduino sketch for fire, smoke, and environmental sensing
- `hardware/bridge/` — `bridge.py`, `alert_dispatcher.py`, and `sim_test.py`
- `android/` — Android client (`MainActivity`, `ForestGuardMessagingService.kt`, Tourist Mode, and Gradle project)

## Dependencies

- **Python:** `fastapi`, `uvicorn`, `pyserial`, `firebase-admin`
- **Environment variables:** `FIREBASE_CRED_PATH`, `FIREBASE_DB_URL` (keep service account JSONs and runtime logs out of Git)

## Workflow

### 1. Setting It Up
- Mount the **ESP32**, **fire sensor**, and **smoke sensor** on a breadboard.
- Wire sensor power, ground, and signal lines according to the pin definitions in `hardware/firmware/`.
- Connect the ESP32 to your PC over USB and note the assigned serial port (for example, `COM5`).

### 2. Linking It
- Open the sketch from `hardware/firmware/` in **Arduino IDE**, select your ESP32 board and port, and flash the firmware.
- Verify the serial monitor is closed before starting the bridge so the COM port is not locked.
- From `hardware/bridge/`, configure `FIREBASE_CRED_PATH` and `FIREBASE_DB_URL`, then start the bridge with Uvicorn:
  ```bash
  uvicorn bridge:app --host 0.0.0.0 --port 8000
For detailed setup pin to pin visit my article on hashnode.
