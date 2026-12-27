/**
 * SmartGarden BRIN - Hardened AMCS & Digital Twin Edge Firmware (ESP32 DevKitC V4)
 *
 * Features:
 * - Zero blocking delay() in loop(), async DS18B20 conversion (setWaitForConversion(false))
 * - 10s Hardware Task Watchdog (esp_task_wdt) + fail-safe Active-LOW relay boot
 * - I2C bus lockup recovery (9-clock SCL pulse + STOP) for ADS1115, PCF8574, DS3231
 * - 5-sample median + EMA (alpha = 0.25) signal conditioning on pH and TDS
 * - Dual-transport: 115200 bps USB Serial + non-blocking Wi-Fi / PubSubClient MQTT with LWT
 * - NVS-persisted screen rotation (*) and 2-point wet calibration (CALIBRATE command)
 */

#include <Wire.h>
#include <SPI.h>
#include <SD.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <RTClib.h>
#if __has_include("secrets_tls.h")
  #include <WiFiClientSecure.h>
  #include "secrets_tls.h"
#endif
#include <esp_task_wdt.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7735.h>
#include <Adafruit_ADS1X15.h>
#include <DHT.h>
#include <I2CKeyPad.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <Preferences.h>

// --- Wireless Wi-Fi & MQTT Config (set credentials locally; never commit secrets) ---
#define WIFI_ENABLED false
#define MQTT_ENABLED false

const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
#if defined(MQTT_TLS_ENABLED) && MQTT_TLS_ENABLED
const char* MQTT_BROKER   = MQTT_DEFAULT_BROKER;
const uint16_t MQTT_PORT  = MQTT_DEFAULT_PORT;
#else
const char* MQTT_BROKER   = "192.168.1.100";
const uint16_t MQTT_PORT  = 1883;
#endif
const char* DEVICE_ID     = "ESP32-AMCS-01";
const char* TOPIC_TELEM   = "brin/water/ESP32-AMCS-01/up/telemetry";
const char* TOPIC_CMD     = "brin/water/ESP32-AMCS-01/down/cmd";
const char* TOPIC_STATUS  = "brin/water/ESP32-AMCS-01/status";

// --- Hardware Pin Map ---
#define SDA_PIN      21
#define SCL_PIN      22
#define TFT_CS       15
#define TFT_RST      16
#define TFT_DC       17   // Connected to A0 on 1.8" ST7735S TFT module
#define SD_CS        13   // Shared VSPI (SCK=18, MISO=19, MOSI=23)
#define SD_MISO      19
#define DHTPIN        5
#define DHTTYPE       DHT11
#define ONEWIRE_PIN   4   // 4.0 kOhm external pull-up to 3.3V
#define LDR_PIN      34
#define ADS_ADDR     0x48
#define WDT_TIMEOUT_SEC 10

const uint8_t RELAY_PINS[4] = {25, 26, 27, 14}; // Active-LOW (jumpers S1-S4 set to L)
const unsigned long MAX_PUMP_MS = 30000UL;      // 30 s hardware safety ceiling
bool pumpState[4] = {false, false, false, false};
unsigned long pumpOffAt[4] = {0, 0, 0, 0};

// --- Calibration Constants (NVS-persisted, updated via CALIBRATE command) ---
#define LDR_INVERT true
float phNeutralV = 1.50f;
float phSlopeV   = -0.18f;
float tdsFactor  = 1.00f;

Adafruit_ST7735 tft = Adafruit_ST7735(TFT_CS, TFT_DC, TFT_RST);
Adafruit_ADS1115 ads;
RTC_DS3231 rtc;
DHT dht(DHTPIN, DHTTYPE);
OneWire oneWire(ONEWIRE_PIN);
DallasTemperature waterSensor(&oneWire);
I2CKeyPad *keyPad = nullptr;
Preferences prefs;
String netSsid     = WIFI_SSID;
String netPass     = WIFI_PASSWORD;
String netBroker   = MQTT_BROKER;
String netDeviceId = DEVICE_ID;
String topicTelem  = TOPIC_TELEM;
String topicCmd    = TOPIC_CMD;
String topicStatus = TOPIC_STATUS;
bool wifiProvisioned = WIFI_ENABLED;

#if defined(MQTT_TLS_ENABLED) && MQTT_TLS_ENABLED
WiFiClientSecure espClient;
#else
WiFiClient espClient;
#endif
PubSubClient mqtt(espClient);
bool ntpConfigured = false;
int lastMqttState = -999;

char keys[19] = "D#0*C987B654A321NF";

unsigned long lastTick = 0;
unsigned long lastNetRetry = 0;
unsigned long lastSdLog = 0;
const unsigned long SENSOR_INTERVAL = 1500;
const unsigned long NET_RETRY_INTERVAL = 5000;
const unsigned long SD_LOG_INTERVAL = 60000UL;

char activePage = 'A';
char lastKey = 'N', lastRawDetected = '-';
uint8_t detectedKeypadAddr = 0x00;
bool adsReady = false, keypadReady = false, rtcReady = false;
bool sdReady = false, dhtReady = false, h2oReady = false;
bool lastWifiConnected = false;
uint8_t i2cFailCount = 0;

uint8_t rotationMode = 1;
const char* ROT_NAMES[4] = {"Vertical", "Horizontal", "Vert flip", "Horiz flip"};
int W = 160, H = 128, navTop = 109;

float tempC = NAN, hum = NAN, lightPct = 0, waterTemp = NAN;
int ldrRaw = 0;
float voltPH = 0, phVal = 0, voltTDS = 0, tdsVal = 0;
float emaPH = NAN, emaTDS = NAN;
String serialRxBuffer = "";

void buildPageLayout();
void updatePageValues();
void drawBottomNav();
void readSensors();

void updateMqttTopics() {
  netDeviceId.trim();
  netDeviceId.replace(" ", "-");
  if (netDeviceId.length() == 0) netDeviceId = DEVICE_ID;
  topicTelem  = "brin/water/" + netDeviceId + "/up/telemetry";
  topicCmd    = "brin/water/" + netDeviceId + "/down/cmd";
  topicStatus = "brin/water/" + netDeviceId + "/status";
}

// ---------- I2C Bus Lockup Recovery ----------
void recoverI2CBus() {
  pinMode(SDA_PIN, INPUT_PULLUP);
  pinMode(SCL_PIN, OUTPUT_OPEN_DRAIN);
  for (int i = 0; i < 9; i++) {
    digitalWrite(SCL_PIN, HIGH);
    delayMicroseconds(5);
    digitalWrite(SCL_PIN, LOW);
    delayMicroseconds(5);
  }
  pinMode(SDA_PIN, OUTPUT_OPEN_DRAIN);
  digitalWrite(SDA_PIN, LOW);
  delayMicroseconds(5);
  digitalWrite(SCL_PIN, HIGH);
  delayMicroseconds(5);
  digitalWrite(SDA_PIN, HIGH);
  delayMicroseconds(5);
  Wire.begin(SDA_PIN, SCL_PIN);
}

// ---------- Relay Engine ----------
void setPump(uint8_t idx, bool state, unsigned long durationMs = MAX_PUMP_MS) {
  if (idx >= 4) return;
  unsigned long clamped = constrain(durationMs, 0UL, MAX_PUMP_MS);
  if (state && clamped == 0) state = false;

  pumpState[idx] = state;
  // Active-LOW: LOW = ON, HIGH = OFF
  digitalWrite(RELAY_PINS[idx], state ? LOW : HIGH);
  if (state) {
    pumpOffAt[idx] = millis() + clamped;
  } else {
    pumpOffAt[idx] = 0;
  }
}

void stopAllPumps() {
  for (uint8_t i = 0; i < 4; i++) {
    setPump(i, false, 0);
  }
}

void checkPumpTimers() {
  unsigned long now = millis();
  bool changed = false;
  for (uint8_t i = 0; i < 4; i++) {
    if (pumpState[i] && pumpOffAt[i] > 0 && (long)(now - pumpOffAt[i]) >= 0) {
      setPump(i, false, 0);
      changed = true;
    }
  }
  if (changed && activePage == 'C') {
    updatePageValues();
  }
}

// ---------- JSON Helpers ----------
long extractJsonInt(const String &src, const char *key, long defaultVal) {
  int kPos = src.indexOf(key);
  if (kPos < 0) return defaultVal;
  int colon = src.indexOf(':', kPos);
  if (colon < 0) return defaultVal;
  int start = colon + 1;
  while (start < (int)src.length() && (src[start] == ' ' || src[start] == '"')) start++;
  int end = start;
  while (end < (int)src.length() && (isDigit(src[end]) || src[end] == '-')) end++;
  if (end == start) return defaultVal;
  return src.substring(start, end).toInt();
}

float extractJsonFloat(const String &src, const char *key, float defaultVal) {
  int kPos = src.indexOf(key);
  if (kPos < 0) return defaultVal;
  int colon = src.indexOf(':', kPos);
  if (colon < 0) return defaultVal;
  int start = colon + 1;
  while (start < (int)src.length() && (src[start] == ' ' || src[start] == '"')) start++;
  int end = start;
  while (end < (int)src.length() && (isDigit(src[end]) || src[end] == '-' || src[end] == '.')) end++;
  if (end == start) return defaultVal;
  return src.substring(start, end).toFloat();
}

void handleCommand(String line) {
  line.trim();
  if (line.length() == 0) return;

  if (line.indexOf("STOP_ALL") >= 0 || line.indexOf("\"stop\"") >= 0) {
    stopAllPumps();
    if (activePage == 'C') updatePageValues();
    Serial.println("{\"ack\":\"STOP_ALL\",\"relays\":[0,0,0,0]}");
    return;
  }

  if (line.indexOf("SCAN_WIFI") >= 0) {
    WiFi.mode(WIFI_STA);
    int n = WiFi.scanNetworks();
    esp_task_wdt_reset();
    String out = "{\"ack\":\"SCAN_WIFI\",\"networks\":[";
    bool first = true;
    for (int i = 0; i < n; i++) {
      esp_task_wdt_reset();
      String s = WiFi.SSID(i);
      if (s.length() == 0) continue;
      bool dup = false;
      for (int j = 0; j < i; j++) {
        if (WiFi.SSID(j) == s) { dup = true; break; }
      }
      if (dup) continue;
      s.replace("\\", "\\\\");
      s.replace("\"", "\\\"");
      if (!first) out += ",";
      out += "{\"ssid\":\"" + s + "\",\"rssi\":" + String(WiFi.RSSI(i)) + "}";
      first = false;
    }
    out += "]}";
    WiFi.scanDelete();
    Serial.println(out);
    return;
  }

  if (line.indexOf("PING_MQTT") >= 0) {
    bool wOk = (WiFi.status() == WL_CONNECTED);
    bool nOk = (time(nullptr) > 1700000000);
    bool mOk = mqtt.connected();
    String ipStr = wOk ? WiFi.localIP().toString() : "";
    Serial.printf("{\"ack\":\"PING_MQTT\",\"wifi\":%d,\"ip\":\"%s\",\"ntp\":%d,\"mqtt\":%d,\"mqtt_rc\":%d,\"broker\":\"%s\",\"port\":%u}\n",
                  wOk ? 1 : 0, ipStr.c_str(), nOk ? 1 : 0, mOk ? 1 : 0, mqtt.state(), netBroker.c_str(), (unsigned)MQTT_PORT);
    return;
  }

  if (line.indexOf("DUMP_SD") >= 0) {
    if (!sdReady) {
      Serial.println("{\"ack\":\"DUMP_SD\",\"status\":\"no_sd\",\"count\":0}");
      return;
    }
    unsigned long count = 0;
    if (SD.exists("/queue.jsonl")) {
      File f = SD.open("/queue.jsonl", FILE_READ);
      if (f) {
        while (f.available()) {
          esp_task_wdt_reset();
          String rec = f.readStringUntil('\n');
          rec.trim();
          if (rec.length() > 0) {
            Serial.println(rec);
            count++;
          }
        }
        f.close();
      }
      SD.remove("/queue.jsonl");
    }
    Serial.printf("{\"ack\":\"DUMP_SD\",\"status\":\"ok\",\"count\":%lu}\n", count);
    return;
  }

  if (line.indexOf("SET_NET") >= 0) {
    auto extractStr = [&](const char *key, const String &fallback) -> String {
      int idx = line.indexOf(key);
      if (idx < 0) return fallback;
      int colon = line.indexOf(':', idx);
      if (colon < 0) return fallback;
      int q1 = line.indexOf('"', colon + 1);
      if (q1 < 0) return fallback;
      int q2 = line.indexOf('"', q1 + 1);
      if (q2 <= q1) return fallback;
      return line.substring(q1 + 1, q2);
    };
    netSsid     = extractStr("\"ssid\"", netSsid);
    netPass     = extractStr("\"pass\"", netPass);
    netBroker   = extractStr("\"broker\"", netBroker);
    netDeviceId = extractStr("\"device_id\"", netDeviceId);
    updateMqttTopics();
    prefs.begin("net", false);
    prefs.putString("ssid", netSsid);
    prefs.putString("pass", netPass);
    prefs.putString("broker", netBroker);
    prefs.putString("dev_id", netDeviceId);
    prefs.end();
    wifiProvisioned = (netSsid.length() > 0 && netSsid != "YOUR_WIFI_SSID");
    if (wifiProvisioned) {
      WiFi.mode(WIFI_STA);
      WiFi.disconnect();
      WiFi.begin(netSsid.c_str(), netPass.c_str());
      mqtt.setServer(netBroker.c_str(), MQTT_PORT);
      mqtt.setCallback(mqttCallback);
    }
    Serial.printf("{\"ack\":\"SET_NET\",\"ssid\":\"%s\",\"broker\":\"%s\",\"device_id\":\"%s\"}\n",
                  netSsid.c_str(), netBroker.c_str(), netDeviceId.c_str());
    if (activePage == 'D') fullRedraw();
    return;
  }

  if (line.indexOf("CALIBRATE") >= 0) {
    phNeutralV = extractJsonFloat(line, "\"ph_neutral_v\"", phNeutralV);
    phSlopeV   = extractJsonFloat(line, "\"ph_slope_v\"", phSlopeV);
    tdsFactor  = extractJsonFloat(line, "\"tds_factor\"", tdsFactor);
    prefs.begin("cal", false);
    prefs.putFloat("ph_n", phNeutralV);
    prefs.putFloat("ph_s", phSlopeV);
    prefs.putFloat("tds_f", tdsFactor);
    prefs.end();
    Serial.printf("{\"ack\":\"CALIBRATE\",\"ph_neutral_v\":%.3f,\"ph_slope_v\":%.3f,\"tds_factor\":%.3f}\n",
                  phNeutralV, phSlopeV, tdsFactor);
    return;
  }

  long ch = extractJsonInt(line, "\"channel\"", -1);
  if (ch < 1) ch = extractJsonInt(line, "\"pump\"", -1);
  if (ch < 1) {
    for (int i = 1; i <= 4; i++) {
      String key = "\"pump_" + String(i) + "\"";
      if (line.indexOf(key) >= 0) { ch = i; break; }
    }
  }
  long dur = extractJsonInt(line, "\"duration_ms\"", 3000);
  long st = extractJsonInt(line, "\"state\"", -1);

  if (ch >= 1 && ch <= 4) {
    uint8_t idx = (uint8_t)(ch - 1);
    bool turnOn = (st == 0 || dur <= 0 || line.indexOf("PUMP_OFF") >= 0) ? false : true;
    unsigned long clampedDur = (unsigned long)constrain(dur, 0L, (long)MAX_PUMP_MS);
    setPump(idx, turnOn, turnOn ? clampedDur : 0);
    if (activePage == 'C') updatePageValues();
    Serial.printf("{\"ack\":\"PUMP\",\"channel\":%ld,\"state\":%d}\n", ch, turnOn ? 1 : 0);
  }
}

void pollSerialCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (serialRxBuffer.length() > 0) {
        handleCommand(serialRxBuffer);
        serialRxBuffer = "";
      }
    } else if (serialRxBuffer.length() < 256) {
      serialRxBuffer += c;
    }
  }
}

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  String msg;
  msg.reserve(length + 1);
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  handleCommand(msg);
}

void maintainNetwork() {
  if (!WIFI_ENABLED && !wifiProvisioned) return;
  bool nowConnected = (WiFi.status() == WL_CONNECTED);
  if (nowConnected != lastWifiConnected) {
    lastWifiConnected = nowConnected;
    if (nowConnected && !ntpConfigured) {
      configTime(7 * 3600, 0, "pool.ntp.org", "time.nist.gov");
      ntpConfigured = true;
    }
    if (activePage == 'D') {
      buildPageLayout();
      updatePageValues();
    }
  }
  unsigned long now = millis();
  if (!nowConnected) {
    if (now - lastNetRetry >= NET_RETRY_INTERVAL) {
      lastNetRetry = now;
      WiFi.begin(netSsid.c_str(), netPass.c_str());
    }
    return;
  }
  if (!MQTT_ENABLED && !wifiProvisioned) return;
  if (!mqtt.connected()) {
    if (now - lastNetRetry >= NET_RETRY_INTERVAL) {
      lastNetRetry = now;
      String lwt = String("{\"device_id\":\"") + netDeviceId + "\",\"online\":false}";
#if defined(MQTT_TLS_ENABLED) && MQTT_TLS_ENABLED
      bool ok = mqtt.connect(netDeviceId.c_str(), MQTT_USER, MQTT_PASS, topicStatus.c_str(), 1, true, lwt.c_str());
#else
      bool ok = mqtt.connect(netDeviceId.c_str(), nullptr, nullptr, topicStatus.c_str(), 1, true, lwt.c_str());
#endif
      if (ok) {
        String onlineMsg = String("{\"device_id\":\"") + netDeviceId + "\",\"online\":true}";
        mqtt.publish(topicStatus.c_str(), onlineMsg.c_str(), true);
        mqtt.subscribe(topicCmd.c_str());
      }
      int st = mqtt.state();
      if (st != lastMqttState) {
        lastMqttState = st;
        Serial.printf("[MQTT] state=%d\n", st);
      }
    }
  } else {
    mqtt.loop();
  }
}

String buildTelemetryJson() {
  String s = "{\"device_id\":\"";
  s += netDeviceId;
  s += "\",\"ts\":\"";
  if (rtcReady) {
    DateTime now = rtc.now();
    char buf[22];
    snprintf(buf, sizeof(buf), "%04d-%02d-%02dT%02d:%02d:%02d",
             now.year(), now.month(), now.day(), now.hour(), now.minute(), now.second());
    s += buf;
  } else {
    s += "1970-01-01T00:00:00";
  }
  s += "\",\"temp\":";
  s += isnan(tempC) ? "null" : String(tempC, 1);
  s += ",\"hum\":";
  s += isnan(hum) ? "null" : String(hum, 1);
  s += ",\"light\":";
  s += String(lightPct, 1);
  s += ",\"water_temp\":";
  s += isnan(waterTemp) ? "null" : String(waterTemp, 2);
  s += ",\"ph\":";
  s += String(phVal, 2);
  s += ",\"tds\":";
  s += String(tdsVal, 1);
  s += ",\"raw_ph_v\":";
  s += String(voltPH, 3);
  s += ",\"raw_tds_v\":";
  s += String(voltTDS, 3);
  s += ",\"relays\":[";
  s += String(pumpState[0] ? 1 : 0) + "," + String(pumpState[1] ? 1 : 0) + "," +
       String(pumpState[2] ? 1 : 0) + "," + String(pumpState[3] ? 1 : 0) + "]";
  s += ",\"modules\":{\"ads\":";
  s += adsReady ? "1" : "0";
  s += ",\"rtc\":";
  s += rtcReady ? "1" : "0";
  s += ",\"sd\":";
  s += sdReady ? "1" : "0";
  s += ",\"dht\":";
  s += dhtReady ? "1" : "0";
  s += ",\"h2o\":";
  s += h2oReady ? "1" : "0";
  s += "}}";
  return s;
}

void emitTelemetry() {
  String json = buildTelemetryJson();
  Serial.println(json);
  if ((MQTT_ENABLED || wifiProvisioned) && mqtt.connected()) {
    mqtt.publish(topicTelem.c_str(), json.c_str());
  }
  if (sdReady && (millis() - lastSdLog >= SD_LOG_INTERVAL)) {
    lastSdLog = millis();
    File f = SD.open("/queue.jsonl", FILE_APPEND);
    if (f) {
      f.println(json);
      f.flush();
      f.close();
    }
  }
}

// ---------- Display & Keypad Plumbing ----------
uint8_t scanKeypadAddress() {
  for (uint8_t a = 0x20; a <= 0x27; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) return a; }
  for (uint8_t a = 0x38; a <= 0x3F; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) return a; }
  return 0x00;
}

void applyRotation() {
  tft.setRotation(rotationMode);
  W = tft.width();
  H = tft.height();
  navTop = H - 19;
  tft.fillScreen(ST77XX_BLACK);
}

void fullRedraw() {
  buildPageLayout();
  updatePageValues();
  drawBottomNav();
}

void setup() {
  Serial.begin(115200);

  // Boot-safe Active-LOW relays: HIGH (OFF) before and after OUTPUT
  for (int i = 0; i < 4; i++) {
    digitalWrite(RELAY_PINS[i], HIGH);
    pinMode(RELAY_PINS[i], OUTPUT);
    digitalWrite(RELAY_PINS[i], HIGH);
  }

  recoverI2CBus();
  dht.begin();
  waterSensor.begin();
  waterSensor.setWaitForConversion(false);
  waterSensor.requestTemperatures();

  prefs.begin("ui", false);
  rotationMode = prefs.getUChar("rot", 1) & 3;
  prefs.end();

  prefs.begin("cal", true);
  phNeutralV = prefs.getFloat("ph_n", 1.50f);
  phSlopeV   = prefs.getFloat("ph_s", -0.18f);
  tdsFactor  = prefs.getFloat("tds_f", 1.00f);
  prefs.end();

  tft.initR(INITR_BLACKTAB);
  applyRotation();

  pinMode(TFT_CS, OUTPUT);
  digitalWrite(TFT_CS, HIGH); // Release VSPI bus before probing SD_CS
  sdReady = SD.begin(SD_CS);

  if (ads.begin(ADS_ADDR)) {
    ads.setGain(GAIN_ONE);
    adsReady = true;
  }

  rtcReady = rtc.begin();

  detectedKeypadAddr = scanKeypadAddress();
  if (detectedKeypadAddr != 0x00) {
    keyPad = new I2CKeyPad(detectedKeypadAddr);
    if (keyPad->begin()) {
      keyPad->loadKeyMap(keys);
      keypadReady = true;
    }
  }

  prefs.begin("net", true);
  netSsid     = prefs.getString("ssid", WIFI_SSID);
  netPass     = prefs.getString("pass", WIFI_PASSWORD);
  netBroker   = prefs.getString("broker", MQTT_BROKER);
  netDeviceId = prefs.getString("dev_id", DEVICE_ID);
  prefs.end();
  updateMqttTopics();
  wifiProvisioned = WIFI_ENABLED || (netSsid.length() > 0 && netSsid != "YOUR_WIFI_SSID");

  if (wifiProvisioned) {
#if defined(MQTT_TLS_ENABLED) && MQTT_TLS_ENABLED
    espClient.setCACert(CA_CERT);
    espClient.setCertificate(CLIENT_CERT);
    espClient.setPrivateKey(CLIENT_KEY);
#endif
    WiFi.mode(WIFI_STA);
    WiFi.begin(netSsid.c_str(), netPass.c_str());
    mqtt.setServer(netBroker.c_str(), MQTT_PORT);
    mqtt.setCallback(mqttCallback);
  }

#if ESP_IDF_VERSION_MAJOR >= 5
  esp_task_wdt_config_t wdt_config = {
    .timeout_ms = WDT_TIMEOUT_SEC * 1000,
    .idle_core_mask = 0,
    .trigger_panic = true
  };
  esp_task_wdt_reconfigure(&wdt_config);
#else
  esp_task_wdt_init(WDT_TIMEOUT_SEC, true);
#endif
  esp_task_wdt_add(NULL);

  readSensors();
  fullRedraw();
}

void loop() {
  esp_task_wdt_reset();
  pollSerialCommands();
  checkPumpTimers();
  maintainNetwork();

  if (keypadReady) {
    char ch = keyPad->getChar();
    if (ch != lastKey) {
      lastKey = ch;
      if (ch != 'N' && ch != 'F') {
        lastRawDetected = ch;
        if (ch == '*') {
          rotationMode = (rotationMode + 1) & 3;
          prefs.begin("ui", false);
          prefs.putUChar("rot", rotationMode);
          prefs.end();
          applyRotation();
          fullRedraw();
        } else if ((ch == 'A' || ch == 'B' || ch == 'C' || ch == 'D') && ch != activePage) {
          activePage = ch;
          fullRedraw();
        } else if (activePage == 'C') {
          if (ch == '1') { setPump(0, !pumpState[0]); updatePageValues(); }
          else if (ch == '2') { setPump(1, !pumpState[1]); updatePageValues(); }
          else if (ch == '3') { setPump(2, !pumpState[2]); updatePageValues(); }
          else if (ch == '0') { stopAllPumps(); updatePageValues(); }
        } else if (activePage == 'D') {
          updatePageValues();
        }
      }
    }
  }

  unsigned long now = millis();
  if (now - lastTick >= SENSOR_INTERVAL) {
    lastTick = now;
    readSensors();
    updatePageValues();
    emitTelemetry();
  }
}

// ---------- Signal Conditioning (5-sample Median + EMA alpha = 0.25) ----------
float readAdsMedianVolts(uint8_t ch) {
  float buf[5];
  for (int i = 0; i < 5; i++) {
    buf[i] = ads.computeVolts(ads.readADC_SingleEnded(ch));
  }
  for (int i = 0; i < 4; i++) {
    for (int j = i + 1; j < 5; j++) {
      if (buf[j] < buf[i]) { float t = buf[i]; buf[i] = buf[j]; buf[j] = t; }
    }
  }
  return buf[2];
}

void readSensors() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t) && !isnan(h)) {
    tempC = t;
    hum = h;
    dhtReady = true;
  } else {
    dhtReady = false;
  }

  // Async 1-Wire: SENSOR_INTERVAL (1500 ms) >= 800 ms conversion time
  float wt = waterSensor.getTempCByIndex(0);
  waterSensor.requestTemperatures();
  waterTemp = (wt > -100.0f) ? wt : NAN;
  h2oReady = !isnan(waterTemp);
  float tComp = isnan(waterTemp) ? 25.0f : waterTemp;

  ldrRaw = analogRead(LDR_PIN);
  float pct = (ldrRaw / 4095.0f) * 100.0f;
  if (LDR_INVERT) pct = 100.0f - pct;
  lightPct = constrain(pct, 0.0f, 100.0f);

  if (adsReady) {
    Wire.beginTransmission(ADS_ADDR);
    if (Wire.endTransmission() != 0) {
      i2cFailCount++;
      if (i2cFailCount >= 3) {
        recoverI2CBus();
        i2cFailCount = 0;
      }
      return;
    }
    i2cFailCount = 0;

    float medPH = readAdsMedianVolts(0);
    emaPH = isnan(emaPH) ? medPH : (0.25f * medPH + 0.75f * emaPH);
    voltPH = emaPH;
    if (voltPH < 0.05f) {
      phVal = 0.0f;
    } else {
      float slope = phSlopeV * (tComp + 273.15f) / 298.15f;
      phVal = constrain(7.0f + (voltPH - phNeutralV) / slope, 0.0f, 14.0f);
    }

    float medTDS = readAdsMedianVolts(1);
    emaTDS = isnan(emaTDS) ? medTDS : (0.25f * medTDS + 0.75f * emaTDS);
    voltTDS = emaTDS;
    if (voltTDS < 0.02f) {
      tdsVal = 0.0f;
    } else {
      float v = voltTDS / (1.0f + 0.02f * (tComp - 25.0f));
      tdsVal = (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f * tdsFactor;
      if (tdsVal < 0) tdsVal = 0;
    }
  }
}

// ---------- UI ----------
int blockY(int i) { return 23 + i * ((navTop - 23) / 2); }

void buildPageLayout() {
  tft.fillRect(0, 0, W, 22, ST77XX_BLUE);
  tft.setTextColor(ST77XX_WHITE, ST77XX_BLUE);
  tft.setTextSize(1);
  tft.setCursor(8, 7);
  switch (activePage) {
    case 'A': tft.print("ENVIRONMENT");   break;
    case 'B': tft.print("WATER QUALITY"); break;
    case 'C': tft.print("ACTUATORS");     break;
    case 'D': tft.print("DIAGNOSTICS");   break;
  }
  tft.fillRect(0, 23, W, navTop - 23, ST77XX_BLACK);
  tft.setTextSize(1);

  if (activePage == 'A') {
    tft.setTextColor(ST77XX_CYAN, ST77XX_BLACK);   tft.setCursor(8, blockY(0) + 3); tft.print("Air Temp & Hum:");
    tft.setTextColor(ST77XX_YELLOW, ST77XX_BLACK); tft.setCursor(8, blockY(1) + 3); tft.print("Light Intensity:");
  } else if (activePage == 'B') {
    tft.setTextColor(ST77XX_GREEN, ST77XX_BLACK);  tft.setCursor(8, blockY(0) + 3); tft.print("Water pH:");
    tft.setTextColor(ST77XX_ORANGE, ST77XX_BLACK); tft.setCursor(8, blockY(1) + 3); tft.print("Water TDS:");
  } else if (activePage == 'C') {
    tft.setTextColor(ST77XX_WHITE, ST77XX_BLACK);
    tft.setCursor(8, 28); tft.print("[1] Pump 1 (pH+):");
    tft.setCursor(8, 44); tft.print("[2] Pump 2 (pH-):");
    tft.setCursor(8, 60); tft.print("[3] Pump 3 (Nutr):");
    tft.setTextColor(ST77XX_YELLOW, ST77XX_BLACK);
    tft.setCursor(8, 80); tft.print("[1-3] Toggle  [0] Stop");
    tft.setCursor(8, 92); tft.print("(12V/24V Isolated)");
  } else if (activePage == 'D') {
    tft.setTextColor(ST77XX_CYAN, ST77XX_BLACK);
    tft.setCursor(8, 28); tft.printf("Dev : %s", netDeviceId.c_str());
    tft.setCursor(8, 40);
    if (!wifiProvisioned) {
      tft.print("WiFi: -");
    } else if (WiFi.status() == WL_CONNECTED) {
      tft.printf("WiFi: %s (OK)", netSsid.c_str());
    } else {
      tft.printf("WiFi: %s (...)", netSsid.c_str());
    }
    tft.setCursor(8, 52); tft.printf("ADS:%s RTC:%s SD:%s", adsReady ? "OK" : "-", rtcReady ? "OK" : "-", sdReady ? "OK" : "-");
    tft.setCursor(8, 64); tft.printf("DHT:%s H2O:%s Key:%s", dhtReady ? "OK" : "-", h2oReady ? "OK" : "-", keypadReady ? "OK" : "-");
  }
}

void updatePageValues() {
  if (activePage == 'A') {
    int y0 = blockY(0), y1 = blockY(1);
    tft.setTextColor(ST77XX_WHITE, ST77XX_BLACK); tft.setTextSize(2);
    tft.setCursor(8, y0 + 13);
    if (isnan(tempC) || isnan(hum)) tft.print("--.-C --% ");
    else tft.printf("%4.1fC %2.0f%% ", tempC, hum);

    tft.setCursor(8, y1 + 13); tft.printf("%3.0f %%   ", lightPct);
    tft.setTextColor(ST77XX_YELLOW, ST77XX_BLACK); tft.setTextSize(1);
    tft.setCursor(8, y1 + 31); tft.printf("ADC Raw: %-4d    ", ldrRaw);

  } else if (activePage == 'B') {
    int y0 = blockY(0), y1 = blockY(1);
    tft.setTextColor(ST77XX_WHITE, ST77XX_BLACK); tft.setTextSize(2);
    tft.setCursor(8, y0 + 13); tft.printf("%-6.2f", phVal);
    tft.setTextColor(ST77XX_GREEN, ST77XX_BLACK); tft.setTextSize(1);
    tft.setCursor(8, y0 + 31); tft.printf("Raw: %5.2f V (A0) ", voltPH);

    tft.setTextColor(ST77XX_WHITE, ST77XX_BLACK); tft.setTextSize(2);
    tft.setCursor(8, y1 + 13); tft.printf("%-4.0f ppm", tdsVal);
    tft.setTextColor(ST77XX_ORANGE, ST77XX_BLACK); tft.setTextSize(1);
    tft.setCursor(8, y1 + 31); tft.printf("Raw: %5.2f V (A1) ", voltTDS);
    tft.setTextColor(ST77XX_CYAN, ST77XX_BLACK);
    tft.setCursor(8, navTop - 11);
    if (isnan(waterTemp)) tft.print("WaterT: -        ");
    else tft.printf("WaterT: %.1f C   ", waterTemp);

  } else if (activePage == 'C') {
    tft.setTextSize(1);
    for (int i = 0; i < 3; i++) {
      int y = 28 + i * 16;
      tft.setCursor(124, y);
      if (pumpState[i]) {
        tft.setTextColor(ST77XX_GREEN, ST77XX_BLACK);
        tft.print("ON ");
      } else {
        tft.setTextColor(ST77XX_RED, ST77XX_BLACK);
        tft.print("OFF");
      }
    }

  } else if (activePage == 'D') {
    tft.setTextColor(ST77XX_CYAN, ST77XX_BLACK); tft.setTextSize(1);
    tft.setCursor(8, 76); tft.printf("Up  : %lu s     ", millis() / 1000);
  }
}

void drawBottomNav() {
  tft.fillRect(0, navTop, W, 19, ST77XX_BLACK);
  tft.drawFastHLine(0, navTop, W, ST77XX_BLUE);
  tft.setTextSize(1);
  const char* labels[4] = {"A:Env", "B:H2O", "C:Pmp", "D:Sys"};
  const char codes[4] = {'A', 'B', 'C', 'D'};
  int tabW = W / 4;
  for (int i = 0; i < 4; i++) {
    int x = i * tabW + 1;
    if (activePage == codes[i]) {
      tft.fillRect(x - 1, navTop + 3, tabW - 2, 13, ST77XX_BLUE);
      tft.setTextColor(ST77XX_WHITE, ST77XX_BLUE);
    } else {
      tft.setTextColor(0xC618, ST77XX_BLACK);
    }
    tft.setCursor(x, navTop + 6);
    tft.print(labels[i]);
  }
}
