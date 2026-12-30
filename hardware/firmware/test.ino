#include <DHT.h>

#define DHTPIN 15
#define DHTTYPE DHT11

#define SMOKE_PIN 27         // Digital DO (3.3V) or ADC1 pin like 34 for AO
#define USE_ANALOG_SMOKE 0   // 0 = digital DO, 1 = analog AO
#define SMOKE_ADC_THRESH 1800

#define MOTION_PIN 26        // Optional PIR/motion sensor OUT (active HIGH)
#define ENABLE_MOTION 0      // Set to 1 only when PIR is wired with common GND

#define TEMP_ALERT_C 42.0
#define INTERVAL_MS 2000

DHT dht(DHTPIN, DHTTYPE);
unsigned long lastSample = 0;
unsigned long eventCount = 0;
int prevMotion = LOW;

void emitReading(
    float temp,
    float hum,
    bool sensorError,
    int smokeRaw,
    bool smokeAlert,
    int motion,
    bool motionEvent,
    const char* trigger) {
  const char* status = sensorError
      ? "SENSOR_ERR"
      : ((!isnan(temp) && temp > TEMP_ALERT_C) || smokeAlert ? "ALERT" : "OK");

  Serial.printf(
    "{\"id\":\"S-07\",\"temp\":%.1f,\"hum\":%.1f,\"sensorError\":%s,\"smoke\":%d,\"smokeAlert\":%s,\"motion\":%d,\"motionEvent\":%s,\"eventId\":%lu,\"trigger\":\"%s\",\"status\":\"%s\"}\n",
    temp,
    hum,
    sensorError ? "true" : "false",
    smokeRaw,
    smokeAlert ? "true" : "false",
    motion,
    motionEvent ? "true" : "false",
    eventCount,
    trigger,
    status
  );
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("{\"boot\":\"BOOT_OK\",\"port\":\"COM5\"}");

  dht.begin();

  if (!USE_ANALOG_SMOKE) {
    pinMode(SMOKE_PIN, INPUT);
  }
  if (ENABLE_MOTION) {
    pinMode(MOTION_PIN, INPUT);
  }
}

void loop() {
  int motion = ENABLE_MOTION ? digitalRead(MOTION_PIN) : LOW;
  bool risingMotion = (ENABLE_MOTION && motion == HIGH && prevMotion == LOW);
  prevMotion = motion;

  unsigned long now = millis();
  bool periodicDue = (now - lastSample >= INTERVAL_MS);

  if (!risingMotion && !periodicDue) {
    return;
  }

  float rawTemp = dht.readTemperature();
  float rawHum = dht.readHumidity();
  bool sensorError = (isnan(rawTemp) || isnan(rawHum));

  float temp = isnan(rawTemp) ? -1.0f : rawTemp;
  float hum = isnan(rawHum) ? -1.0f : rawHum;

  int smokeRaw = USE_ANALOG_SMOKE ? analogRead(SMOKE_PIN) : digitalRead(SMOKE_PIN);
  bool smokeAlert = USE_ANALOG_SMOKE ? (smokeRaw > SMOKE_ADC_THRESH) : (smokeRaw == LOW);

  bool motionEvent = false;
  const char* trigger = "poll";

  if (risingMotion) {
    eventCount++;
    motionEvent = true;
    trigger = "motion";
  }

  if (periodicDue) {
    lastSample = now;
  }

  emitReading(temp, hum, sensorError, smokeRaw, smokeAlert, motion, motionEvent, trigger);
}