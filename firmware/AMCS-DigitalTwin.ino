/**
 * SmartGarden BRIN — AMCS & Digital Twin Edge Firmware (ESP32 DevKitC V4)
 *
 * Verified Pin Map:
 * - DHT11 (Air Temp & Humidity): GPIO 5
 * - 4-Pin LDR (Ambient Light):   GPIO 34 (LDR_INVERT = true)
 * - DS18B20 (Water Temp):        GPIO 4  (4.0 kOhm pull-up to 3.3V)
 * - ADS1115 (I2C 0x48):          SDA = GPIO 21, SCL = GPIO 22
 *   - A0: DFRobot Gravity Analog pH V2.0 + H-101 BNC
 *   - A1: Gravity TDS Meter V1.0
 *   - A2: Optional Turbidity (nullable)
 * - 4-Ch Active-LOW Relay:       IN1=25 (pH+), IN2=26 (pH-), IN3=27 (Nutrient), IN4=14 (Aux)
 * - 1.8" ST7735S TFT (VSPI):     CS=15, RST=16, DC/A0=17, MOSI=23, SCK=18
 * - 4x4 PCF8574 Keypad:          I2C 0x21
 */

#include <Arduino.h>
#include <Wire.h>
#include <DHT.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <Adafruit_ADS1X15.h>
#include <ArduinoJson.h>

#define DHTPIN 5
#define DHTTYPE DHT11
#define LDR_PIN 34
#define ONE_WIRE_BUS 4

#define RELAY_PUMP_1 25
#define RELAY_PUMP_2 26
#define RELAY_PUMP_3 27
#define RELAY_PUMP_4 14

DHT dht(DHTPIN, DHTTYPE);
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature waterTempSensor(&oneWire);
Adafruit_ADS1115 ads;

unsigned long lastTelemetryMs = 0;
unsigned long telemetryIntervalMs = 1000;
unsigned long pumpStopAt[4] = {0, 0, 0, 0};
const int relayPins[4] = {RELAY_PUMP_1, RELAY_PUMP_2, RELAY_PUMP_3, RELAY_PUMP_4};

void setup() {
  // Boot-safe Active-LOW relay initialization (HIGH = OFF before OUTPUT)
  for (int i = 0; i < 4; i++) {
    digitalWrite(relayPins[i], HIGH);
    pinMode(relayPins[i], OUTPUT);
  }

  Serial.begin(115200);
  Wire.begin(21, 22);
  dht.begin();
  waterTempSensor.begin();
  ads.begin(0x48);
}

float readAdsAvgMv(uint8_t channel, int samples = 8) {
  long sum = 0;
  for (int i = 0; i < samples; i++) {
    sum += ads.readADC_SingleEnded(channel);
    delay(2);
  }
  return ads.computeVolts(sum / samples) * 1000.0f;
}

void handleSerialCommands() {
  if (!Serial.available()) return;
  String line = Serial.readStringUntil('\n');
  line.trim();
  if (!line.startsWith("{")) return;

  JsonDocument doc;
  if (deserializeJson(doc, line) != DeserializationError::Ok) return;

  const char* action = doc["action"] | "";
  if (strcmp(action, "manual_pump") == 0) {
    const char* target = doc["target"] | "";
    unsigned long duration = doc["duration"] | 0;
    if (duration > 7200000UL) duration = 7200000UL;

    int idx = -1;
    if (strcmp(target, "pump_1") == 0) idx = 0;
    else if (strcmp(target, "pump_2") == 0) idx = 1;
    else if (strcmp(target, "pump_3") == 0) idx = 2;
    else if (strcmp(target, "pump_4") == 0) idx = 3;

    if (idx >= 0) {
      if (duration == 0) {
        digitalWrite(relayPins[idx], HIGH);
        pumpStopAt[idx] = 0;
      } else {
        digitalWrite(relayPins[idx], LOW);
        pumpStopAt[idx] = millis() + duration;
      }
    }
  }
}

void loop() {
  unsigned long now = millis();
  handleSerialCommands();

  // Auto-stop expired pump timers
  for (int i = 0; i < 4; i++) {
    if (pumpStopAt[i] > 0 && now >= pumpStopAt[i]) {
      digitalWrite(relayPins[i], HIGH);
      pumpStopAt[i] = 0;
    }
  }

  if (now - lastTelemetryMs >= telemetryIntervalMs) {
    lastTelemetryMs = now;

    float airTemp = dht.readTemperature();
    float airHum = dht.readHumidity();
    int rawLight = analogRead(LDR_PIN);
    int lightPct = constrain(map(rawLight, 4000, 1000, 0, 100), 0, 100);

    waterTempSensor.requestTemperatures();
    float waterTemp = waterTempSensor.getTempCByIndex(0);
    if (waterTemp == DEVICE_DISCONNECTED_C) waterTemp = 25.0f;

    float rawPhMv = readAdsAvgMv(0, 8);
    float rawTdsV = readAdsAvgMv(1, 8) / 1000.0f;
    float slope = (4.01f - 6.86f) / (2117.0f - 1621.0f);
    float waterPh = constrain(6.86f + (rawPhMv - 1621.0f) * slope * ((waterTemp + 273.15f) / 298.15f), 0.0f, 14.0f);
    float waterTds = max(0.0f, (133.42f * pow(rawTdsV, 3) - 255.86f * pow(rawTdsV, 2) + 857.39f * rawTdsV) * 0.5f * 1.1013f);

    JsonDocument out;
    out["device_id"] = "ESP32-AMCS-01";
    out["preset"] = "Default";
    out["air_temp"] = isnan(airTemp) ? 25.0 : round(airTemp * 10.0) / 10.0;
    out["air_hum"] = isnan(airHum) ? 50.0 : round(airHum * 10.0) / 10.0;
    out["light_pct"] = lightPct;
    out["water_ph"] = round(waterPh * 100.0) / 100.0;
    out["water_tds"] = round(waterTds * 10.0) / 10.0;
    out["turbidity"] = nullptr;
    out["water_temp"] = round(waterTemp * 10.0) / 10.0;
    out["raw_ph_mv"] = round(rawPhMv * 10.0) / 10.0;
    out["raw_tds_v"] = round(rawTdsV * 100.0) / 100.0;
    out["raw_turb_v"] = nullptr;
    out["rssi"] = 0;
    out["pump_1"] = digitalRead(RELAY_PUMP_1) == LOW ? 1 : 0;
    out["pump_2"] = digitalRead(RELAY_PUMP_2) == LOW ? 1 : 0;
    out["pump_3"] = digitalRead(RELAY_PUMP_3) == LOW ? 1 : 0;
    out["pump_4"] = digitalRead(RELAY_PUMP_4) == LOW ? 1 : 0;
    out["mode"] = "usb_bench";

    serializeJson(out, Serial);
    Serial.println();
  }
}
