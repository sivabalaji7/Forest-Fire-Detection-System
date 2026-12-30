# Forest Guard

**Forest Guard** is an end-to-end forest fire detection and alert system built to spot early fire hazards and warn forest guards before a small flare-up spreads.

> Built for **EcoSpark**, the IoT club hackathon at Anurag University — **2nd Place**.

---

## How It Works (The Real-World Setup)

Instead of relying on manual patrols alone, the system splits the work across three places:

1. **In the Forest (Sensor Node)**  
   A compact, self-contained sensor module (ESP32 + temperature & smoke sensors) is placed in the forest zone to continuously monitor heat and smoke levels.

2. **In the Guard’s Office (Base Server)**  
   A local server system receives the live telemetry from the sensor node, watches it around the clock, and checks for abnormal spikes in temperature or smoke.

3. **On the Guard’s Phone (Alert App)**  
   The moment a hazard threshold is crossed, the system immediately pushes an alert to the guard’s Android phone so they can respond right away—while also keeping **Tourist Mode** available to show visitors normal status or emergency warnings.

---

## Prototype Implementation

For the hackathon prototype, we connected the full loop end to end:

* **Hardware Node:** ESP32 with a DHT11 temperature sensor and an MQ smoke sensor wired on a breadboard.
* **Server Bridge:** A Python + FastAPI service reading live sensor data over USB serial and checking alert conditions.
* **Cloud & Messaging:** Firebase Realtime Database for live telemetry and Firebase Cloud Messaging (FCM) for instant push notifications.
* **Mobile App:** An Android app displaying live status, guard alerts, and Tourist Mode.

*(In a full outdoor deployment, the USB connection between the forest node and the guard’s office would be replaced by long-range wireless communication such as LoRa or cellular/Wi-Fi.)*

---

## Repository Structure

* `hardware/firmware/` — ESP32 Arduino sketch for reading sensors and outputting telemetry
* `hardware/bridge/` — Python/FastAPI serial bridge, Firebase sync, and alert dispatcher (plus `sim_test.py` for testing alerts without hardware)
* `Android/` — Android app for live monitoring, FCM guard alerts, and Tourist Mode

---

## Full Technical Build Guide

For the step-by-step wiring, flashing, Firebase configuration, and Android setup instructions, check out the full write-up on Hashnode:

**[Building Forest Guard: From Breadboard Wiring to Guard Alerts and Tourist Mode](https://sivabalaji.hashnode.dev/building-forest-guard-from-breadboard-wiring-to-guard-alerts-and-tourist-mode)**