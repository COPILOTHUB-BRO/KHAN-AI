"""Filesystem tools — real operations on the local machine."""

from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Any

MAX_READ_BYTES = 400_000


def _resolve(path: str) -> Path:
    return Path(os.path.expandvars(os.path.expanduser(path))).resolve()


def read_file(path: str, encoding: str = "utf-8") -> dict[str, Any]:
    target = _resolve(path)
    if not target.exists():
        return {"ok": False, "error": f"File not found: {target}"}
    if target.is_dir():
        return {"ok": False, "error": f"Path is a directory: {target}"}
    data = target.read_bytes()[:MAX_READ_BYTES]
    try:
        text = data.decode(encoding)
        binary = False
    except UnicodeDecodeError:
        text = ""
        binary = True
    return {
        "ok": True,
        "path": str(target),
        "size": target.stat().st_size,
        "binary": binary,
        "content": text,
        "truncated": target.stat().st_size > MAX_READ_BYTES,
    }


def write_file(path: str, content: str, append: bool = False) -> dict[str, Any]:
    target = _resolve(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    mode = "a" if append else "w"
    with open(target, mode, encoding="utf-8", newline="\n") as handle:
        handle.write(content)
    return {"ok": True, "path": str(target), "bytes": len(content.encode("utf-8"))}


def create_folder(path: str) -> dict[str, Any]:
    target = _resolve(path)
    target.mkdir(parents=True, exist_ok=True)
    return {"ok": True, "path": str(target)}


def move_path(source: str, destination: str) -> dict[str, Any]:
    src = _resolve(source)
    dst = _resolve(destination)
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(src), str(dst))
    return {"ok": True, "from": str(src), "to": str(dst)}


def delete_path(path: str, recursive: bool = False) -> dict[str, Any]:
    target = _resolve(path)
    if not target.exists():
        return {"ok": False, "error": f"Path not found: {target}"}
    if target.is_dir():
        if recursive:
            shutil.rmtree(target)
        else:
            target.rmdir()
    else:
        target.unlink()
    return {"ok": True, "deleted": str(target)}


def list_directory(path: str, show_hidden: bool = False) -> dict[str, Any]:
    target = _resolve(path)
    if not target.exists():
        return {"ok": False, "error": f"Path not found: {target}"}
    entries: list[dict[str, Any]] = []
    for child in sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())):
        if not show_hidden and child.name.startswith("."):
            continue
        try:
            size = child.stat().st_size
            modified = child.stat().st_mtime
        except OSError:
            size = 0
            modified = 0
        entries.append(
            {
                "name": child.name,
                "path": str(child),
                "is_dir": child.is_dir(),
                "size": size,
                "modified": modified,
            }
        )
    return {"ok": True, "path": str(target), "entries": entries}


def search_files(
    pattern: str,
    root: str | None = None,
    max_results: int = 200,
    file_only: bool = True,
) -> dict[str, Any]:
    base = _resolve(root or os.path.expanduser("~"))
    if not base.exists():
        return {"ok": False, "error": f"Root not found: {base}"}
    results: list[str] = []
    needle = pattern.lower()
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for filename in filenames:
            if needle in filename.lower():
                results.append(str(Path(dirpath) / filename))
                if len(results) >= max_results:
                    break
        if len(results) >= max_results:
            break
    if not file_only:
        for dirpath, dirnames, _ in os.walk(base):
            for name in dirnames:
                if needle in name.lower():
                    results.append(str(Path(dirpath) / name))
    return {"ok": True, "root": str(base), "count": len(results), "results": results}


def find_file(name: str, root: str | None = None) -> dict[str, Any]:
    result = search_files(name, root=root, max_results=50)
    if not result.get("ok"):
        return result
    results = result["results"]
    return {
        "ok": True,
        "count": len(results),
        "results": results,
        "best": results[0] if results else None,
    }


def copy_path(source: str, destination: str) -> dict[str, Any]:
    src = _resolve(source)
    dst = _resolve(destination)
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.is_dir():
        if dst.exists():
            shutil.rmtree(dst)
        shutil.copytree(src, dst)
    else:
        shutil.copy2(src, dst)
    return {"ok": True, "from": str(src), "to": str(dst)}
