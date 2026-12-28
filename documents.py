"""Document helpers for common office formats.

Only the libraries that are installed are used; every helper reports clearly
when a dependency is missing rather than silently doing nothing.
"""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path
from typing import Any


def _resolve(path: str) -> Path:
    return Path(path).expanduser().resolve()


def read_text_file(path: str) -> dict[str, Any]:
    target = _resolve(path)
    if not target.exists():
        return {"ok": False, "error": f"File not found: {target}"}
    try:
        return {"ok": True, "path": str(target), "content": target.read_text(encoding="utf-8", errors="replace")}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def read_pdf(path: str, max_pages: int = 20) -> dict[str, Any]:
    target = _resolve(path)
    try:
        from pypdf import PdfReader  # type: ignore
    except Exception:
        return {"ok": False, "error": "PDF reading needs pypdf (pip install pypdf)"}
    if not target.exists():
        return {"ok": False, "error": f"File not found: {target}"}
    try:
        reader = PdfReader(str(target))
        pages = []
        for page in reader.pages[:max_pages]:
            pages.append(page.extract_text() or "")
        return {
            "ok": True,
            "path": str(target),
            "page_count": len(reader.pages),
            "text": "\n\n".join(pages)[:100000],
        }
    except Exception as exc:
        return {"ok": False, "error": f"Could not read PDF: {exc}"}


def read_docx(path: str) -> dict[str, Any]:
    target = _resolve(path)
    try:
        import docx  # type: ignore
    except Exception:
        return {"ok": False, "error": "Word reading needs python-docx (pip install python-docx)"}
    if not target.exists():
        return {"ok": False, "error": f"File not found: {target}"}
    try:
        document = docx.Document(str(target))
        paragraphs = [p.text for p in document.paragraphs]
        return {
            "ok": True,
            "path": str(target),
            "paragraphs": len(paragraphs),
            "text": "\n".join(paragraphs)[:100000],
        }
    except Exception as exc:
        return {"ok": False, "error": f"Could not read Word file: {exc}"}


def read_xlsx(path: str, sheet: str | None = None) -> dict[str, Any]:
    target = _resolve(path)
    try:
        import openpyxl  # type: ignore
    except Exception:
        return {"ok": False, "error": "Excel reading needs openpyxl (pip install openpyxl)"}
    if not target.exists():
        return {"ok": False, "error": f"File not found: {target}"}
    try:
        workbook = openpyxl.load_workbook(str(target), data_only=True)
        name = sheet or workbook.sheetnames[0]
        worksheet = workbook[name]
        rows = [[cell.value for cell in row] for row in worksheet.iter_rows()]
        return {
            "ok": True,
            "path": str(target),
            "sheet": name,
            "sheets": workbook.sheetnames,
            "rows": rows[:1000],
            "row_count": len(rows),
        }
    except Exception as exc:
        return {"ok": False, "error": f"Could not read Excel file: {exc}"}


def write_xlsx(path: str, rows: list[list[Any]], sheet: str = "Sheet1") -> dict[str, Any]:
    target = _resolve(path)
    try:
        import openpyxl  # type: ignore
    except Exception:
        return {"ok": False, "error": "Excel writing needs openpyxl (pip install openpyxl)"}
    try:
        workbook = openpyxl.Workbook()
        worksheet = workbook.active
        worksheet.title = sheet
        for row in rows:
            worksheet.append(row)
        target.parent.mkdir(parents=True, exist_ok=True)
        workbook.save(str(target))
        return {"ok": True, "path": str(target), "rows": len(rows)}
    except Exception as exc:
        return {"ok": False, "error": f"Could not write Excel file: {exc}"}


def write_docx(path: str, paragraphs: list[str]) -> dict[str, Any]:
    target = _resolve(path)
    try:
        import docx  # type: ignore
    except Exception:
        return {"ok": False, "error": "Word writing needs python-docx (pip install python-docx)"}
    try:
        document = docx.Document()
        for text in paragraphs:
            document.add_paragraph(text)
        target.parent.mkdir(parents=True, exist_ok=True)
        document.save(str(target))
        return {"ok": True, "path": str(target), "paragraphs": len(paragraphs)}
    except Exception as exc:
        return {"ok": False, "error": f"Could not write Word file: {exc}"}


def convert_csv_to_xlsx(csv_path: str, xlsx_path: str) -> dict[str, Any]:
    source = _resolve(csv_path)
    if not source.exists():
        return {"ok": False, "error": f"File not found: {source}"}
    with source.open("r", encoding="utf-8", newline="") as handle:
        rows = list(csv.reader(handle))
    return write_xlsx(xlsx_path, rows)


def convert_text_to_docx(text_path: str, docx_path: str) -> dict[str, Any]:
    source = _resolve(text_path)
    if not source.exists():
        return {"ok": False, "error": f"File not found: {source}"}
    paragraphs = source.read_text(encoding="utf-8", errors="replace").splitlines()
    return write_docx(docx_path, paragraphs)


def summarize_json(path: str) -> dict[str, Any]:
    target = _resolve(path)
    if not target.exists():
        return {"ok": False, "error": f"File not found: {target}"}
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
    except Exception as exc:
        return {"ok": False, "error": f"Invalid JSON: {exc}"}
    if isinstance(data, dict):
        summary = {"type": "object", "keys": list(data)[:100], "size": len(data)}
    elif isinstance(data, list):
        summary = {"type": "array", "length": len(data), "first": data[0] if data else None}
    else:
        summary = {"type": type(data).__name__, "value": data}
    return {"ok": True, "path": str(target), "summary": summary}
