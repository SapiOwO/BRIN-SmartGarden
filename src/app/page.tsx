"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowUpCircle,
  Box,
  Check,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Moon,
  OctagonAlert,
  RefreshCw,
  RotateCcw,
  Sun,
  Upload,
  Usb,
  Wifi,
  Wrench,
  X,
} from "lucide-react";
import SceneViewer, { type BackgroundTheme } from "@/components/SceneViewer";

const DEFAULT_ZOOM = 0.32;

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
  const [theme, setTheme] = useState<BackgroundTheme>("light");
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [hudVisible, setHudVisible] = useState<boolean>(true);
  const [telemetryOpen, setTelemetryOpen] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(DEFAULT_ZOOM);
  const [growthStage] = useState<number>(1);
  const [activeView, setActiveView] = useState<"twin" | "history" | "setup">("twin");
  const [historyBucket, setHistoryBucket] = useState<"raw" | "1m" | "5m" | "1h" | "1d">("5m");
  const [historyRows, setHistoryRows] = useState<Array<Record<string, unknown>>>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [cfgSsid, setCfgSsid] = useState<string>("YOUR_WIFI_SSID");
  const [cfgPass, setCfgPass] = useState<string>("YOUR_WIFI_PASSWORD");
  const [cfgHost, setCfgHost] = useState<string>("192.168.1.100");
  const [cfgDeviceId, setCfgDeviceId] = useState<string>("ESP32-AMCS-01");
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
  const [hasSignal, setHasSignal] = useState<boolean>(false);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [pulseMs, setPulseMs] = useState<number>(3000);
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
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

  const writeSerialCommand = async (command: Record<string, unknown>) => {
    if (!serialWriterRef.current) return;
    try {
      const encoded = new TextEncoder().encode(JSON.stringify(command) + "\n");
      await serialWriterRef.current.write(encoded);
    } catch {
      // Ignore serial write errors
    }
  };

  const dispatchPump = async (target: "pump_1" | "pump_2" | "pump_3", duration: number) => {
    // Firmware wire format: {"cmd":"PUMP","channel":1,"duration_ms":3000} (0 stops the channel)
    const channel = Number(target.split("_")[1]);
    await writeSerialCommand({ cmd: "PUMP", channel, duration_ms: duration });
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
    try {
      const res = await fetch(`${apiBase}/api/actuators/pump`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: "ESP32-AMCS-01", target, duration }),
      });
      setActionStatus(res.ok ? `Dispatched ${target} (${duration / 1000}s)` : `Rejected (${res.status})`);
    } catch {
      setActionStatus(serialConnected ? `Sent ${target} via Serial` : "Backend offline");
    }
    setTimeout(() => setActionStatus(null), 2500);
  };

  const stopAllPumps = async () => {
    await writeSerialCommand({ cmd: "STOP_ALL" });
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
    try {
      await fetch(`${apiBase}/api/actuators/stop-all`, { method: "POST" });
      setActionStatus("STOP ALL dispatched");
    } catch {
      setActionStatus(serialConnected ? "STOP ALL sent via Serial" : "Backend offline");
    }
    setTimeout(() => setActionStatus(null), 2500);
  };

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
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => {
      wsRef.current = null;
      setWsConnected(false);
    };
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        setTelemetry((prev) => mergeTelemetry(prev, data));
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
            if (data && typeof data === "object" && !("ack" in data)) {
              const merged = mergeTelemetry(EMPTY_TELEMETRY, data);
              setTelemetry((prev) => mergeTelemetry(prev, data));
              setHasSignal(true);
              if (loggingEnabledRef.current) {
                fetch(`${apiBase}/api/telemetry/ingest`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ device_id: cfgDeviceId || "ESP32-AMCS-01", ...merged }),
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

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadFile(file);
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

  const isLight = theme === "light";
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
      className={`relative h-screen w-screen overflow-hidden transition-colors duration-300 ${
        isLight ? "bg-[#f4f4f5]" : "bg-[#090b0f]"
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Minimalist 52px Left Icon Sidebar */}
      {hudVisible && (
        <nav
          aria-label="Workspace Views"
          className={`fixed top-0 left-0 z-30 flex w-[52px] flex-col items-center gap-2 bg-transparent py-3 ${
            isLight ? "text-zinc-700" : "text-zinc-300"
          }`}
        >
          {(
            [
              { id: "twin", label: "3D Digital Twin", icon: Box },
              { id: "history", label: "Historical Telemetry & Logs", icon: Database },
              { id: "setup", label: "Hardware & Server Setup", icon: Wrench },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                title={item.label}
                aria-label={item.label}
                className={`flex h-9 w-9 items-center justify-center rounded-none border transition ${
                  active
                    ? isLight
                      ? "border-emerald-600/40 bg-emerald-500/15 text-emerald-800"
                      : "border-emerald-400/40 bg-emerald-500/20 text-emerald-300"
                    : isLight
                      ? "border-transparent hover:bg-zinc-900/5"
                      : "border-transparent hover:bg-white/10"
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}
        </nav>
      )}

      {/* Full-screen 3D Viewport */}
      <div className="h-full w-full">
        <SceneViewer
          modelUrl={modelUrl}
          theme={theme}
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

      {/* Top-right minimalist toolbar + HUD toggle */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
        {hudVisible && (
          <div
            className={`flex items-center gap-1 rounded-none border p-1 shadow-xl backdrop-blur-md ${
              isLight
                ? "border-black/10 bg-white/75 text-zinc-700"
                : "border-white/10 bg-zinc-950/65 text-zinc-300"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".glb,.gltf"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Load .GLB / .GLTF"
              className={`flex items-center gap-1.5 rounded-none px-2.5 py-1.5 text-xs font-medium transition ${
                isLight
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>.GLB</span>
            </button>

            <button
              type="button"
              onClick={() => setTelemetryOpen((v) => !v)}
              title="Toggle Telemetry HUD"
              className={`flex h-7 w-7 items-center justify-center rounded-none transition ${
                telemetryOpen
                  ? isLight
                    ? "bg-black/10 text-zinc-950"
                    : "bg-white/15 text-white"
                  : isLight
                    ? "hover:bg-black/5 hover:text-zinc-950"
                    : "hover:bg-white/10 hover:text-white"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setTheme(isLight ? "dark" : "light")}
              title={isLight ? "Switch to Dark" : "Switch to Light"}
              className={`flex h-7 w-7 items-center justify-center rounded-none transition ${
                isLight
                  ? "hover:bg-black/5 hover:text-zinc-950"
                  : "hover:bg-white/10 hover:text-white"
              }`}
            >
              {isLight ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setAutoRotate((prev) => !prev)}
              title="Toggle Auto-Rotate"
              className={`flex h-7 w-7 items-center justify-center rounded-none transition ${
                autoRotate
                  ? isLight
                    ? "bg-black/10 text-zinc-950"
                    : "bg-white/15 text-white"
                  : isLight
                    ? "hover:bg-black/5 hover:text-zinc-950"
                    : "hover:bg-white/10 hover:text-white"
              }`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${autoRotate ? "animate-spin" : ""}`} />
            </button>

            {updateInfo && (
              <button
                type="button"
                onClick={() => setUpdateModalOpen(true)}
                title="System Version & Update Check"
                className={`flex items-center gap-1 rounded-none px-2 py-1 text-[11px] font-medium transition ${
                  updateInfo.update_available
                    ? isLight
                      ? "bg-amber-500/20 text-amber-800 hover:bg-amber-500/30"
                      : "bg-amber-500/25 text-amber-300 hover:bg-amber-500/35"
                    : isLight
                      ? "bg-black/5 text-zinc-600 hover:bg-black/10"
                      : "bg-white/5 text-zinc-400 hover:bg-white/10"
                }`}
              >
                {updateInfo.update_available && <ArrowUpCircle className="h-3 w-3" />}
                <span>
                  {updateInfo.update_available
                    ? `Update (${updateChannel === "dev" ? updateInfo.latest_sha : updateInfo.latest_version})`
                    : updateChannel === "dev"
                      ? `dev@${updateInfo.current_sha ?? "local"}`
                      : `v${updateInfo.current_version}`}
                </span>
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setHudVisible((v) => !v)}
          title={hudVisible ? "Hide HUD" : "Show HUD"}
          className={`flex h-9 w-9 items-center justify-center rounded-none border backdrop-blur-md transition ${
            isLight
              ? "border-black/10 bg-white/75 text-zinc-700 hover:border-black/20 hover:text-zinc-950"
              : "border-white/10 bg-zinc-950/65 text-zinc-300 hover:border-white/20 hover:text-white"
          }`}
        >
          {hudVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>

      {/* Collapsible Telemetry & Actuator HUD (top-left) */}
      {hudVisible && telemetryOpen && (
        <aside
          className={`absolute top-4 left-16 z-20 w-72 rounded-none border p-3.5 text-xs shadow-2xl backdrop-blur-md ${
            isLight
              ? "border-black/10 bg-white/80 text-zinc-800"
              : "border-white/10 bg-zinc-950/75 text-zinc-200"
          }`}
        >
          <div className="mb-2.5 flex items-center justify-between">
            <span className="font-semibold tracking-wide uppercase">
              {hasSignal ? "Live Telemetry" : "Awaiting Signal"}
            </span>
            <span
              className={`rounded-none px-2 py-0.5 text-[10px] font-semibold ${
                healthScore >= 80
                  ? isLight
                    ? "bg-emerald-500/15 text-emerald-800"
                    : "bg-emerald-500/20 text-emerald-400"
                  : healthScore >= 50
                    ? isLight
                      ? "bg-amber-500/15 text-amber-800"
                      : "bg-amber-500/20 text-amber-400"
                    : isLight
                      ? "bg-red-500/15 text-red-700"
                      : "bg-red-500/20 text-red-400"
              }`}
            >
              Health {healthScore}%
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
            <div className={`rounded-none border px-2.5 py-1.5 ${isLight ? "border-zinc-900/10 bg-white text-zinc-900" : "border-white/10 bg-white/5"}`}>
              Air: {telemetry.air_temp !== null ? `${telemetry.air_temp}°C` : "--"}
            </div>
            <div className={`rounded-none border px-2.5 py-1.5 ${isLight ? "border-zinc-900/10 bg-white text-zinc-900" : "border-white/10 bg-white/5"}`}>
              RH: {telemetry.air_hum !== null ? `${telemetry.air_hum}%` : "--"}
            </div>
            <div className={`rounded-none border px-2.5 py-1.5 ${isLight ? "border-zinc-900/10 bg-white text-zinc-900" : "border-white/10 bg-white/5"}`}>
              Light: {telemetry.light_pct !== null ? `${telemetry.light_pct}%` : "--"}
            </div>
            <div className={`rounded-none border px-2.5 py-1.5 ${isLight ? "border-zinc-900/10 bg-white text-zinc-900" : "border-white/10 bg-white/5"}`}>
              H2O: {telemetry.water_temp !== null ? `${telemetry.water_temp}°C` : "--"}
            </div>
            <div className={`rounded-none border px-2.5 py-1.5 ${isLight ? "border-zinc-900/10 bg-white text-zinc-900" : "border-white/10 bg-white/5"}`}>
              pH: {telemetry.water_ph !== null ? telemetry.water_ph.toFixed(2) : "--"}
            </div>
            <div className={`rounded-none border px-2.5 py-1.5 ${isLight ? "border-zinc-900/10 bg-white text-zinc-900" : "border-white/10 bg-white/5"}`}>
              TDS: {telemetry.water_tds !== null ? `${telemetry.water_tds} ppm` : "--"}
            </div>
          </div>

          {/* Actuator Status */}
          <div className={`mt-3 border-t pt-2.5 ${isLight ? "border-zinc-900/10" : "border-white/10"}`}>
            <div className="mb-1.5 text-[11px] font-medium">Actuators</div>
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
                  className={`rounded-none border py-1 text-center font-medium ${
                    p.active
                      ? isLight
                        ? "border-emerald-600/40 bg-emerald-500/15 text-emerald-800"
                        : "border-emerald-400/50 bg-emerald-500/25 text-emerald-300"
                      : isLight
                        ? "border-zinc-900/10 bg-white text-zinc-800"
                        : "border-white/10 bg-white/5 text-zinc-200"
                  }`}
                >
                  {p.label}
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3 flex gap-1.5">
            <button
              type="button"
              onClick={connectWebSerial}
              className={`flex flex-1 items-center justify-center gap-1 rounded-none border py-1.5 text-[11px] font-medium transition ${
                serialConnected
                  ? isLight
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-white/40 bg-white/20 text-white"
                  : isLight
                    ? "border-zinc-900/15 bg-white text-zinc-800 hover:bg-zinc-900/5"
                    : "border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
              }`}
            >
              <Usb className="h-3 w-3" />
              <span>{serialConnected ? "Serial (On)" : "Serial"}</span>
            </button>
            <button
              type="button"
              onClick={connectWebSocket}
              className={`flex flex-1 items-center justify-center gap-1 rounded-none border py-1.5 text-[11px] font-medium transition ${
                wsConnected
                  ? isLight
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-white/40 bg-white/20 text-white"
                  : isLight
                    ? "border-zinc-900/15 bg-white text-zinc-800 hover:bg-zinc-900/5"
                    : "border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
              }`}
            >
              <Wifi className="h-3 w-3" />
              <span>{wsConnected ? "Wi-Fi / WS (On)" : "Wi-Fi / WS"}</span>
            </button>
          </div>
          {(serialConnected || wsConnected) && (
            <p className={`mt-1.5 text-center text-[10px] ${isLight ? "text-zinc-600" : "text-zinc-400"}`}>
              {serialConnected && wsConnected
                ? "Connected: Serial + WS"
                : serialConnected
                  ? "Connected via USB Serial"
                  : "Connected via WebSocket"}
            </p>
          )}
        </aside>
      )}

      {/* Left-edge vertical line slider (Zoom In / Out) + minimal icon-only reset */}
      {hudVisible && activeView === "twin" && (
        <div className="absolute top-1/2 left-4 z-20 flex -translate-y-1/2 flex-col items-center gap-3">
          <div
            className="group relative flex h-44 w-6 items-center justify-center"
            title="Zoom"
          >
            <div
              className={`pointer-events-none relative h-full w-[2px] rounded-none transition-all duration-200 group-hover:w-1.5 ${
                isLight
                  ? "bg-black/20 group-hover:bg-black/40"
                  : "bg-white/20 group-hover:bg-white/40"
              }`}
            >
              <div
                className={`absolute left-1/2 h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-none transition-transform duration-150 group-hover:scale-125 ${
                  isLight ? "bg-zinc-900" : "bg-white"
                }`}
                style={{ bottom: `${(1 - zoom) * 100}%` }}
              />
            </div>
            <input
              type="range"
              aria-label="Camera zoom"
              min={0}
              max={1}
              step={0.01}
              value={1 - zoom}
              onChange={(e) => setZoom(1 - parseFloat(e.target.value))}
              className="absolute h-44 w-6 cursor-ns-resize opacity-0"
              style={{ writingMode: "vertical-lr", direction: "rtl" }}
            />
          </div>

          <button
            type="button"
            onClick={() => setZoom(DEFAULT_ZOOM)}
            title="Reset zoom"
            className={`transition ${
              isLight
                ? "text-zinc-500 hover:text-zinc-950"
                : "text-zinc-500 hover:text-white"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {/* View 2: Historical Telemetry & Logs */}
      {activeView === "history" && (
        <section
          className={`fixed inset-0 z-25 overflow-y-auto p-6 pl-16 backdrop-blur-md ${
            isLight ? "bg-white/90 text-zinc-900" : "bg-zinc-950/90 text-zinc-100"
          }`}
        >
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-base font-semibold">Historical Telemetry & Logs</h1>
                <p className={`text-xs ${isLight ? "text-zinc-600" : "text-zinc-400"}`}>
                  Stored PostgreSQL / TimescaleDB records for ESP32-AMCS-01
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={historyBucket}
                  onChange={(e) => setHistoryBucket(e.target.value as "raw" | "1m" | "5m" | "1h" | "1d")}
                  aria-label="Aggregation Interval"
                  className={`rounded-none border px-2.5 py-1 text-xs font-medium outline-none ${
                    isLight
                      ? "border-zinc-900/15 bg-white text-zinc-900"
                      : "border-white/15 bg-zinc-900 text-zinc-100"
                  }`}
                >
                  <option value="raw">Seconds (Raw)</option>
                  <option value="1m">Every 1 Minute</option>
                  <option value="5m">Every 5 Minutes</option>
                  <option value="1h">Every 1 Hour</option>
                  <option value="1d">Every 1 Day</option>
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
                  className={`rounded-none border px-2.5 py-1 text-xs font-medium transition ${
                    loggingEnabled
                      ? isLight
                        ? "border-zinc-900/15 bg-white text-zinc-800 hover:bg-zinc-900/5"
                        : "border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
                      : isLight
                        ? "border-amber-600/40 bg-amber-500/15 text-amber-800"
                        : "border-amber-400/40 bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {loggingEnabled ? "Pause Logging" : "Logging Paused (Resume)"}
                </button>
                <a
                  href={`${apiBase}/api/telemetry/export.csv?device_id=ESP32-AMCS-01&bucket=${historyBucket}&limit=500`}
                  className={`flex items-center gap-1.5 rounded-none border px-3 py-1 text-xs font-medium transition ${
                    isLight
                      ? "border-zinc-900/15 bg-zinc-900 text-white hover:bg-zinc-800"
                      : "border-white/15 bg-white text-zinc-900 hover:bg-zinc-200"
                  }`}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export CSV</span>
                </a>
              </div>
            </div>

            <div className={`overflow-x-auto border ${isLight ? "border-zinc-900/10" : "border-white/10"}`}>
              <table className="w-full text-left text-xs tabular-nums">
                <thead className={isLight ? "bg-zinc-900/5 text-zinc-700" : "bg-white/5 text-zinc-300"}>
                  <tr>
                    <th className="px-3 py-2">Timestamp</th>
                    <th className="px-3 py-2">Air (°C)</th>
                    <th className="px-3 py-2">RH (%)</th>
                    <th className="px-3 py-2">Light (%)</th>
                    <th className="px-3 py-2">pH</th>
                    <th className="px-3 py-2">TDS (ppm)</th>
                    <th className="px-3 py-2">H2O (°C)</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? "divide-zinc-900/10" : "divide-white/10"}`}>
                  {historyLoading ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-zinc-500">
                        Loading records...
                      </td>
                    </tr>
                  ) : historyRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-zinc-500">
                        No stored records yet for this interval.
                      </td>
                    </tr>
                  ) : (
                    historyRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5 font-mono text-[11px]">
                          {row.bucket ? new Date(String(row.bucket)).toLocaleString() : "—"}
                        </td>
                        <td className="px-3 py-1.5">{row.air_temp != null ? Number(row.air_temp).toFixed(1) : "--"}</td>
                        <td className="px-3 py-1.5">{row.air_hum != null ? Number(row.air_hum).toFixed(1) : "--"}</td>
                        <td className="px-3 py-1.5">{row.light_pct != null ? Math.round(Number(row.light_pct)) : "--"}</td>
                        <td className="px-3 py-1.5">{row.water_ph != null ? Number(row.water_ph).toFixed(2) : "--"}</td>
                        <td className="px-3 py-1.5">{row.water_tds != null ? Math.round(Number(row.water_tds)) : "--"}</td>
                        <td className="px-3 py-1.5">{row.water_temp != null ? Number(row.water_temp).toFixed(1) : "--"}</td>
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
        <section
          className={`fixed inset-0 z-25 overflow-y-auto p-6 pl-16 backdrop-blur-md ${
            isLight ? "bg-white/90 text-zinc-900" : "bg-zinc-950/90 text-zinc-100"
          }`}
        >
          <div className="mx-auto max-w-3xl space-y-5">
            <div>
              <h1 className="text-base font-semibold">Hardware & Server Setup</h1>
              <p className={`text-xs ${isLight ? "text-zinc-600" : "text-zinc-400"}`}>
                Generate ESP32 Wi-Fi / MQTT credentials, provision over USB Serial, or launch the remote Docker server.
              </p>
            </div>

            <div className={`grid gap-3 border p-4 sm:grid-cols-2 ${isLight ? "border-zinc-900/10 bg-zinc-900/5" : "border-white/10 bg-white/5"}`}>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Wi-Fi SSID</span>
                <input
                  type="text"
                  value={cfgSsid}
                  onChange={(e) => setCfgSsid(e.target.value)}
                  className={`w-full rounded-none border px-2.5 py-1.5 text-xs outline-none ${
                    isLight ? "border-zinc-900/15 bg-white" : "border-white/15 bg-zinc-900"
                  }`}
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Wi-Fi Password</span>
                <input
                  type="text"
                  value={cfgPass}
                  onChange={(e) => setCfgPass(e.target.value)}
                  className={`w-full rounded-none border px-2.5 py-1.5 text-xs outline-none ${
                    isLight ? "border-zinc-900/15 bg-white" : "border-white/15 bg-zinc-900"
                  }`}
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Server IP / Host (MQTT Broker)</span>
                <input
                  type="text"
                  value={cfgHost}
                  onChange={(e) => setCfgHost(e.target.value)}
                  className={`w-full rounded-none border px-2.5 py-1.5 text-xs outline-none ${
                    isLight ? "border-zinc-900/15 bg-white" : "border-white/15 bg-zinc-900"
                  }`}
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium">Device ID</span>
                <input
                  type="text"
                  value={cfgDeviceId}
                  onChange={(e) => setCfgDeviceId(e.target.value)}
                  className={`w-full rounded-none border px-2.5 py-1.5 text-xs outline-none ${
                    isLight ? "border-zinc-900/15 bg-white" : "border-white/15 bg-zinc-900"
                  }`}
                />
              </label>
            </div>

            <div className={`space-y-2 border p-4 ${isLight ? "border-zinc-900/10" : "border-white/10"}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">1. USB Serial Provisioning Command (No Reflash)</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const cmd = JSON.stringify({ cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, broker: cfgHost });
                      localStorage.setItem("amcs_net_cfg", JSON.stringify({ cfgSsid, cfgPass, cfgHost, cfgDeviceId }));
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
                    className="rounded-none border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium"
                  >
                    {cfgCopied === "flushed"
                      ? "Sent to ESP32 NVS!"
                      : cfgCopied === "no_serial"
                        ? "Connect Serial First"
                        : "Send to ESP32 (USB)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cmd = JSON.stringify({ cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, broker: cfgHost });
                      localStorage.setItem("amcs_net_cfg", JSON.stringify({ cfgSsid, cfgPass, cfgHost, cfgDeviceId }));
                      navigator.clipboard.writeText(cmd);
                      setCfgCopied("net");
                      setTimeout(() => setCfgCopied(null), 1500);
                    }}
                    className={`rounded-none px-2 py-0.5 text-[11px] font-medium transition ${
                      isLight ? "text-zinc-700 hover:bg-zinc-900/5" : "text-zinc-300 hover:bg-white/10"
                    }`}
                  >
                    {cfgCopied === "net" ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
              <pre className={`overflow-x-auto p-2.5 font-mono text-[11px] ${isLight ? "bg-zinc-900/5" : "bg-black/50"}`}>
                {JSON.stringify({ cmd: "SET_NET", ssid: cfgSsid, pass: cfgPass, broker: cfgHost })}
              </pre>
            </div>

            <div className={`space-y-2 border p-4 ${isLight ? "border-zinc-900/10" : "border-white/10"}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">2. Remote Docker Server Launch</span>
                <button
                  type="button"
                  onClick={() => {
                    const cmd = "docker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin --restart always ghcr.io/sapiowo/brin-smartgarden:latest";
                    navigator.clipboard.writeText(cmd);
                    setCfgCopied("docker");
                    setTimeout(() => setCfgCopied(null), 1500);
                  }}
                  className={`rounded-none px-2 py-0.5 text-[11px] font-medium transition ${
                    isLight ? "text-zinc-700 hover:bg-zinc-900/5" : "text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  {cfgCopied === "docker" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className={`overflow-x-auto p-2.5 font-mono text-[11px] ${isLight ? "bg-zinc-900/5" : "bg-black/50"}`}>
                docker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin --restart always ghcr.io/sapiowo/brin-smartgarden:latest
              </pre>
            </div>

            <div className={`space-y-1.5 border p-4 text-xs ${isLight ? "border-zinc-900/10" : "border-white/10"}`}>
              <p className="font-semibold">3. Relay Wiring Verification Checklist</p>
              <ul className={`list-inside list-disc space-y-1 text-[11px] ${isLight ? "text-zinc-700" : "text-zinc-300"}`}>
                <li><code>COM1–COM3</code> bridged to external battery <code>+</code></li>
                <li><code>NO1–NO3</code> wired to Kamoer pump <code>+</code> leads</li>
                <li><code>NC1–NC3</code> &amp; Channel 4 left unused</li>
                <li>All pump <code>-</code> leads tied directly to external battery <code>-</code> common</li>
              </ul>
            </div>
          </div>
        </section>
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
