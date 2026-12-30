"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Box,
  Check,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  RefreshCw,
  Settings,
  Trash2,
  Usb,
  Wrench,
  X,
} from "lucide-react";
import SceneViewer from "@/components/SceneViewer";

const DEFAULT_ZOOM = 0.45;

const COPY = {
  en: {
    online: "ONLINE",
    offline: "OFFLINE",
    health: "Health",
    twin: "Twin",
    history: "History",
    setup: "Setup",
    actuators: "Actuators",
    serial: "Serial (USB)",
    serialOn: "Serial (USB On)",
    ws: "Server / DB",
    wsOn: "Server / DB (On)",
    scanWifi: "Scan Wi-Fi",
    scanningWifi: "Scanning...",
    hiddenNetwork: "+ Hidden Network (Enter SSID manually)",
    historyTitle: "Historical Telemetry & Logs",
    historySub: "Stored PostgreSQL / TimescaleDB records",
    exportCsv: "Export CSV",
    setupTitle: "Hardware & Server Setup",
    setupSub: "Configure ESP32 Wi-Fi / MQTT credentials over USB Serial or launch Docker.",
    sendEsp: "Send to ESP32 (USB)",
    sentEsp: "Sent to ESP32 NVS!",
    connectSerialFirst: "Connect Serial First",
    syncSd: "Sync",
    syncingSd: "Syncing...",
    syncedSd: "Synced",
    lastSynced: "Last synced",
    modules: "Modules",
    guideTitle: "How to Connect (USB Serial vs. Wi-Fi / Server)",
    guideOptA: "Option A — USB Serial (Direct Laptop / Field Sync)",
    guideOptADesc: "Plug USB cable -> click Serial -> enter Wi-Fi & Server IP -> click Send to ESP32 (USB) -> click Sync SD Logs anytime to pull offline microSD records into PostgreSQL.",
    guideOptB: "Option B — Wi-Fi / MQTT (24/7 Autonomous Mode)",
    guideOptBDesc: "Run the Docker server (smartgarden-twin) on any lab PC/server -> enter that PC's IP in Server IP / Host once via USB -> ESP32 streams automatically over Wi-Fi and buffers to microSD whenever Wi-Fi drops.",
    modeLocal: "Debug Mode (USB)",
    modeOnline: "Production (mTLS)",
    localConfirm: "Switch to Debug Mode (USB)? Use this when plugged into USB Serial to diagnose probes or test against a local broker IP (port 1883).",
    onlineConfirm: "Switch to Production (mTLS)? The device will use its compiled mTLS credentials from secrets_tls.h (port 8883).",
    onlineNote: "Using local gitignored secrets_tls.h (mTLS port 8883). Raw broker IP and credentials are hidden.",
    copy: "Copy",
    copied: "Copied",
  },
  id: {
    online: "ONLINE",
    offline: "OFFLINE",
    health: "Sehat",
    twin: "3D",
    history: "Riwayat",
    setup: "Atur",
    actuators: "Pompa",
    serial: "Serial (USB)",
    serialOn: "Serial (USB Aktif)",
    ws: "Server / DB",
    wsOn: "Server / DB (Aktif)",
    scanWifi: "Pindai Wi-Fi",
    scanningWifi: "Memindai...",
    hiddenNetwork: "+ Jaringan Tersembunyi (Ketik SSID manual)",
    historyTitle: "Riwayat Telemetri & Log",
    historySub: "Data tersimpan di PostgreSQL / TimescaleDB",
    exportCsv: "Unduh CSV",
    setupTitle: "Pengaturan Alat & Server",
    setupSub: "Atur Wi-Fi / MQTT ESP32 lewat USB Serial atau jalankan server Docker.",
    sendEsp: "Kirim ke ESP32 (USB)",
    sentEsp: "Terkirim ke ESP32!",
    connectSerialFirst: "Hubungkan Serial Dulu",
    syncSd: "Sinkronkan",
    syncingSd: "Menyinkronkan...",
    syncedSd: "Tersinkron",
    lastSynced: "Terakhir sinkron",
    modules: "Modul",
    guideTitle: "Cara Menghubungkan (USB Serial vs. Wi-Fi / Server)",
    guideOptA: "Opsi A — USB Serial (Langsung Laptop / Sinkronisasi Lapangan)",
    guideOptADesc: "Colok kabel USB -> klik Serial -> isi Wi-Fi & IP Server -> klik Kirim ke ESP32 (USB) -> klik Sinkronisasi SD kapan saja untuk menarik log microSD ke PostgreSQL.",
    guideOptB: "Opsi B — Wi-Fi / MQTT (Mode Otomatis 24/7)",
    guideOptBDesc: "Jalankan server Docker (smartgarden-twin) di PC/server lab -> isi IP PC tersebut di Server IP / Host sekali lewat USB -> ESP32 mengirim data otomatis via Wi-Fi dan menyimpan ke microSD saat Wi-Fi terputus.",
    modeLocal: "Mode Debug (USB)",
    modeOnline: "Produksi (mTLS)",
    localConfirm: "Beralih ke Mode Debug (USB)? Pakai mode ini saat kabel USB tercolok untuk diagnosa sensor atau tes broker lokal (port 1883).",
    onlineConfirm: "Beralih ke Produksi (mTLS)? Perangkat akan memakai kredensial mTLS dari secrets_tls.h (port 8883).",
    onlineNote: "Memakai secrets_tls.h lokal yang di-gitignore (mTLS port 8883). IP broker dan kredensial disembunyikan.",
    copy: "Salin",
    copied: "Tersalin",
  },
} as const;

interface TelemetryState {
  air_temp: number | null;
  air_hum: number | null;
  light_pct: number | null;
  water_ph: number | null;
  water_tds: number | null;
  water_temp: number | null;
  pump_1: number;
  pump_2: number;
  pump_3: number;
}

const DEMO_TELEMETRY: Record<string, TelemetryState> = {
  "DEMO-HEALTHY": {
    air_temp: 25.4,
    air_hum: 62,
    light_pct: 78,
    water_ph: 6.0,
    water_tds: 650,
    water_temp: 22.5,
    pump_1: 0,
    pump_2: 0,
    pump_3: 0,
  },
  "DEMO-STRESSED": {
    air_temp: 29.8,
    air_hum: 44,
    light_pct: 88,
    water_ph: 7.2,
    water_tds: 420,
    water_temp: 28.5,
    pump_1: 0,
    pump_2: 1,
    pump_3: 1,
  },
  "DEMO-CRITICAL": {
    air_temp: 34.5,
    air_hum: 28,
    light_pct: 95,
    water_ph: 8.4,
    water_tds: 180,
    water_temp: 32.0,
    pump_1: 0,
    pump_2: 1,
    pump_3: 1,
  },
};

const EMPTY_TELEMETRY: TelemetryState = {
  air_temp: null,
  air_hum: null,
  light_pct: null,
  water_ph: null,
  water_tds: null,
  water_temp: null,
  pump_1: 0,
  pump_2: 0,
  pump_3: 0,
};

/**
 * Merges a telemetry frame into HUD state. Accepts both the raw firmware schema
 * (temp, hum, light, ph, tds, relays[]) and the normalized backend schema
 * (air_temp, water_ph, pump_1...). JSON null values keep null / previous reading.
 */
function mergeTelemetry(prev: TelemetryState, d: Record<string, unknown>): TelemetryState {
  const num = (v: unknown, fallback: number | null) =>
    typeof v === "number" && Number.isFinite(v) ? v : v === null ? null : fallback;
  const relays = Array.isArray(d.relays) ? (d.relays as unknown[]) : null;
  const relay = (i: number, key: string, fallback: number) => {
    const raw = relays ? relays[i] : d[key];
    return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
  };
  return {
    air_temp: num(d.air_temp ?? d.temp, prev.air_temp),
    air_hum: num(d.air_hum ?? d.hum, prev.air_hum),
    light_pct: num(d.light_pct ?? d.light, prev.light_pct),
    water_ph: num(d.water_ph ?? d.ph, prev.water_ph),
    water_tds: num(d.water_tds ?? d.tds, prev.water_tds),
    water_temp: num(d.water_temp, prev.water_temp),
    pump_1: relay(0, "pump_1", prev.pump_1),
    pump_2: relay(1, "pump_2", prev.pump_2),
    pump_3: relay(2, "pump_3", prev.pump_3),
  };
}

function computeHealthScore(t: TelemetryState): number {
  let score = 100;
  if (t.water_ph !== null) {
    if (t.water_ph < 5.5) score -= Math.min(40, (5.5 - t.water_ph) * 25);
    else if (t.water_ph > 6.5) score -= Math.min(40, (t.water_ph - 6.5) * 25);
  }
  if (t.water_tds !== null) {
    if (t.water_tds < 500) score -= Math.min(30, ((500 - t.water_tds) / 500) * 35);
    else if (t.water_tds > 800) score -= Math.min(30, ((t.water_tds - 800) / 800) * 35);
  }
  if (t.water_temp !== null && t.water_temp > 28) {
    score -= Math.min(30, (t.water_temp - 28) * 6);
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

export default function HomePage() {
  const [modelUrl, setModelUrl] = useState<string | null>(null);
  const [lang, setLang] = useState<"en" | "id">("en");
  const [hoveredNav, setHoveredNav] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState<Date | null>(null);
  const [colonVisible, setColonVisible] = useState<boolean>(true);
  const [nowTs, setNowTs] = useState<number>(0);
  const [hudVisible, setHudVisible] = useState<boolean>(true);
  useEffect(() => {
    queueMicrotask(() => {
      setClockNow(new Date());
      setNowTs(Date.now());
    });
    const id = setInterval(() => setClockNow(new Date()), 30000);
    const blink = setInterval(() => setColonVisible((v) => !v), 1000);
    const tick = setInterval(() => setNowTs(Date.now()), 2000);
    return () => {
      clearInterval(id);
      clearInterval(blink);
      clearInterval(tick);
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const resetIdle = () => {
      setHudVisible(true);
      clearTimeout(timer);
      timer = setTimeout(() => setHudVisible(false), 10000);
    };
    resetIdle();
    window.addEventListener("pointerdown", resetIdle);
    window.addEventListener("keydown", resetIdle);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", resetIdle);
      window.removeEventListener("keydown", resetIdle);
    };
  }, []);
  const t = COPY[lang];
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [telemetryOpen, setTelemetryOpen] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(DEFAULT_ZOOM);
  const [growthStage] = useState<number>(1);
  const [activeView, setActiveView] = useState<"twin" | "history" | "setup">("twin");
  const [historyBucket, setHistoryBucket] = useState<"5m" | "10m" | "15m" | "30m" | "1h">("5m");
  const [historyStartDate, setHistoryStartDate] = useState<string>("");
  const [historyEndDate, setHistoryEndDate] = useState<string>("");
  const [chartMetric, setChartMetric] = useState<"water_ph" | "water_tds" | "air_temp" | "air_hum" | "water_temp" | "light_pct" | null>(null);
  const [chartZoomCount, setChartZoomCount] = useState<number | null>(null);
  const [chartHoverIdx, setChartHoverIdx] = useState<number | null>(null);
  const lastDbIngestRef = useRef<number>(0);
  const [historyRows, setHistoryRows] = useState<Array<Record<string, unknown>>>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [cfgSsid, setCfgSsid] = useState<string>("YOUR_WIFI_SSID");
  const [cfgPass, setCfgPass] = useState<string>("YOUR_WIFI_PASSWORD");
  const [cfgHost, setCfgHost] = useState<string>("192.168.1.100");
  const [cfgDeviceId, setCfgDeviceId] = useState<string>("ESP32-AMCS-01");
  const [activeDeviceId, setActiveDeviceId] = useState<string>("DEMO-HEALTHY");
  const [knownDevices, setKnownDevices] = useState<string[]>(["DEMO-HEALTHY", "DEMO-STRESSED", "DEMO-CRITICAL"]);
  const [deviceStatuses, setDeviceStatuses] = useState<Record<string, { last_seen: string | null; age_seconds: number; online: boolean }>>({});
  const [lastPacketAt, setLastPacketAt] = useState<number | null>(null);
  const [wsFeedback, setWsFeedback] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState<boolean>(false);
  const [scannedNetworks, setScannedNetworks] = useState<Array<{ ssid: string; rssi: number }>>([]);
  const [wifiScanning, setWifiScanning] = useState<boolean>(false);
  const [hiddenSsid, setHiddenSsid] = useState<boolean>(false);
  const [mqttLog, setMqttLog] = useState<string[]>([]);
  const [serverMode, setServerMode] = useState<"local" | "online">("local");
  const [dbReachable, setDbReachable] = useState<boolean>(false);
  const [dbVersion, setDbVersion] = useState<string | null>(null);
  const [mqttState, setMqttState] = useState<"ok" | "connecting" | "err">("connecting");
  const [cfgCopied, setCfgCopied] = useState<string | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      const savedMode = localStorage.getItem("amcs_server_mode");
      if (savedMode === "online" || savedMode === "local") {
        setServerMode(savedMode);
      }
    });
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const saved = localStorage.getItem("amcs_net_cfg");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.cfgSsid) setCfgSsid(parsed.cfgSsid);
          if (parsed.cfgPass) setCfgPass(parsed.cfgPass);
          if (parsed.cfgHost) setCfgHost(parsed.cfgHost);
          if (parsed.cfgDeviceId) setCfgDeviceId(parsed.cfgDeviceId);
        }
      } catch {
        // Ignore invalid localStorage
      }
    });
  }, []);
  const [telemetry, setTelemetry] = useState<TelemetryState>(EMPTY_TELEMETRY);
  const [modulesStatus, setModulesStatus] = useState<Record<string, number> | null>(null);
  const [sdSyncStatus, setSdSyncStatus] = useState<string | null>(null);
  const [sdSyncing, setSdSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const sdSyncingRef = useRef<boolean>(false);
  const [hasSignal, setHasSignal] = useState<boolean>(false);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [serialConnected, setSerialConnected] = useState<boolean>(false);
  const [updateChannel, setUpdateChannel] = useState<"stable" | "dev">("stable");
  const [updateInfo, setUpdateInfo] = useState<{
    channel?: "stable" | "dev";
    current_channel?: "stable" | "dev";
    current_version: string;
    latest_version?: string;
    published_at?: string | null;
    release_notes?: string;
    current_sha?: string;
    latest_sha?: string;
    commit_date?: string | null;
    commit_message?: string;
    update_available: boolean;
  } | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState<boolean>(false);
  const [copiedUpgrade, setCopiedUpgrade] = useState<boolean>(false);

  const activeObjectUrlRef = useRef<string | null>(null);
  const serialWriterRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);

  const healthScore = useMemo(() => computeHealthScore(telemetry), [telemetry]);

  const loadFile = useCallback((file: File) => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".glb") && !lower.endsWith(".gltf")) {
      return;
    }
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
    }
    const objectUrl = URL.createObjectURL(file);
    activeObjectUrlRef.current = objectUrl;
    setModelUrl(objectUrl);
  }, []);


  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

  useEffect(() => {
    if (DEMO_TELEMETRY[activeDeviceId]) {
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) {
          setTelemetry(DEMO_TELEMETRY[activeDeviceId]);
          setHasSignal(true);
        }
      });
      return () => {
        cancelled = true;
      };
    }
    fetch(`${apiBase}/api/telemetry/latest?device_id=${encodeURIComponent(activeDeviceId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.status !== "no_data") {
          setTelemetry((prev) => mergeTelemetry(prev, data));
          setHasSignal(true);
        }
      })
      .catch(() => {
        // Backend optional in standalone mode
      });
  }, [apiBase, activeDeviceId]);

  useEffect(() => {
    fetch(`${apiBase}/api/system/check-update?channel=${updateChannel}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.current_version === "string") {
          setUpdateInfo(data);
        }
      })
      .catch(() => {
        // Fail silently when backend is offline in standalone Web Serial mode
      });
  }, [apiBase, updateChannel]);

  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
    };
  }, []);

  const wsRef = useRef<WebSocket | null>(null);
  const serialPortRef = useRef<{ close: () => Promise<void> } | null>(null);
  const serialReaderRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);

  const connectWebSocket = () => {
    if (wsConnected && wsRef.current) {
      if (!window.confirm("Are you sure you want to disconnect Wi-Fi / WebSocket?")) return;
      wsRef.current.close();
      wsRef.current = null;
      setWsConnected(false);
      return;
    }
    const wsUrl = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000/ws/telemetry";
    setWsFeedback(`Connecting to ${wsUrl}...`);
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.onopen = () => {
      setWsConnected(true);
      setWsFeedback(`Connected (${activeDeviceId})`);
      setTimeout(() => setWsFeedback(null), 3000);
      fetch(`${apiBase}/api/telemetry/latest?device_id=${encodeURIComponent(activeDeviceId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.status !== "no_data") {
            if (typeof data.device_id === "string" && data.device_id.trim()) {
              const devId = data.device_id.trim();
              setKnownDevices((prev) => (prev.includes(devId) ? prev : [...prev, devId]));
            }
            setTelemetry((prev) => mergeTelemetry(prev, data));
            setHasSignal(true);
          }
        })
        .catch(() => {});
    };
    ws.onerror = () => {
      setWsFeedback("Server unreachable — check Setup");
      setTimeout(() => setWsFeedback(null), 5000);
    };
    ws.onclose = () => {
      wsRef.current = null;
      setWsConnected(false);
    };
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (typeof data.device_id === "string" && data.device_id.trim()) {
          const devId = data.device_id.trim();
          setKnownDevices((prev) => (prev.includes(devId) ? prev : [...prev, devId]));
          if (devId !== activeDeviceId) return;
        }
        setTelemetry((prev) => mergeTelemetry(prev, data));
        if (data.modules && typeof data.modules === "object") {
          setModulesStatus(data.modules as Record<string, number>);
        }
        setHasSignal(true);
      } catch {
        // Ignore malformed frames
      }
    };
  };

  const connectWebSerial = async () => {
    if (serialConnected) {
      if (!window.confirm("Are you sure you want to disconnect USB Serial?")) return;
      try {
        await serialReaderRef.current?.cancel();
        serialReaderRef.current = null;
        serialWriterRef.current?.releaseLock();
        serialWriterRef.current = null;
        await serialPortRef.current?.close();
        serialPortRef.current = null;
      } catch {
        // Ignore close errors
      }
      setSerialConnected(false);
      return;
    }
    const nav = navigator as Navigator & {
      serial?: {
        requestPort: () => Promise<{
          open: (opts: { baudRate: number }) => Promise<void>;
          close: () => Promise<void>;
          readable: ReadableStream<Uint8Array> | null;
          writable: WritableStream<Uint8Array> | null;
        }>;
      };
    };
    if (!nav.serial) return;
    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });
      serialPortRef.current = port;
      setSerialConnected(true);
      if (port.writable) {
        serialWriterRef.current = port.writable.getWriter();
      }
      const reader = port.readable?.getReader();
      if (!reader) return;
      serialReaderRef.current = reader;
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim().startsWith("{")) continue;
          try {
            const data = JSON.parse(line);
            if (data && typeof data === "object" && data.ack === "PING_MQTT") {
              const rc = Number(data.mqtt_rc ?? -99);
              const rcLabel = rc === 0 ? "0=OK" : rc === -2 ? "-2=Unreachable" : rc === 4 || rc === 5 ? `${rc}=Auth Failed` : `${rc}`;
              setMqttState(data.mqtt ? "ok" : rc === -2 || rc === 4 || rc === 5 ? "err" : "connecting");
              const ts = new Date().toLocaleTimeString([], { hour12: false });
              const entry = `[${ts}] WiFi:${data.wifi ? "OK" : "NO"} NTP:${data.ntp ? "OK" : "NO"} MQTT:${data.mqtt ? "OK" : "NO"} rc=${rcLabel} (${data.broker ?? ""}:${data.port ?? ""})`;
              setMqttLog((prev) => [...prev.slice(-5), entry]);
            } else if (data && typeof data === "object" && data.ack === "SCAN_WIFI") {
              setWifiScanning(false);
              if (Array.isArray(data.networks)) {
                const nets = (data.networks as Array<{ ssid?: unknown; rssi?: unknown }>)
                  .filter((n) => typeof n.ssid === "string" && n.ssid.length > 0)
                  .map((n) => ({ ssid: String(n.ssid), rssi: Number(n.rssi ?? -99) }));
                setScannedNetworks(nets);
                if (nets.length > 0 && cfgSsid === "YOUR_WIFI_SSID") {
                  setCfgSsid(nets[0].ssid);
                }
              }
            } else if (data && typeof data === "object" && data.ack === "DUMP_SD") {
              sdSyncingRef.current = false;
              setSdSyncing(false);
              setLastSyncedAt(new Date().toLocaleTimeString());
              setSdSyncStatus(`${t.syncedSd} (${Number(data.count ?? 0)})`);
              setTimeout(() => setSdSyncStatus(null), 4000);
            } else if (data && typeof data === "object" && !("ack" in data)) {
              if (typeof data.device_id === "string" && data.device_id.trim()) {
                const devId = data.device_id.trim();
                setKnownDevices((prev) => (prev.includes(devId) ? prev : [...prev, devId]));
              }
              const merged = mergeTelemetry(EMPTY_TELEMETRY, data);
              setTelemetry((prev) => mergeTelemetry(prev, data));
              if (data.modules && typeof data.modules === "object") {
                setModulesStatus(data.modules as Record<string, number>);
              }
              setLastPacketAt(Date.now());
              setHasSignal(true);
              if (sdSyncingRef.current || Date.now() - lastDbIngestRef.current >= 60000) {
                if (!sdSyncingRef.current) lastDbIngestRef.current = Date.now();
                fetch(`${apiBase}/api/telemetry/ingest`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    device_id: cfgDeviceId || "ESP32-AMCS-01",
                    ts: typeof data.ts === "string" ? data.ts : undefined,
                    ...merged,
                  }),
                }).catch(() => {});
              }
            }
          } catch {
            // Ignore partial JSON line
          }
        }
      }
    } catch {
      setSerialConnected(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadFile(file);
  };

  const handleZoomSync = useCallback((nextZoom: number) => {
    setZoom(nextZoom);
  }, []);

  const triggerSdSync = async () => {
    if (!serialWriterRef.current) {
      await connectWebSerial();
    }
    if (!serialWriterRef.current) {
      setSdSyncStatus(t.connectSerialFirst);
      setTimeout(() => setSdSyncStatus(null), 2500);
      return;
    }
    sdSyncingRef.current = true;
    setSdSyncing(true);
    setSdSyncStatus(t.syncingSd);
    await serialWriterRef.current.write(new TextEncoder().encode('{"cmd":"DUMP_SD"}\n'));
  };

  useEffect(() => {
    if (!serialConnected || !serialWriterRef.current) return;
    const sendPing = () => {
      serialWriterRef.current?.write(new TextEncoder().encode('{"cmd":"PING_MQTT"}\n')).catch(() => {});
    };
    const ts = new Date().toLocaleTimeString([], { hour12: false });
    queueMicrotask(() => setMqttLog((prev) => [...prev.slice(-5), `[${ts}] USB: OK`]));
    const first = setTimeout(sendPing, 1200);
    const id = setInterval(sendPing, 12000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [serialConnected]);

  const triggerWifiScan = async () => {
    if (!serialWriterRef.current) {
      await connectWebSerial();
    }
    if (!serialWriterRef.current) {
      setWsFeedback(t.connectSerialFirst);
      setTimeout(() => setWsFeedback(null), 2500);
      return;
    }
    setWifiScanning(true);
    await serialWriterRef.current.write(new TextEncoder().encode('{"cmd":"SCAN_WIFI"}\n'));
  };

  useEffect(() => {
    const pollDevices = () => {
      fetch(`${apiBase}/health`)
        .then((res) => (res.ok ? res.json() : null))
        .then((h) => {
          if (h && typeof h.db_connected === "boolean") {
            setDbReachable(h.db_connected);
            setDbVersion(typeof h.db_version === "string" ? h.db_version : null);
          } else {
            setDbReachable(false);
            setDbVersion(null);
          }
        })
        .catch(() => {
          setDbReachable(false);
          setDbVersion(null);
        });
      fetch(`${apiBase}/api/devices`)
        .then((res) => (res.ok ? res.json() : []))
        .then((list) => {
          if (!Array.isArray(list)) return;
          const nextMap: Record<string, { last_seen: string | null; age_seconds: number; online: boolean }> = {};
          const ids: string[] = [];
          for (const d of list) {
            if (d && typeof d.device_id === "string") {
              ids.push(d.device_id);
              nextMap[d.device_id] = {
                last_seen: d.last_seen ?? null,
                age_seconds: Number(d.age_seconds ?? 9999),
                online: Boolean(d.online),
              };
            }
          }
          setDeviceStatuses(nextMap);
          if (ids.length > 0) {
            setKnownDevices((prev) => Array.from(new Set([...prev, ...ids])));
          }
        })
        .catch(() => {});
    };
    pollDevices();
    const id = setInterval(pollDevices, 5000);
    return () => clearInterval(id);
  }, [apiBase]);

  useEffect(() => {
    if (wsRef.current) return;
    const wsUrl = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000/ws/telemetry";
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => {
      if (wsRef.current === ws) wsRef.current = null;
      setWsConnected(false);
    };
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (typeof data.device_id === "string" && data.device_id.trim()) {
          const devId = data.device_id.trim();
          setKnownDevices((prev) => (prev.includes(devId) ? prev : [...prev, devId]));
          if (devId !== activeDeviceId) return;
        }
        setTelemetry((prev) => mergeTelemetry(prev, data));
        if (data.modules && typeof data.modules === "object") {
          setModulesStatus(data.modules as Record<string, number>);
        }
        setLastPacketAt(Date.now());
        setHasSignal(true);
      } catch {
        // Ignore malformed frames
      }
    };
    return () => {
      ws.close();
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [activeDeviceId]);

  const activeDevStatus = deviceStatuses[activeDeviceId];
  const isOnline =
    Boolean(DEMO_TELEMETRY[activeDeviceId]) ||
    serialConnected ||
    (lastPacketAt !== null && nowTs > 0 && nowTs - lastPacketAt <= 20000) ||
    Boolean(activeDevStatus?.online);

  const deleteSelectedDevice = async () => {
    if (DEMO_TELEMETRY[activeDeviceId]) return;
    if (!window.confirm(`Remove offline device "${activeDeviceId}" from database?`)) return;
    try {
      await fetch(`${apiBase}/api/devices/${encodeURIComponent(activeDeviceId)}`, { method: "DELETE" });
      const remaining = knownDevices.filter((id) => id !== activeDeviceId);
      setKnownDevices(remaining);
      setDeviceStatuses((prev) => {
        const copy = { ...prev };
        delete copy[activeDeviceId];
        return copy;
      });
      setActiveDeviceId(remaining[0] ?? "DEMO-HEALTHY");
    } catch {
      // Ignore delete error
    }
  };

  useEffect(() => {
    if (activeView !== "history") return;
    if (DEMO_TELEMETRY[activeDeviceId]) {
      const base = DEMO_TELEMETRY[activeDeviceId];
      const now = Date.now();
      const stepMsMap = {
        "5m": 5 * 60 * 1000,
        "10m": 10 * 60 * 1000,
        "15m": 15 * 60 * 1000,
        "30m": 30 * 60 * 1000,
        "1h": 60 * 60 * 1000,
        "1d": 24 * 60 * 60 * 1000,
        "1w": 7 * 24 * 60 * 60 * 1000,
        "1mo": 30 * 24 * 60 * 60 * 1000,
      } as const;
      const stepMs = stepMsMap[historyBucket];
      const startMs = historyStartDate ? new Date(`${historyStartDate}T00:00:00`).getTime() : null;
      const endMs = historyEndDate ? new Date(`${historyEndDate}T23:59:59.999`).getTime() : null;
      const demoRows = Array.from({ length: 8 }, (_, i) => {
        const tsMs = now - i * stepMs;
        const wave =
          activeDeviceId === "DEMO-CRITICAL"
            ? Math.cos(i * 1.1) * 1.4 - i * 0.15
            : activeDeviceId === "DEMO-STRESSED"
              ? Math.sin(i * 0.5 + 1.2) + i * 0.1
              : Math.sin(i * 0.8);
        return {
          tsMs,
          bucket: new Date(tsMs).toISOString(),
          air_temp: Number(((base.air_temp ?? 25) + wave * 0.4).toFixed(1)),
          air_hum: Number(((base.air_hum ?? 60) - wave * 1.5).toFixed(1)),
          light_pct: Math.round((base.light_pct ?? 75) + wave * 3),
          water_ph: Number(((base.water_ph ?? 6.0) + wave * 0.08).toFixed(2)),
          water_tds: Math.round((base.water_tds ?? 600) + wave * 12),
          water_temp: Number(((base.water_temp ?? 22) + wave * 0.2).toFixed(1)),
        };
      }).filter((r) => (startMs === null || r.tsMs >= startMs) && (endMs === null || r.tsMs <= endMs));
      let cancelledDemo = false;
      queueMicrotask(() => {
        if (!cancelledDemo) {
          setHistoryRows(demoRows);
          setHistoryLoading(false);
        }
      });
      return () => {
        cancelledDemo = true;
      };
    }
    let cancelled = false;
    const qs = new URLSearchParams({
      device_id: activeDeviceId,
      bucket: historyBucket,
      limit: "100",
    });
    if (historyStartDate) qs.set("start_date", historyStartDate);
    if (historyEndDate) qs.set("end_date", historyEndDate);
    fetch(`${apiBase}/api/telemetry/history?${qs.toString()}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((rows) => {
        if (!cancelled && Array.isArray(rows)) setHistoryRows(rows);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeView, historyBucket, historyStartDate, historyEndDate, activeDeviceId, apiBase]);

  return (
    <main
      className="relative h-screen w-screen overflow-hidden"
      style={{
        background: "linear-gradient(180deg, #303030 0%, #3d3d3d 45%, #4a4a4a 100%)",
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Subtle radial studio vignette */}
      <div
        className="pointer-events-none fixed inset-0 z-10"
        style={{
          background: "radial-gradient(140% 120% at 50% 45%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.35) 100%)",
        }}
      />
      {/* Top-Center Penpot Header (Plant name in Ubuntu Mono + scientific name in MuseoModerno) */}
      {activeView === "twin" && (
        <header
          className={`pointer-events-none fixed top-16 left-1/2 z-20 -translate-x-1/2 text-center select-none transition-opacity duration-1000 ${
            hudVisible ? "opacity-100" : "opacity-0"
          }`}
        >
          <h1 className="font-[family-name:var(--font-ubuntu-mono)] text-5xl font-normal tracking-tight text-white drop-shadow md:text-6xl">
            Hydroponic Basil
          </h1>
          <p className="mt-1 font-[family-name:var(--font-museo)] text-base uppercase text-white/85 drop-shadow">
            Ocimum basilicum
          </p>
        </header>
      )}

      {/* Minimalist Cozy Left Circular Icon Rail (64x64px, 28px gap, Penpot left-14) */}
      {!updateModalOpen && (
        <nav
          aria-label="Workspace Views"
        className={`fixed top-1/2 left-14 z-30 flex -translate-y-1/2 flex-col items-start gap-7 bg-transparent transition-opacity duration-1000 ${
          hudVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
          {(
            [
              { id: "twin", label: t.twin, desc: "3D Digital Twin", icon: Box },
              { id: "history", label: t.history, desc: t.historyTitle, icon: Database },
              { id: "setup", label: t.setup, desc: t.setupTitle, icon: Wrench },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <div key={item.id} className="relative flex items-center">
                <button
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  onMouseEnter={() => setHoveredNav(item.id)}
                  onMouseLeave={() => setHoveredNav(null)}
                  title={item.label}
                  aria-label={item.label}
                  className="group flex flex-col items-center gap-1"
                >
                  <span
                    className={`flex h-16 w-16 items-center justify-center rounded-full border backdrop-blur-md transition ${
                      active
                        ? "border-emerald-400/60 bg-black/80 text-emerald-300"
                        : "border-white/15 bg-black/65 text-zinc-200 hover:border-white/30 hover:bg-black/80"
                    }`}
                  >
                    <Icon className="h-6 w-6" />
                  </span>
                </button>
                {hoveredNav === item.id && (
                  <span className="pointer-events-none absolute left-20 whitespace-nowrap font-[family-name:var(--font-ubuntu-mono)] text-lg text-white drop-shadow">
                    &gt;&gt; {item.desc}
                  </span>
                )}
              </div>
            );
          })}
        </nav>
      )}

      {/* Full-screen 3D Viewport */}
      <div className="h-full w-full">
        <SceneViewer
          modelUrl={modelUrl}
          autoRotate={autoRotate}
          zoom={zoom}
          growthStage={growthStage}
          healthScore={healthScore}
          onZoomSync={handleZoomSync}
        />
      </div>

      {/* Drag & Drop Overlay */}
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center border-2 border-dashed border-emerald-400/70 bg-emerald-950/30 backdrop-blur-xs">
          <div className="rounded-none border border-emerald-400/40 bg-zinc-900/90 px-6 py-4 text-center shadow-2xl">
            <p className="text-sm font-medium text-emerald-300">
              Drop your .glb or .gltf model to preview
            </p>
          </div>
        </div>
      )}

      {/* Top-right Penpot pill bars + 64x64px Settings/Close toggle */}
      {(activeView === "twin" || updateModalOpen) && (
        <div className="fixed top-16 right-14 z-50 flex items-center gap-4">
          {!updateModalOpen && (
        <div
          className={`flex h-16 items-center gap-2 rounded-full border border-white/10 bg-[#18181b]/75 p-2 text-zinc-200 shadow-2xl backdrop-blur-xl transition-opacity duration-1000 ${
            hudVisible ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          {serverMode === "local" && (
            <button
              type="button"
              onClick={connectWebSerial}
              className={`flex h-12 items-center gap-2 rounded-full px-4 text-xs font-medium transition ${
                serialConnected
                  ? "bg-emerald-500/25 text-emerald-300"
                  : "text-zinc-200 hover:bg-white/10"
              }`}
            >
              <Usb className="h-5 w-5" />
              <span>{serialConnected ? t.serialOn : t.serial}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setHudVisible((v) => !v)}
            title={hudVisible ? "Hide HUD" : "Show HUD"}
            className="flex h-12 w-12 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10"
          >
            {hudVisible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={() => setTelemetryOpen((v) => !v)}
            title="Toggle Telemetry HUD"
            className={`flex h-12 w-12 items-center justify-center rounded-full transition ${
              telemetryOpen
                ? "bg-white/20 text-white"
                : "text-zinc-200 hover:bg-white/10"
            }`}
          >
            <Activity className="h-5 w-5" />
          </button>

          <span className="h-6 w-px bg-white/15" />

          <button
            type="button"
            onClick={() => setLang((l) => (l === "en" ? "id" : "en"))}
            title="Switch Language (EN / ID)"
            className="flex h-12 w-12 items-center justify-center rounded-full text-xs font-semibold text-zinc-200 transition hover:bg-white/10"
          >
            {lang.toUpperCase()}
          </button>
        </div>
          )}

        <button
          type="button"
          onClick={() => setUpdateModalOpen((v) => !v)}
          title="System Version & Update Check"
          className={`relative flex h-16 w-16 items-center justify-center rounded-full border border-white/15 bg-black/65 text-zinc-200 shadow-xl backdrop-blur-md transition-all duration-300 hover:border-white/30 hover:bg-black/80 ${
            hudVisible || updateModalOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          <span className={`transition-transform duration-300 ${updateModalOpen ? "rotate-90 scale-110" : "rotate-0 scale-100"}`}>
            {updateModalOpen ? <X className="h-5 w-5" /> : <Settings className="h-5 w-5" />}
          </span>
          {!updateModalOpen && updateInfo?.update_available && (
            <span className="absolute top-2.5 right-2.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              1
            </span>
          )}
        </button>
      </div>
      )}

      {/* WebSocket / Connection Feedback Toast */}
      {hudVisible && wsFeedback && (
        <div className="fixed top-36 right-14 z-30 rounded-full border border-white/15 bg-black/75 px-4 py-1.5 text-xs text-zinc-100 shadow-lg backdrop-blur-md">
          {wsFeedback}
        </div>
      )}

      {/* Collapsible Telemetry & Actuator HUD (anchored below top-right pill bar, matched width) */}
      {activeView === "twin" && hudVisible && telemetryOpen && !updateModalOpen && (
        <aside className="fixed top-36 right-14 z-20 w-[430px] max-w-[calc(100vw-7rem)] rounded-2xl border border-white/10 bg-[#18181b]/75 p-5 text-sm text-zinc-100 shadow-2xl backdrop-blur-xl">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold tracking-wide uppercase ${
                isOnline
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-amber-500/20 text-amber-300"
              }`}
            >
              {isOnline
                ? t.online
                : activeDevStatus?.last_seen
                  ? `${t.offline} (${new Date(activeDevStatus.last_seen).toLocaleTimeString()})`
                  : t.offline}
            </span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                healthScore >= 80
                  ? "bg-emerald-500/20 text-emerald-300"
                  : healthScore >= 50
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-red-500/20 text-red-300"
              }`}
            >
              {t.health} {healthScore}%
            </span>
          </div>

          <div className="mb-3.5 flex items-center gap-2">
            <select
              value={activeDeviceId}
              onChange={(e) => setActiveDeviceId(e.target.value)}
              aria-label="Active Device"
              className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-1.5 text-xs font-mono text-zinc-100 outline-none"
            >
              {knownDevices.map((id) => (
                <option key={id} value={id} className="bg-zinc-900">
                  {id}
                </option>
              ))}
            </select>
            {!isOnline && (
              <button
                type="button"
                onClick={deleteSelectedDevice}
                title={`Remove offline device ${activeDeviceId}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-zinc-400 transition hover:border-red-400/40 hover:bg-red-500/20 hover:text-red-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center tabular-nums">
            {(
              [
                { label: "Air", val: telemetry.air_temp, display: telemetry.air_temp !== null ? `${telemetry.air_temp}°` : "--", max: 50, color: "#fb923c" },
                { label: "RH", val: telemetry.air_hum, display: telemetry.air_hum !== null ? `${telemetry.air_hum}%` : "--", max: 100, color: "#38bdf8" },
                { label: "Light", val: telemetry.light_pct, display: telemetry.light_pct !== null ? `${telemetry.light_pct}%` : "--", max: 100, color: "#facc15" },
                { label: "H2O", val: telemetry.water_temp, display: telemetry.water_temp !== null ? `${telemetry.water_temp}°` : "--", max: 45, color: "#22d3ee" },
                { label: "pH", val: telemetry.water_ph, display: telemetry.water_ph !== null ? telemetry.water_ph.toFixed(1) : "--", max: 14, color: "#4ade80" },
                { label: "TDS", val: telemetry.water_tds, display: telemetry.water_tds !== null ? `${Math.round(telemetry.water_tds)}` : "--", max: 1500, color: "#c084fc" },
              ] as const
            ).map((g) => {
              const pct = g.val !== null ? Math.max(0, Math.min(1, g.val / g.max)) : 0;
              const r = 26;
              const c = 2 * Math.PI * r;
              return (
                <div key={g.label} className="flex flex-col items-center rounded-xl border border-white/10 bg-white/5 py-3">
                  <div className="relative flex h-16 w-16 items-center justify-center">
                    <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64">
                      <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="5" />
                      <circle
                        cx="32"
                        cy="32"
                        r={r}
                        fill="none"
                        stroke={g.color}
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={c}
                        strokeDashoffset={c * (1 - pct)}
                      />
                    </svg>
                    <span className="absolute text-sm font-semibold text-white">{g.display}</span>
                  </div>
                  <span className="mt-1.5 text-xs text-zinc-300">{g.label}</span>
                </div>
              );
            })}
          </div>

          {/* Actuator Status */}
          <div className="mt-4 border-t border-white/10 pt-3">
            <div className="mb-2 text-xs font-medium text-zinc-300">{t.actuators}</div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(
                [
                  { id: "pump_1", label: "P1: pH+", active: telemetry.pump_1 === 1 },
                  { id: "pump_2", label: "P2: pH-", active: telemetry.pump_2 === 1 },
                  { id: "pump_3", label: "P3: Nutr", active: telemetry.pump_3 === 1 },
                ] as const
              ).map((p) => (
                <div
                  key={p.id}
                  className={`rounded-xl border py-1 text-center font-medium ${
                    p.active
                      ? "border-emerald-400/50 bg-emerald-500/25 text-emerald-300"
                      : "border-white/10 bg-white/5 text-zinc-200"
                  }`}
                >
                  {p.label}
                </div>
              ))}
            </div>
          </div>

          {/* Live Module Status */}
          {modulesStatus && (
            <div className="mt-3 border-t border-white/10 pt-2.5">
              <div className="mb-1.5 text-[11px] font-medium">{t.modules}</div>
              <div className="flex flex-wrap gap-1 text-[10px]">
                {(["ads", "rtc", "sd", "dht", "h2o"] as const).map((k) => {
                  const ok = modulesStatus[k] === 1;
                  return (
                    <span
                      key={k}
                      className={`rounded-full border px-2 py-0.5 font-medium uppercase ${
                        ok
                          ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-300"
                          : "border-red-400/40 bg-red-500/15 text-red-300"
                      }`}
                    >
                      {k}: {ok ? "OK" : "ERR"}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      )}
      {/* View 2: Historical Telemetry & Logs */}
      {activeView === "history" && (
        <section className="fixed inset-0 z-25 overflow-y-auto bg-black/80 p-6 pt-12 pr-14 pb-6 pl-36 text-zinc-100 backdrop-blur-md">
          <div className="w-full space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 pr-24">
              <div>
                <h1 className="font-[family-name:var(--font-ubuntu-mono)] text-3xl font-semibold md:text-4xl">{t.historyTitle}</h1>
                <p className="mt-1 text-base text-zinc-300">
                  {t.historySub}
                  {lastSyncedAt && <span className="ml-2 text-xs text-zinc-400">· {t.lastSynced}: {lastSyncedAt}</span>}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={activeDeviceId}
                  onChange={(e) => setActiveDeviceId(e.target.value)}
                  aria-label="History Device"
                  className="h-10 rounded-lg border border-white/15 bg-zinc-900 px-3.5 text-sm font-mono text-zinc-100 outline-none"
                >
                  {knownDevices.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </select>
                <div className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 px-3 text-sm text-zinc-100">
                  <input
                    type="date"
                    value={historyStartDate}
                    onChange={(e) => setHistoryStartDate(e.target.value)}
                    aria-label="From Date"
                    className="bg-transparent text-sm text-zinc-100 outline-none"
                  />
                  <span className="text-zinc-500">→</span>
                  <input
                    type="date"
                    value={historyEndDate}
                    onChange={(e) => setHistoryEndDate(e.target.value)}
                    aria-label="To Date"
                    className="bg-transparent text-sm text-zinc-100 outline-none"
                  />
                  {(historyStartDate || historyEndDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setHistoryStartDate("");
                        setHistoryEndDate("");
                      }}
                      title="Clear dates"
                      className="ml-1 text-zinc-400 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <select
                  value={historyBucket}
                  onChange={(e) => setHistoryBucket(e.target.value as "5m" | "10m" | "15m" | "30m" | "1h")}
                  aria-label="Aggregation Interval"
                  className="h-10 rounded-lg border border-white/15 bg-zinc-900 px-3.5 text-sm font-medium text-zinc-100 outline-none"
                >
                  <option value="5m">Every 5 Minutes</option>
                  <option value="10m">Every 10 Minutes</option>
                  <option value="15m">Every 15 Minutes</option>
                  <option value="30m">Every 30 Minutes</option>
                  <option value="1h">Every 1 Hour</option>
                </select>
                <button
                  type="button"
                  onClick={triggerSdSync}
                  disabled={sdSyncing}
                  className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3.5 text-sm font-medium text-zinc-100 transition hover:bg-white/20 disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${sdSyncing ? "animate-spin" : ""}`} />
                  <span>{sdSyncStatus ?? t.syncSd}</span>
                </button>
                <a
                  href={`${apiBase}/api/telemetry/export.csv?device_id=${encodeURIComponent(activeDeviceId)}&bucket=${historyBucket}&limit=500${historyStartDate ? `&start_date=${historyStartDate}` : ""}${historyEndDate ? `&end_date=${historyEndDate}` : ""}`}
                  className="flex h-10 items-center gap-2 rounded-lg border border-white/15 bg-white px-4 text-sm font-medium text-zinc-900 transition hover:bg-zinc-200"
                >
                  <Download className="h-4 w-4" />
                  <span>{t.exportCsv}</span>
                </a>
              </div>
            </div>

            <div
              className="rounded-xl border border-white/10 bg-white/5 p-4"
              onWheel={(e) => {
                if (historyRows.length < 3) return;
                e.preventDefault();
                const current = chartZoomCount ?? historyRows.length;
                const next = e.deltaY < 0 ? Math.max(3, current - 2) : Math.min(historyRows.length, current + 2);
                setChartZoomCount(next >= historyRows.length ? null : next);
              }}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-200">
                  Trend Chart —{" "}
                  <span className="text-zinc-400">
                    {chartMetric
                      ? {
                          air_temp: "Air (°C)",
                          air_hum: "RH (%)",
                          light_pct: "Light (%)",
                          water_ph: "Water pH",
                          water_tds: "TDS (ppm)",
                          water_temp: "H2O (°C)",
                        }[chartMetric]
                      : "All Metrics (Normalized)"}
                  </span>
                </span>
                <span className="text-xs text-zinc-400">
                  {chartZoomCount ? `Zoom: ${chartZoomCount}/${historyRows.length} · ` : ""}
                  Click column to isolate · Scroll to zoom
                </span>
              </div>
              {(() => {
                const orderedAll = [...historyRows].reverse();
                const ordered = chartZoomCount ? orderedAll.slice(-chartZoomCount) : orderedAll;
                if (ordered.length < 2) {
                  return <p className="py-6 text-center text-xs text-zinc-400">Need at least 2 records to plot trend.</p>;
                }
                const seriesMeta = [
                  { key: "air_temp", label: "Air", color: "#fb923c", domainMax: 50 },
                  { key: "air_hum", label: "RH", color: "#38bdf8", domainMax: 100 },
                  { key: "light_pct", label: "Light", color: "#facc15", domainMax: 100 },
                  { key: "water_ph", label: "pH", color: "#4ade80", domainMax: 14 },
                  { key: "water_tds", label: "TDS", color: "#c084fc", domainMax: 1500 },
                  { key: "water_temp", label: "H2O", color: "#22d3ee", domainMax: 45 },
                ] as const;
                const activeSeries = chartMetric ? seriesMeta.filter((s) => s.key === chartMetric) : seriesMeta;
                const fmtTime = (b: unknown) =>
                  b ? new Date(String(b)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "";

                const steps = [0, 0.25, 0.5, 0.75, 1];
                const minVal = 0;
                const maxVal = chartMetric ? activeSeries[0].domainMax : 100;
                const valSpan = maxVal - minVal;

                return (
                  <div className="relative">
                    <svg
                      viewBox="0 0 1200 360"
                      preserveAspectRatio="none"
                      className="h-[380px] w-full overflow-visible"
                      onMouseMove={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const relX = Math.max(0, Math.min(1, (e.clientX - rect.left - (38 / 1200) * rect.width) / ((1160 / 1200) * rect.width)));
                        setChartHoverIdx(Math.round(relX * (ordered.length - 1)));
                      }}
                      onMouseLeave={() => setChartHoverIdx(null)}
                    >
                      {steps.map((t) => {
                        const y = 320 - t * 295;
                        const label = chartMetric
                          ? (minVal + t * valSpan).toFixed(chartMetric === "water_ph" ? 1 : 0)
                          : `${Math.round(t * 100)}%`;
                        return (
                          <g key={t}>
                            <line x1="38" y1={y} x2="1198" y2={y} stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" />
                            <text x="0" y={y + 4} fill="#a1a1aa" fontSize="12">{label}</text>
                          </g>
                        );
                      })}
                      {ordered.map((r, i) => {
                        const x = 38 + (i / (ordered.length - 1)) * 1160;
                        const anchor = i === 0 ? "start" : i === ordered.length - 1 ? "end" : "middle";
                        return (
                          <text key={i} x={x} y="350" fill="#a1a1aa" fontSize="12" textAnchor={anchor}>
                            {fmtTime(r.bucket)}
                          </text>
                        );
                      })}
                      {chartHoverIdx !== null && ordered[chartHoverIdx] && (
                        <line
                          x1={38 + (chartHoverIdx / (ordered.length - 1)) * 1160}
                          y1="25"
                          x2={38 + (chartHoverIdx / (ordered.length - 1)) * 1160}
                          y2="320"
                          stroke="rgba(255,255,255,0.35)"
                          strokeDasharray="4 4"
                        />
                      )}
                      {activeSeries.map((s) => {
                        const vals = ordered.map((r) => Number(r[s.key])).filter((v) => Number.isFinite(v));
                        if (vals.length < 2) return null;
                        const coords = ordered
                          .map((r, i) => {
                            const v = Number(r[s.key]);
                            if (!Number.isFinite(v)) return null;
                            const clamped = Math.max(0, Math.min(1, v / s.domainMax));
                            return {
                              x: 38 + (i / (ordered.length - 1)) * 1160,
                              y: 320 - clamped * 295,
                            };
                          })
                          .filter((c): c is { x: number; y: number } => c !== null);
                        const poly = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
                        const area = `${coords[0].x.toFixed(1)},320 ${poly} ${coords[coords.length - 1].x.toFixed(1)},320`;
                        return (
                          <g key={s.key}>
                            <polygon points={area} fill={s.color} fillOpacity={chartMetric ? 0.14 : 0.04} />
                            <polyline
                              fill="none"
                              stroke={s.color}
                              strokeWidth={chartMetric ? "2.5" : "2"}
                              vectorEffect="non-scaling-stroke"
                              strokeLinejoin="round"
                              points={poly}
                              opacity={chartMetric ? 1 : 0.9}
                            />
                          </g>
                        );
                      })}
                    </svg>
                    {chartHoverIdx !== null && ordered[chartHoverIdx] && (
                      <div
                        className="pointer-events-none absolute top-2 z-10 rounded-xl border border-white/15 bg-black/85 px-3 py-2 text-xs text-zinc-100 shadow-xl backdrop-blur-md"
                        style={{
                          left: `${((38 + (chartHoverIdx / (ordered.length - 1)) * 1160) / 1200) * 100}%`,
                          transform: chartHoverIdx >= ordered.length / 2 ? "translateX(calc(-100% - 8px))" : "translateX(8px)",
                        }}
                      >
                        <div className="mb-1 font-mono text-[11px] text-zinc-400">
                          {fmtTime(ordered[chartHoverIdx].bucket)}
                        </div>
                        <div className="space-y-0.5 tabular-nums">
                          {activeSeries.map((s) => {
                            const raw = ordered[chartHoverIdx]?.[s.key];
                            const val =
                              raw != null
                                ? s.key === "water_ph"
                                  ? Number(raw).toFixed(2)
                                  : s.key === "water_tds" || s.key === "light_pct"
                                    ? Math.round(Number(raw))
                                    : Number(raw).toFixed(1)
                                : "--";
                            return (
                              <div key={s.key} className="flex items-center gap-2">
                                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                                <span className="text-zinc-300">{s.label}:</span>
                                <span className="font-semibold text-white">{val}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full text-left text-sm tabular-nums">
                <thead className="bg-white/5 text-zinc-300">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    {(
                      [
                        { key: "air_temp", label: "Air (°C)" },
                        { key: "air_hum", label: "RH (%)" },
                        { key: "light_pct", label: "Light (%)" },
                        { key: "water_ph", label: "pH" },
                        { key: "water_tds", label: "TDS (ppm)" },
                        { key: "water_temp", label: "H2O (°C)" },
                      ] as const
                    ).map((col) => (
                      <th
                        key={col.key}
                        onClick={() => setChartMetric((prev) => (prev === col.key ? null : col.key))}
                        className={`cursor-pointer px-4 py-3 transition hover:bg-white/10 ${
                          chartMetric === col.key ? "bg-white/10 text-white" : ""
                        }`}
                      >
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {historyLoading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-base text-zinc-400">
                        Loading records...
                      </td>
                    </tr>
                  ) : historyRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-base text-zinc-400">
                        No stored records yet for this interval.
                      </td>
                    </tr>
                  ) : (
                    historyRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-2.5 font-mono text-sm">
                          {row.bucket ? new Date(String(row.bucket)).toLocaleString([], { hour12: false }) : "—"}
                        </td>
                        <td className={`px-4 py-2.5 ${chartMetric === "air_temp" ? "bg-white/[0.04]" : ""}`}>{row.air_temp != null ? Number(row.air_temp).toFixed(1) : "--"}</td>
                        <td className={`px-4 py-2.5 ${chartMetric === "air_hum" ? "bg-white/[0.04]" : ""}`}>{row.air_hum != null ? Number(row.air_hum).toFixed(1) : "--"}</td>
                        <td className={`px-4 py-2.5 ${chartMetric === "light_pct" ? "bg-white/[0.04]" : ""}`}>{row.light_pct != null ? Math.round(Number(row.light_pct)) : "--"}</td>
                        <td className={`px-4 py-2.5 ${chartMetric === "water_ph" ? "bg-white/[0.04]" : ""}`}>{row.water_ph != null ? Number(row.water_ph).toFixed(2) : "--"}</td>
                        <td className={`px-4 py-2.5 ${chartMetric === "water_tds" ? "bg-white/[0.04]" : ""}`}>{row.water_tds != null ? Math.round(Number(row.water_tds)) : "--"}</td>
                        <td className={`px-4 py-2.5 ${chartMetric === "water_temp" ? "bg-white/[0.04]" : ""}`}>{row.water_temp != null ? Number(row.water_temp).toFixed(1) : "--"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* View 3: Hardware & Server Setup */}
      {activeView === "setup" && (
        <section className="fixed inset-0 z-25 overflow-y-auto bg-black/80 p-6 pt-12 pr-14 pb-6 pl-36 text-zinc-100 backdrop-blur-md">
          <div className="w-full space-y-6">
            <div>
              <h1 className="font-[family-name:var(--font-ubuntu-mono)] text-3xl font-semibold md:text-4xl">{t.setupTitle}</h1>
              <p className="mt-1 text-base text-zinc-300">
                {t.setupSub}
              </p>
            </div>

            {/* Live Status Chips (DB / USB / MQTT / Modules) */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#18181b]/80 px-4 py-3 backdrop-blur-xl">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-medium text-zinc-200">
                  <span className={`h-2 w-2 rounded-full ${dbReachable ? "bg-emerald-400" : "bg-red-400"}`} />
                  DB {dbReachable ? (dbVersion ? `· ${dbVersion}` : "OK") : "Offline"}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-medium text-zinc-200">
                  <span className={`h-2 w-2 rounded-full ${serialConnected ? "bg-emerald-400" : "bg-zinc-500"}`} />
                  USB {serialConnected ? "Connected" : "Idle"}
                </span>
                {(() => {
                  const mqttOk =
                    mqttState === "ok" ||
                    Object.entries(deviceStatuses).some(([id, st]) => !DEMO_TELEMETRY[id] && st.online);
                  return (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-medium text-zinc-200">
                      <span className={`h-2 w-2 rounded-full ${mqttOk ? "bg-emerald-400" : mqttState === "err" ? "bg-red-400" : "bg-zinc-500"}`} />
                      MQTT {mqttOk ? "Live" : mqttState === "err" ? "Error" : "Idle"}
                    </span>
                  );
                })()}
                <span className="mx-1 h-4 w-px bg-white/10" />
                {(["ads", "rtc", "sd", "dht", "h2o"] as const).map((k) => {
                  const ok = modulesStatus?.[k] === 1;
                  return (
                    <span
                      key={k}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase ${
                        ok
                          ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-300"
                          : "border-white/10 bg-white/[0.03] text-zinc-400"
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-400" : "bg-zinc-600"}`} />
                      {k}
                    </span>
                  );
                })}
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-white/15 bg-zinc-900 p-0.5 text-xs font-sans">
                <button
                  type="button"
                  onClick={() => {
                    if (serverMode === "local") return;
                    if (!window.confirm(t.localConfirm)) return;
                    setServerMode("local");
                    localStorage.setItem("amcs_server_mode", "local");
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    serverMode === "local" ? "bg-white/20 text-white" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {t.modeLocal}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (serverMode === "online") return;
                    if (!window.confirm(t.onlineConfirm)) return;
                    setServerMode("online");
                    localStorage.setItem("amcs_server_mode", "online");
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    serverMode === "online" ? "bg-emerald-500/25 text-emerald-300" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {t.modeOnline}
                </button>
              </div>
            </div>

            {serverMode === "online" ? (
              <div className="space-y-4 rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-6 text-sm text-emerald-100 backdrop-blur-xl">
                <div>
                  <p className="text-base font-semibold text-emerald-300">{t.modeOnline}</p>
                  <p className="mt-1 text-zinc-200">{t.onlineNote}</p>
                </div>
                {(() => {
                  const realDevices = Object.entries(deviceStatuses).filter(([id]) => !DEMO_TELEMETRY[id]);
                  if (realDevices.length === 0) {
                    return (
                      <div className="rounded-lg border border-white/10 bg-black/30 px-4 py-3 text-xs text-zinc-300">
                        0 devices connected to server yet.
                      </div>
                    );
                  }
                  return (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {realDevices.map(([id, st]) => (
                        <div
                          key={id}
                          className="flex items-center justify-between rounded-lg border border-white/10 bg-black/30 px-3.5 py-2.5 text-xs"
                        >
                          <span className="font-mono font-medium text-white">{id}</span>
                          <span className={st.online ? "text-emerald-300" : "text-amber-300"}>
                            {st.online ? "ONLINE" : st.last_seen ? `OFFLINE (${new Date(st.last_seen).toLocaleTimeString([], { hour12: false })})` : "OFFLINE"}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            ) : (
            <>
            <div className="grid items-start gap-4 rounded-xl border border-white/10 bg-[#18181b]/75 p-5 sm:grid-cols-2 backdrop-blur-xl">
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Wi-Fi Network</span>
                <div>
                  <select
                    value={hiddenSsid ? "__HIDDEN__" : cfgSsid}
                    onChange={(e) => {
                      if (e.target.value === "__HIDDEN__") {
                        setHiddenSsid(true);
                      } else {
                        setHiddenSsid(false);
                        setCfgSsid(e.target.value);
                      }
                    }}
                    className={`w-full border border-white/15 bg-zinc-900 px-3.5 py-2 text-sm outline-none ${
                      hiddenSsid ? "rounded-t-lg border-b-white/10" : "rounded-lg"
                    }`}
                  >
                    {scannedNetworks.map((n) => (
                      <option key={n.ssid} value={n.ssid}>
                        {n.ssid} ({n.rssi} dBm)
                      </option>
                    ))}
                    {!scannedNetworks.some((n) => n.ssid === cfgSsid) && cfgSsid && (
                      <option value={cfgSsid}>{cfgSsid}</option>
                    )}
                    <option value="__HIDDEN__">{t.hiddenNetwork}</option>
                  </select>
                  {hiddenSsid && (
                    <input
                      type="text"
                      value={cfgSsid}
                      onChange={(e) => setCfgSsid(e.target.value)}
                      placeholder="Enter hidden SSID..."
                      className="w-full rounded-b-lg border border-t-0 border-white/15 bg-zinc-900/90 px-3.5 py-2 text-sm outline-none"
                    />
                  )}
                </div>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Wi-Fi Password</span>
                <input
                  type="text"
                  value={cfgPass}
                  onChange={(e) => setCfgPass(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-zinc-900 px-3.5 py-2 text-sm outline-none"
                />
              </label>
              {serverMode === "local" ? (
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Server IP / Host (MQTT Broker)</span>
                  <input
                    type="text"
                    value={cfgHost}
                    onChange={(e) => setCfgHost(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-zinc-900 px-3.5 py-2 text-sm outline-none"
                  />
                </label>
              ) : (
                <div className="space-y-1.5 text-sm">
                  <span className="font-medium">{t.modeOnline}</span>
                  <div className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
                    {t.onlineNote}
                  </div>
                </div>
              )}
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Device ID</span>
                <input
                  type="text"
                  value={cfgDeviceId}
                  onChange={(e) => setCfgDeviceId(e.target.value.replace(/\s+/g, "-"))}
                  className="w-full rounded-lg border border-white/15 bg-zinc-900 px-3.5 py-2 text-sm outline-none"
                />
              </label>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
              <button
                type="button"
                onClick={() => setGuideOpen((v) => !v)}
                className="flex w-full items-center justify-between text-left text-base font-semibold text-zinc-100"
              >
                <span>{t.guideTitle}</span>
                <span className="text-sm text-zinc-400">{guideOpen ? "−" : "+"}</span>
              </button>
              {guideOpen && (
                <div className="mt-3 space-y-2.5 border-t border-white/10 pt-3 text-sm text-zinc-300">
                  <div>
                    <p className="font-semibold text-emerald-300">{t.guideOptA}</p>
                    <p className="mt-0.5 text-zinc-300">{t.guideOptADesc}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-sky-300">{t.guideOptB}</p>
                    <p className="mt-0.5 text-zinc-300">{t.guideOptBDesc}</p>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-xl border border-white/10 p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-base font-semibold">1. USB Serial Provisioning Command (No Reflash)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const cleanDevId = (cfgDeviceId || "ESP32-AMCS-01").replace(/\s+/g, "-");
                      const payloadObj =
                        serverMode === "online"
                          ? { cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, device_id: cleanDevId }
                          : { cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, broker: cfgHost, device_id: cleanDevId };
                      const cmd = JSON.stringify(payloadObj);
                      localStorage.setItem("amcs_net_cfg", JSON.stringify({ cfgSsid, cfgPass, cfgHost, cfgDeviceId: cleanDevId }));
                      if (!serialWriterRef.current) {
                        await connectWebSerial();
                      }
                      if (serialWriterRef.current) {
                        await serialWriterRef.current.write(new TextEncoder().encode(`${cmd}\n`));
                        setCfgCopied("flushed");
                        setTimeout(() => setCfgCopied(null), 2500);
                      } else {
                        setCfgCopied("no_serial");
                        setTimeout(() => setCfgCopied(null), 2500);
                      }
                    }}
                    className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-1.5 text-sm font-medium text-sky-200 transition hover:bg-sky-500/25"
                  >
                    {cfgCopied === "flushed"
                      ? t.sentEsp
                      : cfgCopied === "no_serial"
                        ? t.connectSerialFirst
                        : t.sendEsp}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cleanDevId = (cfgDeviceId || "ESP32-AMCS-01").replace(/\s+/g, "-");
                      const payloadObj =
                        serverMode === "online"
                          ? { cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, device_id: cleanDevId }
                          : { cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, broker: cfgHost, device_id: cleanDevId };
                      const cmd = JSON.stringify(payloadObj);
                      localStorage.setItem("amcs_net_cfg", JSON.stringify({ cfgSsid, cfgPass, cfgHost, cfgDeviceId: cleanDevId }));
                      navigator.clipboard.writeText(cmd);
                      setCfgCopied("net");
                      setTimeout(() => setCfgCopied(null), 1500);
                    }}
                    className="rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-300 transition hover:bg-white/10"
                  >
                    {cfgCopied === "net" ? t.copied : t.copy}
                  </button>
                </div>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-black/50 p-3.5 font-mono text-sm">
                {JSON.stringify(
                  serverMode === "online"
                    ? { cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, device_id: (cfgDeviceId || "ESP32-AMCS-01").replace(/\s+/g, "-") }
                    : { cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, broker: cfgHost, device_id: (cfgDeviceId || "ESP32-AMCS-01").replace(/\s+/g, "-") }
                )}
              </pre>
              <pre className="overflow-x-auto rounded-lg border border-white/10 bg-black/60 p-3 font-mono text-xs leading-relaxed text-zinc-300">
                {mqttLog.length > 0
                  ? mqttLog.join("\n")
                  : `DB:${dbReachable ? "OK" : "DISCONNECTED"} · USB:${serialConnected ? "OK" : "-"} · MQTT:${mqttState === "ok" ? "OK" : mqttState === "err" ? "ERR" : "-"} (waiting for Serial ping...)`}
              </pre>
            </div>

            <div className="space-y-3 rounded-xl border border-white/10 p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-base font-semibold">2. Remote Docker Server Launch</span>
                <button
                  type="button"
                  onClick={() => {
                    const cmd = "docker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin --restart always ghcr.io/sapiowo/brin-smartgarden:latest";
                    navigator.clipboard.writeText(cmd);
                    setCfgCopied("docker");
                    setTimeout(() => setCfgCopied(null), 1500);
                  }}
                  className="rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-300 transition hover:bg-white/10"
                >
                  {cfgCopied === "docker" ? t.copied : t.copy}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-black/50 p-3.5 font-mono text-sm">
                docker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin --restart always ghcr.io/sapiowo/brin-smartgarden:latest
              </pre>
            </div>

            <div className="space-y-2 rounded-xl border border-white/10 p-5 text-sm">
              <p className="text-base font-semibold">3. Relay Wiring Verification Checklist</p>
              <ul className="list-inside list-disc space-y-1.5 text-sm text-zinc-300">
                <li><code>COM1–COM3</code> bridged to external battery <code>+</code></li>
                <li><code>NO1–NO3</code> wired to Kamoer pump <code>+</code> leads</li>
                <li><code>NC1–NC3</code> &amp; Channel 4 left unused</li>
                <li>All pump <code>-</code> leads tied directly to external battery <code>-</code> common</li>
              </ul>
            </div>
            </>
            )}
          </div>
        </section>
      )}

      {/* Bottom-Left Penpot Clock & Date (Ubuntu Mono + MuseoModerno — always visible in Twin) */}
      {activeView === "twin" && !updateModalOpen && (
        <div className="pointer-events-none fixed bottom-16 left-14 z-20 select-none text-white drop-shadow">
          <p suppressHydrationWarning className="font-[family-name:var(--font-ubuntu-mono)] text-2xl text-white/90">
            {clockNow
              ? clockNow.toLocaleDateString(lang === "id" ? "id-ID" : "en-US", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })
              : ""}
          </p>
          <p suppressHydrationWarning className="font-[family-name:var(--font-museo)] text-7xl font-normal tracking-tight tabular-nums md:text-8xl">
            <span>{clockNow ? String(clockNow.getHours()).padStart(2, "0") : "--"}</span>
            <span
              className={
                colonVisible
                  ? "opacity-100 transition-none"
                  : "opacity-0 transition-opacity duration-500"
              }
            >
              :
            </span>
            <span>{clockNow ? String(clockNow.getMinutes()).padStart(2, "0") : "--"}</span>
          </p>
        </div>
      )}

      {/* System Version & Docker Upgrade (matches History / Setup full-screen layout) */}
      {updateModalOpen && updateInfo && (
        <section className="fixed inset-0 z-40 overflow-y-auto bg-black/80 p-6 pt-12 pr-14 pb-6 pl-36 text-zinc-100 backdrop-blur-md">
          <div className="w-full space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 pr-24">
              <div>
                <h2 className="font-[family-name:var(--font-ubuntu-mono)] text-3xl font-semibold md:text-4xl">System Version & Docker Upgrade</h2>
                <p className="mt-1 text-base text-zinc-300">
                  Current:{" "}
                  <span className="font-mono text-zinc-100">
                    {updateInfo.current_channel ?? "stable"} (v{updateInfo.current_version})
                  </span>
                  {" · "}
                  Commit: <span className="font-mono text-zinc-100">{updateInfo.current_sha ?? "local"}</span>
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <select
                  value={updateChannel}
                  onChange={(e) => setUpdateChannel(e.target.value as "stable" | "dev")}
                  aria-label="Update Channel"
                  className="rounded-lg border border-white/15 bg-zinc-900 px-3.5 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-400"
                >
                  <option value="stable">Stable (Releases)</option>
                  <option value="dev">Dev (Branch)</option>
                </select>
              </div>
            </div>
            <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-5 text-sm text-zinc-300">
              <p>
                Current:{" "}
                <span className="font-mono text-zinc-200">
                  {updateInfo.current_channel ?? "stable"} (v{updateInfo.current_version})
                </span>
                {" · "}
                Commit: <span className="font-mono text-zinc-200">{updateInfo.current_sha ?? "local"}</span>
              </p>
              {updateChannel === "dev" ? (
                <>
                  <p>
                    Latest <code className="text-zinc-300">dev</code>:{" "}
                    <span className="font-mono text-emerald-400">{updateInfo.latest_sha ?? "—"}</span>
                  </p>
                  {updateInfo.commit_date && (
                    <p className="text-[11px] text-zinc-500">
                      Pushed: {new Date(updateInfo.commit_date).toLocaleString()}
                      {updateInfo.commit_message ? ` · ${updateInfo.commit_message}` : ""}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p>
                    Latest <code className="text-zinc-300">stable</code>:{" "}
                    <span className="font-mono text-emerald-400">{updateInfo.latest_version ?? "—"}</span>{" "}
                    (
                    <a
                      href="https://github.com/SapiOwO/BRIN-SmartGarden/releases"
                      target="_blank"
                      rel="noreferrer"
                      className="underline hover:text-white"
                    >
                      GitHub Releases
                    </a>
                    )
                  </p>
                  {updateInfo.published_at && (
                    <p className="text-[11px] text-zinc-500">
                      Published: {new Date(updateInfo.published_at).toLocaleString()}
                    </p>
                  )}
                  {updateInfo.release_notes && (
                    <pre className="mt-3 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-white/10 bg-black/50 p-3.5 font-sans text-sm leading-relaxed text-zinc-300">
                      {updateInfo.release_notes}
                    </pre>
                  )}
                </>
              )}
            </div>
            <div className="space-y-3 rounded-xl border border-white/10 p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-base font-semibold">Docker Upgrade Command</span>
                <button
                  type="button"
                  onClick={() => {
                    const tag = updateChannel === "dev" ? "dev" : "latest";
                    const name = updateChannel === "dev" ? "smartgarden-twin-dev" : "smartgarden-twin";
                    navigator.clipboard.writeText(
                      [
                        `docker pull ghcr.io/sapiowo/brin-smartgarden:${tag}`,
                        `docker stop ${name}`,
                        `docker rm ${name}`,
                        `docker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name ${name} --restart always ghcr.io/sapiowo/brin-smartgarden:${tag}`,
                      ].join("\n")
                    );
                    setCopiedUpgrade(true);
                    setTimeout(() => setCopiedUpgrade(false), 2000);
                  }}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-300 transition hover:bg-white/10"
                >
                  {copiedUpgrade ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedUpgrade ? "Copied" : "Copy"}</span>
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-black/50 p-3.5 font-mono text-sm leading-relaxed text-zinc-200">
                {updateChannel === "dev"
                  ? `docker pull ghcr.io/sapiowo/brin-smartgarden:dev\ndocker stop smartgarden-twin-dev\ndocker rm smartgarden-twin-dev\ndocker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin-dev --restart always ghcr.io/sapiowo/brin-smartgarden:dev`
                  : `docker pull ghcr.io/sapiowo/brin-smartgarden:latest\ndocker stop smartgarden-twin\ndocker rm smartgarden-twin\ndocker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin --restart always ghcr.io/sapiowo/brin-smartgarden:latest`}
              </pre>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
