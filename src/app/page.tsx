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
  Mail,
  RefreshCw,
  Usb,
  Wifi,
  Wrench,
  X,
} from "lucide-react";
import SceneViewer from "@/components/SceneViewer";

const DEFAULT_ZOOM = 0.32;

const COPY = {
  en: {
    live: "LIVE",
    awaiting: "AWAITING",
    health: "Health",
    twin: "Twin",
    history: "History",
    setup: "Setup",
    actuators: "Actuators",
    serial: "Serial",
    serialOn: "Serial (On)",
    ws: "Wi-Fi / WS",
    wsOn: "Wi-Fi / WS (On)",
    historyTitle: "Historical Telemetry & Logs",
    historySub: "Stored PostgreSQL / TimescaleDB records",
    pauseLog: "Pause Logging",
    resumeLog: "Logging Paused (Resume)",
    exportCsv: "Export CSV",
    setupTitle: "Hardware & Server Setup",
    setupSub: "Configure ESP32 Wi-Fi / MQTT credentials over USB Serial or launch Docker.",
    sendEsp: "Send to ESP32 (USB)",
    sentEsp: "Sent to ESP32 NVS!",
    connectSerialFirst: "Connect Serial First",
    syncSd: "Sync SD Logs",
    syncingSd: "Syncing SD...",
    syncedSd: "Synced",
    modules: "Modules",
    guideTitle: "How to Connect (USB Serial vs. Wi-Fi / Server)",
    guideOptA: "Option A — USB Serial (Direct Laptop / Field Sync)",
    guideOptADesc: "Plug USB cable -> click Serial -> enter Wi-Fi & Server IP -> click Send to ESP32 (USB) -> click Sync SD Logs anytime to pull offline microSD records into PostgreSQL.",
    guideOptB: "Option B — Wi-Fi / MQTT (24/7 Autonomous Mode)",
    guideOptBDesc: "Run the Docker server (smartgarden-twin) on any lab PC/server -> enter that PC's IP in Server IP / Host once via USB -> ESP32 streams automatically over Wi-Fi and buffers to microSD whenever Wi-Fi drops.",
    copy: "Copy",
    copied: "Copied",
  },
  id: {
    live: "AKTIF",
    awaiting: "MENUNGGU",
    health: "Sehat",
    twin: "3D",
    history: "Riwayat",
    setup: "Atur",
    actuators: "Pompa",
    serial: "Serial",
    serialOn: "Serial (Aktif)",
    ws: "Wi-Fi / WS",
    wsOn: "Wi-Fi / WS (Aktif)",
    historyTitle: "Riwayat Telemetri & Log",
    historySub: "Data tersimpan di PostgreSQL / TimescaleDB",
    pauseLog: "Jeda Rekam",
    resumeLog: "Rekam Dijeda (Lanjut)",
    exportCsv: "Unduh CSV",
    setupTitle: "Pengaturan Alat & Server",
    setupSub: "Atur Wi-Fi / MQTT ESP32 lewat USB Serial atau jalankan server Docker.",
    sendEsp: "Kirim ke ESP32 (USB)",
    sentEsp: "Terkirim ke ESP32!",
    connectSerialFirst: "Hubungkan Serial Dulu",
    syncSd: "Sinkronisasi SD",
    syncingSd: "Menyinkronkan SD...",
    syncedSd: "Tersinkron",
    modules: "Modul",
    guideTitle: "Cara Menghubungkan (USB Serial vs. Wi-Fi / Server)",
    guideOptA: "Opsi A — USB Serial (Langsung Laptop / Sinkronisasi Lapangan)",
    guideOptADesc: "Colok kabel USB -> klik Serial -> isi Wi-Fi & IP Server -> klik Kirim ke ESP32 (USB) -> klik Sinkronisasi SD kapan saja untuk menarik log microSD ke PostgreSQL.",
    guideOptB: "Opsi B — Wi-Fi / MQTT (Mode Otomatis 24/7)",
    guideOptBDesc: "Jalankan server Docker (smartgarden-twin) di PC/server lab -> isi IP PC tersebut di Server IP / Host sekali lewat USB -> ESP32 mengirim data otomatis via Wi-Fi dan menyimpan ke microSD saat Wi-Fi terputus.",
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
  useEffect(() => {
    queueMicrotask(() => setClockNow(new Date()));
    const id = setInterval(() => setClockNow(new Date()), 30000);
    const blink = setInterval(() => setColonVisible((v) => !v), 1000);
    return () => {
      clearInterval(id);
      clearInterval(blink);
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
  const [hudVisible, setHudVisible] = useState<boolean>(true);
  const [telemetryOpen, setTelemetryOpen] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(DEFAULT_ZOOM);
  const [growthStage] = useState<number>(1);
  const [activeView, setActiveView] = useState<"twin" | "history" | "setup">("twin");
  const [historyBucket, setHistoryBucket] = useState<"5m" | "10m" | "15m" | "30m" | "1h" | "1d" | "1w" | "1mo">("5m");
  const lastDbIngestRef = useRef<number>(0);
  const [historyRows, setHistoryRows] = useState<Array<Record<string, unknown>>>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [cfgSsid, setCfgSsid] = useState<string>("YOUR_WIFI_SSID");
  const [cfgPass, setCfgPass] = useState<string>("YOUR_WIFI_PASSWORD");
  const [cfgHost, setCfgHost] = useState<string>("192.168.1.100");
  const [cfgDeviceId, setCfgDeviceId] = useState<string>("ESP32-AMCS-01");
  const [activeDeviceId, setActiveDeviceId] = useState<string>("ESP32-AMCS-01");
  const [knownDevices, setKnownDevices] = useState<string[]>(["ESP32-AMCS-01"]);
  const [wsFeedback, setWsFeedback] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState<boolean>(false);
  const [cfgCopied, setCfgCopied] = useState<string | null>(null);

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
  const sdSyncingRef = useRef<boolean>(false);
  const [hasSignal, setHasSignal] = useState<boolean>(false);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [serialConnected, setSerialConnected] = useState<boolean>(false);
  const [loggingEnabled, setLoggingEnabled] = useState<boolean>(true);
  const loggingEnabledRef = useRef<boolean>(true);
  useEffect(() => {
    queueMicrotask(() => {
      if (localStorage.getItem("amcs_db_logging") === "false") {
        setLoggingEnabled(false);
      }
    });
  }, []);
  useEffect(() => {
    loggingEnabledRef.current = loggingEnabled;
  }, [loggingEnabled]);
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


  useEffect(() => {
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
    fetch(`${apiBase}/api/telemetry/latest?device_id=ESP32-AMCS-01`)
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
  }, []);

  useEffect(() => {
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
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
  }, [updateChannel]);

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
            if (data && typeof data === "object" && data.ack === "DUMP_SD") {
              sdSyncingRef.current = false;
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
              setHasSignal(true);
              if (sdSyncingRef.current || (loggingEnabledRef.current && Date.now() - lastDbIngestRef.current >= 60000)) {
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
    setSdSyncStatus(t.syncingSd);
    await serialWriterRef.current.write(new TextEncoder().encode('{"cmd":"DUMP_SD"}\n'));
  };

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

  useEffect(() => {
    if (activeView !== "history") return;
    let cancelled = false;
    fetch(`${apiBase}/api/telemetry/history?device_id=ESP32-AMCS-01&bucket=${historyBucket}&limit=100`)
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
  }, [activeView, historyBucket]);

  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-[#87CEEB]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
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

      {/* Top-right Penpot pill bars + 64x64px HUD toggle */}
      <div className="fixed top-16 right-14 z-20 flex items-center gap-4">
        <div
          className={`flex h-16 items-center gap-2 rounded-full border border-white/15 bg-black/65 p-2 text-zinc-200 shadow-xl backdrop-blur-md transition-opacity duration-1000 ${
            hudVisible ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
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
          <button
            type="button"
            onClick={connectWebSocket}
            className={`flex h-12 items-center gap-2 rounded-full px-4 text-xs font-medium transition ${
              wsConnected
                ? "bg-emerald-500/25 text-emerald-300"
                : "text-zinc-200 hover:bg-white/10"
            }`}
          >
            <Wifi className="h-5 w-5" />
            <span>{wsConnected ? t.wsOn : t.ws}</span>
          </button>
          <button
            type="button"
            onClick={() => setHudVisible((v) => !v)}
            title={hudVisible ? "Hide HUD" : "Show HUD"}
            className="flex h-12 w-12 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10"
          >
            {hudVisible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </div>

        <div
          className={`flex h-16 items-center gap-2 rounded-full border border-white/15 bg-black/65 p-2 text-zinc-200 shadow-xl backdrop-blur-md transition-opacity duration-1000 ${
            hudVisible ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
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

            <button
              type="button"
              onClick={() => setAutoRotate((prev) => !prev)}
              title="Toggle Auto-Rotate"
              className={`flex h-12 w-12 items-center justify-center rounded-full transition ${
                autoRotate
                  ? "bg-white/20 text-white"
                  : "text-zinc-200 hover:bg-white/10"
              }`}
            >
              <RefreshCw className={`h-5 w-5 ${autoRotate ? "animate-spin" : ""}`} />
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

        <button
          type="button"
          onClick={() => setUpdateModalOpen(true)}
          title="System Version & Update Check"
          className={`relative flex h-16 w-16 items-center justify-center rounded-full border border-white/15 bg-black/65 text-zinc-200 shadow-xl backdrop-blur-md transition-all duration-1000 hover:border-white/30 hover:bg-black/80 ${
            hudVisible ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          <Mail className="h-5 w-5" />
          {updateInfo?.update_available && (
            <span className="absolute top-2.5 right-2.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              1
            </span>
          )}
        </button>
      </div>

      {/* WebSocket / Connection Feedback Toast */}
      {hudVisible && wsFeedback && (
        <div className="fixed top-36 right-14 z-30 rounded-full border border-white/15 bg-black/75 px-4 py-1.5 text-xs text-zinc-100 shadow-lg backdrop-blur-md">
          {wsFeedback}
        </div>
      )}

      {/* Collapsible Telemetry & Actuator HUD (anchored below top-right pill bar) */}
      {hudVisible && telemetryOpen && (
        <aside className="fixed top-36 right-14 z-20 w-72 rounded-2xl border border-white/15 bg-black/65 p-3.5 text-xs text-zinc-100 shadow-2xl backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-semibold tracking-wide uppercase">
              {hasSignal ? t.live : t.awaiting}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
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

          <div className="mb-2.5">
            <select
              value={activeDeviceId}
              onChange={(e) => setActiveDeviceId(e.target.value)}
              aria-label="Active Device"
              className="w-full rounded-xl border border-white/15 bg-black/50 px-2.5 py-1 text-[11px] font-mono text-zinc-100 outline-none"
            >
              {Array.from(new Set([...knownDevices, cfgDeviceId || "ESP32-AMCS-01"])).map((id) => (
                <option key={id} value={id} className="bg-zinc-900">
                  {id}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
            <div className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5">
              Air: {telemetry.air_temp !== null ? `${telemetry.air_temp}°C` : "--"}
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5">
              RH: {telemetry.air_hum !== null ? `${telemetry.air_hum}%` : "--"}
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5">
              Light: {telemetry.light_pct !== null ? `${telemetry.light_pct}%` : "--"}
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5">
              H2O: {telemetry.water_temp !== null ? `${telemetry.water_temp}°C` : "--"}
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5">
              pH: {telemetry.water_ph !== null ? telemetry.water_ph.toFixed(2) : "--"}
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5">
              TDS: {telemetry.water_tds !== null ? `${telemetry.water_tds} ppm` : "--"}
            </div>
          </div>

          {/* Actuator Status */}
          <div className="mt-3 border-t border-white/10 pt-2.5">
            <div className="mb-1.5 text-[11px] font-medium">{t.actuators}</div>
            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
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
                          : "border-white/10 bg-white/5 text-zinc-400"
                      }`}
                    >
                      {k}: {ok ? "OK" : "NO"}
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
        <section className="fixed inset-0 z-25 overflow-y-auto bg-black/80 p-6 pt-36 pr-14 pb-10 pl-36 text-zinc-100 backdrop-blur-md">
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-[family-name:var(--font-ubuntu-mono)] text-3xl font-semibold md:text-4xl">{t.historyTitle}</h1>
                <p className="mt-1 text-base text-zinc-300">
                  {t.historySub} ({cfgDeviceId || "ESP32-AMCS-01"})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={historyBucket}
                  onChange={(e) => setHistoryBucket(e.target.value as "5m" | "10m" | "15m" | "30m" | "1h" | "1d" | "1w" | "1mo")}
                  aria-label="Aggregation Interval"
                  className="rounded-lg border border-white/15 bg-zinc-900 px-3.5 py-2 text-sm font-medium text-zinc-100 outline-none"
                >
                  <option value="5m">Every 5 Minutes</option>
                  <option value="10m">Every 10 Minutes</option>
                  <option value="15m">Every 15 Minutes</option>
                  <option value="30m">Every 30 Minutes</option>
                  <option value="1h">Every 1 Hour</option>
                  <option value="1d">Every 1 Day</option>
                  <option value="1w">Every 1 Week</option>
                  <option value="1mo">Every 1 Month</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (loggingEnabled) {
                      if (!window.confirm("Are you sure you want to pause database logging?")) return;
                      setLoggingEnabled(false);
                      localStorage.setItem("amcs_db_logging", "false");
                    } else {
                      setLoggingEnabled(true);
                      localStorage.setItem("amcs_db_logging", "true");
                    }
                  }}
                  className={`rounded-lg border px-3.5 py-2 text-sm font-medium transition ${
                    loggingEnabled
                      ? "border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
                      : "border-amber-400/40 bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {loggingEnabled ? t.pauseLog : t.resumeLog}
                </button>
                <button
                  type="button"
                  onClick={triggerSdSync}
                  className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2 text-sm font-medium text-emerald-200 transition hover:bg-emerald-500/25"
                >
                  {sdSyncStatus ?? t.syncSd}
                </button>
                <a
                  href={`${apiBase}/api/telemetry/export.csv?device_id=ESP32-AMCS-01&bucket=${historyBucket}&limit=500`}
                  className="flex items-center gap-2 rounded-lg border border-white/15 bg-white px-4 py-2 text-sm font-medium text-zinc-900 transition hover:bg-zinc-200"
                >
                  <Download className="h-4 w-4" />
                  <span>{t.exportCsv}</span>
                </a>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full text-left text-sm tabular-nums">
                <thead className="bg-white/5 text-zinc-300">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Air (°C)</th>
                    <th className="px-4 py-3">RH (%)</th>
                    <th className="px-4 py-3">Light (%)</th>
                    <th className="px-4 py-3">pH</th>
                    <th className="px-4 py-3">TDS (ppm)</th>
                    <th className="px-4 py-3">H2O (°C)</th>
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
                          {row.bucket ? new Date(String(row.bucket)).toLocaleString() : "—"}
                        </td>
                        <td className="px-4 py-2.5">{row.air_temp != null ? Number(row.air_temp).toFixed(1) : "--"}</td>
                        <td className="px-4 py-2.5">{row.air_hum != null ? Number(row.air_hum).toFixed(1) : "--"}</td>
                        <td className="px-4 py-2.5">{row.light_pct != null ? Math.round(Number(row.light_pct)) : "--"}</td>
                        <td className="px-4 py-2.5">{row.water_ph != null ? Number(row.water_ph).toFixed(2) : "--"}</td>
                        <td className="px-4 py-2.5">{row.water_tds != null ? Math.round(Number(row.water_tds)) : "--"}</td>
                        <td className="px-4 py-2.5">{row.water_temp != null ? Number(row.water_temp).toFixed(1) : "--"}</td>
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
        <section className="fixed inset-0 z-25 overflow-y-auto bg-black/80 p-6 pt-36 pr-14 pb-10 pl-36 text-zinc-100 backdrop-blur-md">
          <div className="mx-auto max-w-4xl space-y-6">
            <div>
              <h1 className="font-[family-name:var(--font-ubuntu-mono)] text-3xl font-semibold md:text-4xl">{t.setupTitle}</h1>
              <p className="mt-1 text-base text-zinc-300">
                {t.setupSub}
              </p>
            </div>

            <div className="grid gap-4 rounded-xl border border-white/10 bg-white/5 p-5 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Wi-Fi SSID</span>
                <input
                  type="text"
                  value={cfgSsid}
                  onChange={(e) => setCfgSsid(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-zinc-900 px-3.5 py-2 text-sm outline-none"
                />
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
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Server IP / Host (MQTT Broker)</span>
                <input
                  type="text"
                  value={cfgHost}
                  onChange={(e) => setCfgHost(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-zinc-900 px-3.5 py-2 text-sm outline-none"
                />
              </label>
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
                    onClick={triggerSdSync}
                    className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-1.5 text-sm font-medium text-emerald-200 transition hover:bg-emerald-500/25"
                  >
                    {sdSyncStatus ?? t.syncSd}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const cleanDevId = (cfgDeviceId || "ESP32-AMCS-01").replace(/\s+/g, "-");
                      const cmd = JSON.stringify({ cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, broker: cfgHost, device_id: cleanDevId });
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
                      const cmd = JSON.stringify({ cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, broker: cfgHost, device_id: cleanDevId });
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
                {JSON.stringify({ cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, broker: cfgHost, device_id: (cfgDeviceId || "ESP32-AMCS-01").replace(/\s+/g, "-") })}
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
          </div>
        </section>
      )}

      {/* Bottom-Left Penpot Clock & Date (Ubuntu Mono + MuseoModerno — always visible) */}
      {activeView === "twin" && (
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

      {/* Update Guide Modal */}
      {updateModalOpen && updateInfo && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-none border border-white/15 bg-zinc-950 p-5 text-zinc-200 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">System Version & Docker Upgrade</h2>
              <div className="flex items-center gap-2">
                <select
                  value={updateChannel}
                  onChange={(e) => setUpdateChannel(e.target.value as "stable" | "dev")}
                  aria-label="Update Channel"
                  className="rounded-none border border-white/15 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 outline-none focus:border-emerald-400"
                >
                  <option value="stable">Stable (Releases)</option>
                  <option value="dev">Dev (Branch)</option>
                </select>
                <button
                  type="button"
                  onClick={() => setUpdateModalOpen(false)}
                  className="rounded-none p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="mb-3 space-y-1.5 text-xs text-zinc-400">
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
                    <pre className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap rounded-none border border-white/10 bg-black/40 p-2.5 font-sans text-[11px] leading-relaxed text-zinc-300">
                      {updateInfo.release_notes}
                    </pre>
                  )}
                </>
              )}
            </div>
            <div className="relative rounded-none border border-white/10 bg-black/60 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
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
                className="absolute top-2 right-2 flex items-center gap-1 rounded-none bg-white/10 px-2 py-1 text-[10px] hover:bg-white/20"
              >
                {copiedUpgrade ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{copiedUpgrade ? "Copied" : "Copy"}</span>
              </button>
              <pre className="overflow-x-auto pr-14">
                {updateChannel === "dev"
                  ? `docker pull ghcr.io/sapiowo/brin-smartgarden:dev\ndocker stop smartgarden-twin-dev\ndocker rm smartgarden-twin-dev\ndocker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin-dev --restart always ghcr.io/sapiowo/brin-smartgarden:dev`
                  : `docker pull ghcr.io/sapiowo/brin-smartgarden:latest\ndocker stop smartgarden-twin\ndocker rm smartgarden-twin\ndocker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin --restart always ghcr.io/sapiowo/brin-smartgarden:latest`}
              </pre>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
