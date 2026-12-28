"""System monitoring: CPU, RAM, disk, processes.

Uses psutil when available; otherwise degrades gracefully using standard
library data so the dashboard never breaks.
"""

from __future__ import annotations

import os
import platform
import shutil
import time
from typing import Any

try:  # optional dependency
    import psutil  # type: ignore
except Exception:  # pragma: no cover
    psutil = None  # type: ignore


def _boot_time() -> float:
    if psutil is not None:
        return psutil.boot_time()
    return time.time() - (os.times().elapsed if hasattr(os.times(), "elapsed") else 0)


def system_snapshot() -> dict[str, Any]:
    snapshot: dict[str, Any] = {
        "platform": platform.system(),
        "release": platform.release(),
        "hostname": platform.node(),
        "python": platform.python_version(),
        "uptime_seconds": int(time.time() - _boot_time()),
    }

    if psutil is not None:
        snapshot["cpu_percent"] = psutil.cpu_percent(interval=0.2)
        snapshot["cpu_per_core"] = psutil.cpu_percent(interval=0.2, percpu=True)
        snapshot["cpu_count"] = psutil.cpu_count()
        vm = psutil.virtual_memory()
        snapshot["ram_percent"] = vm.percent
        snapshot["ram_total_bytes"] = vm.total
        snapshot["ram_used_bytes"] = vm.used
        snapshot["ram_available_bytes"] = vm.available
        # Human-readable sizes in MB/GB so the agent does not have to convert
        # bytes itself (it used to report byte counts as "MB").
        snapshot["ram_total_mb"] = round(vm.total / (1024 * 1024), 1)
        snapshot["ram_used_mb"] = round(vm.used / (1024 * 1024), 1)
        snapshot["ram_available_mb"] = round(vm.available / (1024 * 1024), 1)
        snapshot["ram_total_gb"] = round(vm.total / (1024**3), 2)
        snapshot["ram_used_gb"] = round(vm.used / (1024**3), 2)
        snapshot["load_average"] = list(psutil.getloadavg()) if hasattr(os, "getloadavg") else []
    else:
        snapshot["cpu_percent"] = _cpu_percent_fallback()
        snapshot["cpu_count"] = os.cpu_count() or 1
        snapshot["cpu_per_core"] = []
        snapshot["ram_percent"] = None
        snapshot["ram_total_bytes"] = None
        snapshot["ram_used_bytes"] = None
        snapshot["ram_available_bytes"] = None
        snapshot["ram_total_mb"] = None
        snapshot["ram_used_mb"] = None
        snapshot["ram_available_mb"] = None
        snapshot["ram_total_gb"] = None
        snapshot["ram_used_gb"] = None
        snapshot["load_average"] = list(os.getloadavg()) if hasattr(os, "getloadavg") else []

    usage = shutil.disk_usage(os.path.expanduser("~"))
    snapshot["disk_total"] = usage.total
    snapshot["disk_used"] = usage.used
    snapshot["disk_free"] = usage.free
    snapshot["disk_percent"] = round(usage.used / usage.total * 100, 1) if usage.total else 0.0

    snapshot["processes"] = top_processes(8)
    return snapshot


def _cpu_percent_fallback() -> float:
    try:
        times = os.times()
        idle = times.idle
        total = sum([times.user, times.system, times.idle])
        return round(100.0 * (1 - idle / total), 1) if total else 0.0
    except Exception:
        return 0.0


def top_processes(limit: int = 8) -> list[dict[str, Any]]:
    if psutil is None:
        return []
    procs: list[dict[str, Any]] = []
    for proc in psutil.process_iter(["pid", "name", "username", "cpu_percent", "memory_info"]):
        try:
            info = proc.info
            mem = info.get("memory_info")
            procs.append(
                {
                    "pid": info.get("pid"),
                    "name": info.get("name"),
                    "username": info.get("username"),
                    "cpu_percent": info.get("cpu_percent") or 0.0,
                    "memory_mb": round((mem.rss if mem else 0) / 1_048_576, 1),
                }
            )
        except Exception:
            continue
    procs.sort(key=lambda p: p["cpu_percent"], reverse=True)
    return procs[:limit]
