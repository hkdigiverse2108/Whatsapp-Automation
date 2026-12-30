"""Security, sanitization, formula-injection prevention, and path safety utilities."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any


FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
VARIABLE_PATTERN = re.compile(r"\{\{\s*(name|phone|company|city)\s*\}\}", re.IGNORECASE)


def sanitize_csv_cell(value: Any) -> str:
    """Prevent spreadsheet formula injection in CSV/Excel exports."""
    if value is None:
        return ""
    text = str(value)
    # Keep normalized phone numbers like +919876543210 intact ONLY if pure phone format
    if re.fullmatch(r"\+\d{8,15}", text.strip()):
        return text.strip()
    if text and text[0] in FORMULA_PREFIXES:
        return "'" + text
    return text


def sanitize_text_input(value: str | None, max_length: int = 2000) -> str:
    if value is None:
        return ""
    cleaned = str(value).replace("\x00", "").strip()
    return cleaned[:max_length]


def safe_filename(name: str, fallback: str = "file") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", name or "").strip("._")
    return cleaned[:120] or fallback


def ensure_within_dir(target_path: Path, allowed_dir: Path) -> Path:
    resolved_target = target_path.resolve()
    resolved_allowed = allowed_dir.resolve()
    try:
        resolved_target.relative_to(resolved_allowed)
    except ValueError as exc:
        raise ValueError("Access outside allowed directory is prohibited") from exc
    return resolved_target


def render_message_template(
    body: str,
    *,
    name: str = "",
    phone: str = "",
    company: str = "",
    city: str = "",
    include_opt_out: bool = False,
    opt_out_text: str | None = None,
) -> str:
    """Substitute supported personalization variables into message text."""
    values = {
        "name": name or "Customer",
        "phone": phone or "",
        "company": company or "",
        "city": city or "",
    }
    rendered = VARIABLE_PATTERN.sub(
        lambda m: values.get(m.group(1).lower(), ""), body or ""
    )
    # Clean leftover empty spaces before punctuation only minimally
    rendered = rendered.strip()
    if include_opt_out and opt_out_text:
        opt = opt_out_text.strip()
        if opt and opt.lower() not in rendered.lower():
            rendered = f"{rendered}\n\n{opt}"
    return rendered


def extract_template_variables(body: str) -> list[str]:
    found = []
    for match in VARIABLE_PATTERN.finditer(body or ""):
        var = match.group(1).lower()
        if var not in found:
            found.append(var)
    return found
