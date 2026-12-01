"""Unified single-terminal launcher for SmartGarden-BRIN-DigitalTwin."""
from __future__ import annotations

import argparse
import os
import signal
import subprocess
import sys
import threading
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LOG_DIR = ROOT / "logs"
RUNTIME_LOG = LOG_DIR / "runtime.log"


def resolve_python() -> str:
    """Auto-detect backend/.venv Python with cross-platform fallback."""
    win_py = ROOT / "backend" / ".venv" / "Scripts" / "python.exe"
    if win_py.exists():
        return str(win_py)
    unix_py = ROOT / "backend" / ".venv" / "bin" / "python"
    if unix_py.exists():
        return str(unix_py)
    return sys.executable


def preflight_local_db(python_exe: str) -> None:
    """Non-blocking pre-flight check on local PostgreSQL (localhost:5432) and db/init.sql."""
    init_sql = ROOT / "db" / "init.sql"
    check_code = (
        "import os, pathlib, psycopg; "
        "from dotenv import load_dotenv; load_dotenv(); "
        "url = os.getenv('DATABASE_URL', 'postgresql://postgres:postgres@localhost:5432/smartgarden_twin'); "
        "conn = psycopg.connect(url, connect_timeout=2); "
        "sql = pathlib.Path('db/init.sql').read_text(encoding='utf-8'); "
        "conn.execute(sql); conn.commit(); conn.close(); print('DB_OK')"
    )
    try:
        res = subprocess.run(
            [python_exe, "-c", check_code],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=5,
        )
        if res.returncode == 0:
            print("[PREFLIGHT] Local PostgreSQL ready & db/init.sql applied.")
        else:
            print(f"[PREFLIGHT] Warning: Local PostgreSQL check skipped ({res.stderr.strip().splitlines()[-1] if res.stderr else 'unreachable'}).")
    except Exception as exc:
        print(f"[PREFLIGHT] Warning: Local PostgreSQL check skipped ({exc}).")


def stream_output(proc: subprocess.Popen[str], prefix: str, color_code: str, log_lock: threading.Lock) -> None:
    """Stream subprocess stdout/stderr to terminal and logs/runtime.log."""
    assert proc.stdout is not None
    for line in iter(proc.stdout.readline, ""):
        clean = line.rstrip("\r\n")
        ts = datetime.now().strftime("%H:%M:%S")
        print(f"\033[{color_code}m[{prefix}]\033[0m {clean}", flush=True)
        with log_lock:
            with RUNTIME_LOG.open("a", encoding="utf-8") as fh:
                fh.write(f"[{ts}] [{prefix}] {clean}\n")


def terminate_tree(proc: subprocess.Popen[str]) -> None:
    """Terminate a subprocess and its children cleanly on Windows or POSIX."""
    if proc.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
    else:
        proc.terminate()


def main() -> int:
    parser = argparse.ArgumentParser(description="SmartGarden BRIN Unified Launcher")
    parser.add_argument("--backend-only", action="store_true", help="Launch FastAPI backend only")
    parser.add_argument("--frontend-only", action="store_true", help="Launch Next.js frontend only")
    parser.add_argument("--docker", action="store_true", help="Launch full Docker Compose shipping stack")
    args = parser.parse_args()

    if args.docker:
        return subprocess.call(["docker", "compose", "up", "-d", "--build"], cwd=str(ROOT))

    LOG_DIR.mkdir(parents=True, exist_ok=True)
    python_exe = resolve_python()
    if not args.frontend_only:
        preflight_local_db(python_exe)

    procs: list[subprocess.Popen[str]] = []
    threads: list[threading.Thread] = []
    log_lock = threading.Lock()

    def shutdown_handler(signum=None, frame=None):
        print("\n[LAUNCHER] Shutting down processes cleanly...")
        for p in procs:
            terminate_tree(p)
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown_handler)
    signal.signal(signal.SIGTERM, shutdown_handler)

    if not args.frontend_only:
        be_proc = subprocess.Popen(
            [python_exe, "-m", "uvicorn", "backend.app:app", "--reload", "--port", "8000"],
            cwd=str(ROOT),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        procs.append(be_proc)
        t_be = threading.Thread(target=stream_output, args=(be_proc, "BACKEND", "36", log_lock), daemon=True)
        t_be.start()
        threads.append(t_be)

    if not args.backend_only:
        npm_cmd = "npm.cmd" if os.name == "nt" else "npm"
        fe_proc = subprocess.Popen(
            [npm_cmd, "run", "dev"],
            cwd=str(ROOT),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        procs.append(fe_proc)
        t_fe = threading.Thread(target=stream_output, args=(fe_proc, "FRONTEND", "32", log_lock), daemon=True)
        t_fe.start()
        threads.append(t_fe)

    for t in threads:
        t.join()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
