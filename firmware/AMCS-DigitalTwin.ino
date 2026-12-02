/**
 * SmartGarden BRIN - AMCS & Digital Twin Edge Firmware (ESP32 DevKitC V4)
 *
 * Unifies the bench-verified local HMI (1.8" ST7735S TFT + 4x4 I2C keypad)
 * with bidirectional newline-delimited JSON over USB Serial (115200 bps), so the
 * physical keypad and the Web 3D Digital Twin HUD stay synchronized.
 *
 * Telemetry (ESP32 -> host, every 1500 ms, RFC 8259 JSON, null when a sensor is missing):
 *   {"temp":25.0,"hum":37.0,"light":71.0,"water_temp":22.6,"ph":6.86,"tds":120.0,
 *    "raw_ph_v":1.50,"raw_tds_v":0.15,"relays":[0,0,0,0]}
 *
 * Commands (host -> ESP32):
 *   {"cmd":"PUMP","channel":1,"duration_ms":3000}   // duration_ms = 0 stops that channel
 *   {"cmd":"STOP_ALL"}
 *   {"pump_1":1,"duration_ms":3000}                 // legacy shorthand
 */

#include <Wire.h>
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7735.h>
#include <Adafruit_ADS1X15.h>
#include <DHT.h>
#include <I2CKeyPad.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <Preferences.h>

// --- Hardware Pin Map ---
#define TFT_CS       15
#define TFT_RST      16
#define TFT_DC       17   // Connected to A0 on 1.8" ST7735S TFT module
#define DHTPIN        5
#define DHTTYPE       DHT11
#define ONEWIRE_PIN   4   // 4.0 kOhm external pull-up to 3.3V
#define LDR_PIN      34
#define ADS_ADDR     0x48

const uint8_t RELAY_PINS[4] = {25, 26, 27, 14}; // Active-LOW (jumpers S1-S4 set to L)
const unsigned long MAX_PUMP_MS = 30000UL;      // 30 s hardware safety ceiling
bool pumpState[4] = {false, false, false, false};
unsigned long pumpOffAt[4] = {0, 0, 0, 0};

// --- Calibration Constants ---
#define LDR_INVERT true
const float PH_NEUTRAL_V = 1.50;
const float PH_SLOPE_V   = -0.18;

Adafruit_ST7735 tft = Adafruit_ST7735(TFT_CS, TFT_DC, TFT_RST);
Adafruit_ADS1115 ads;
DHT dht(DHTPIN, DHTTYPE);
OneWire oneWire(ONEWIRE_PIN);
DallasTemperature waterSensor(&oneWire);
I2CKeyPad *keyPad = nullptr;
Preferences prefs;

char keys[19] = "D#0*C987B654A321NF";

unsigned long lastTick = 0;
const unsigned long SENSOR_INTERVAL = 1500;

char activePage = 'A';
char lastKey = 'N', lastRawDetected = '-';
uint8_t detectedKeypadAddr = 0x00;
bool adsReady = false, keypadReady = false;

uint8_t rotationMode = 1;
const char* ROT_NAMES[4] = {"Vertical", "Horizontal", "Vert flip", "Horiz flip"};
int W = 160, H = 128, navTop = 109;

float tempC = NAN, hum = NAN, lightPct = 0, waterTemp = NAN;
int ldrRaw = 0;
float voltPH = 0, phVal = 0, voltTDS = 0, tdsVal = 0;
String serialRxBuffer = "";

void buildPageLayout();
void updatePageValues();
void drawBottomNav();
void readSensors();

// ---------- Relay engine ----------
void setPump(uint8_t idx, bool state, unsigned long durationMs = MAX_PUMP_MS) {
  if (idx >= 4) return;
  pumpState[idx] = state;
  // Active-LOW: LOW = ON, HIGH = OFF
  digitalWrite(RELAY_PINS[idx], state ? LOW : HIGH);
  if (state) {
    unsigned long clamped = (durationMs == 0 || durationMs > MAX_PUMP_MS) ? MAX_PUMP_MS : durationMs;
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

// ---------- JSON Serial (zero extra library dependencies) ----------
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

void handleSerialCommand(String line) {
  line.trim();
  if (line.length() == 0) return;

  if (line.indexOf("STOP_ALL") >= 0 || line.indexOf("\"stop\"") >= 0) {
    stopAllPumps();
    if (activePage == 'C') updatePageValues();
    Serial.println("{\"ack\":\"STOP_ALL\",\"relays\":[0,0,0,0]}");
    return;
  }

  long ch = extractJsonInt(line, "\"channel\"", -1);
  if (ch < 1) ch = extractJsonInt(line, "\"pump\"", -1);
  if (ch < 1) {
    // Legacy shorthand: {"pump_1":1,...}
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
    setPump(idx, turnOn, turnOn ? (unsigned long)dur : 0);
    if (activePage == 'C') updatePageValues();
    Serial.printf("{\"ack\":\"PUMP\",\"channel\":%ld,\"state\":%d}\n", ch, turnOn ? 1 : 0);
  }
}

void pollSerialCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (serialRxBuffer.length() > 0) {
        handleSerialCommand(serialRxBuffer);
        serialRxBuffer = "";
      }
    } else if (serialRxBuffer.length() < 256) {
      serialRxBuffer += c;
    }
  }
}

void emitTelemetryJson() {
  Serial.print("{\"temp\":");
  if (isnan(tempC)) Serial.print("null"); else Serial.print(tempC, 1);
  Serial.print(",\"hum\":");
  if (isnan(hum)) Serial.print("null"); else Serial.print(hum, 1);
  Serial.print(",\"light\":");
  Serial.print(lightPct, 1);
  Serial.print(",\"water_temp\":");
  if (isnan(waterTemp)) Serial.print("null"); else Serial.print(waterTemp, 2);
  Serial.print(",\"ph\":");
  Serial.print(phVal, 2);
  Serial.print(",\"tds\":");
  Serial.print(tdsVal, 1);
  Serial.print(",\"raw_ph_v\":");
  Serial.print(voltPH, 3);
  Serial.print(",\"raw_tds_v\":");
  Serial.print(voltTDS, 3);
  Serial.printf(",\"relays\":[%d,%d,%d,%d]}\n",
                pumpState[0] ? 1 : 0,
                pumpState[1] ? 1 : 0,
                pumpState[2] ? 1 : 0,
                pumpState[3] ? 1 : 0);
}

// ---------- Display & keypad plumbing ----------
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

  Wire.begin(21, 22);
  dht.begin();
  waterSensor.begin();
  waterSensor.setWaitForConversion(false);
  waterSensor.requestTemperatures();

  prefs.begin("ui", false);
  rotationMode = prefs.getUChar("rot", 1) & 3;

  tft.initR(INITR_BLACKTAB);
  applyRotation();

  if (ads.begin(ADS_ADDR)) {
    ads.setGain(GAIN_ONE);
    adsReady = true;
  }

  detectedKeypadAddr = scanKeypadAddress();
  if (detectedKeypadAddr != 0x00) {
    keyPad = new I2CKeyPad(detectedKeypadAddr);
    if (keyPad->begin()) {
      keyPad->loadKeyMap(keys);
      keypadReady = true;
    }
  }

  readSensors();
  fullRedraw();
}

void loop() {
  pollSerialCommands();
  checkPumpTimers();

  if (keypadReady) {
    char ch = keyPad->getChar();
    if (ch != lastKey) {
      lastKey = ch;
      if (ch != 'N' && ch != 'F') {
        lastRawDetected = ch;
        if (ch == '*') {
          rotationMode = (rotationMode + 1) & 3;
          prefs.putUChar("rot", rotationMode);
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
    emitTelemetryJson();
  }
}

// ---------- Sensors ----------
float readAdsAvg(uint8_t ch, uint8_t n = 8) {
  long sum = 0;
  for (uint8_t i = 0; i < n; i++) sum += ads.readADC_SingleEnded(ch);
  return ads.computeVolts((int16_t)(sum / n));
}

void readSensors() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t) && !isnan(h)) {
    tempC = t;
    hum = h;
  }

  float wt = waterSensor.getTempCByIndex(0);
  waterSensor.requestTemperatures();
  waterTemp = (wt > -100.0) ? wt : NAN;
  float tComp = isnan(waterTemp) ? 25.0 : waterTemp;

  ldrRaw = analogRead(LDR_PIN);
  float pct = (ldrRaw / 4095.0) * 100.0;
  if (LDR_INVERT) pct = 100.0 - pct;
  lightPct = constrain(pct, 0.0, 100.0);

  if (adsReady) {
    voltPH = readAdsAvg(0);
    if (voltPH < 0.05) {
      phVal = 0.0;
    } else {
      float slope = PH_SLOPE_V * (tComp + 273.15) / 298.15;
      phVal = constrain(7.0 + (voltPH - PH_NEUTRAL_V) / slope, 0.0, 14.0);
    }

    voltTDS = readAdsAvg(1);
    if (voltTDS < 0.02) {
      tdsVal = 0.0;
    } else {
      float v = voltTDS / (1.0 + 0.02 * (tComp - 25.0));
      tdsVal = (133.42 * v * v * v - 255.86 * v * v + 857.39 * v) * 0.5;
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
    tft.setCursor(8, 92); tft.print("(12V Rail Isolated)");
  } else if (activePage == 'D') {
    tft.setTextColor(ST77XX_CYAN, ST77XX_BLACK);
    tft.setCursor(8, 28); tft.printf("ADS1115: %s", adsReady ? "OK (0x48)" : "MISSING");
    tft.setCursor(8, 40);
    if (keypadReady) tft.printf("Keypad : OK (0x%02X)", detectedKeypadAddr);
    else tft.print("Keypad : DETACHED");
    tft.setCursor(8, 52); tft.printf("Screen : %dx%d %s", W, H, ROT_NAMES[rotationMode]);
    tft.setCursor(8, 64); tft.print("[*] = rotate screen");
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
    tft.setCursor(8, 76);  tft.printf("LastKey: %c   ", lastRawDetected);
    tft.setCursor(8, 88);  tft.printf("Uptime : %lu s    ", millis() / 1000);
    tft.setCursor(8, 100);
    if (isnan(waterTemp)) tft.print("WaterT : n/a     ");
    else tft.printf("WaterT : %.1f C  ", waterTemp);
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
