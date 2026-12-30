"""Excel/CSV contact import, validation, column mapping, rejected-row export, and blank template."""

from __future__ import annotations

import csv
import io
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.styles import Font, PatternFill


STANDARD_FIELDS = [
    "name",
    "phone",
    "country_code",
    "company",
    "email",
    "city",
    "consent_status",
    "consent_date",
    "consent_source",
    "notes",
]

COLUMN_ALIASES: dict[str, list[str]] = {
    "name": ["name", "full name", "customer name", "contact name", "first name"],
    "phone": [
        "phone",
        "phone number",
        "mobile",
        "mobile number",
        "whatsapp",
        "whatsapp number",
        "contact",
        "number",
    ],
    "country_code": ["country code", "country_code", "cc", "dial code", "isd"],
    "company": ["company", "company name", "business", "organization", "org"],
    "email": ["email", "email address", "e-mail"],
    "city": ["city", "location", "town"],
    "consent_status": [
        "consent status",
        "consent_status",
        "consent",
        "opt in",
        "opt-in",
        "opt_in",
        "opted in",
        "status",
    ],
    "consent_date": [
        "consent date",
        "consent_date",
        "opt in date",
        "opt-in date",
        "date",
    ],
    "consent_source": [
        "consent source",
        "consent_source",
        "source",
        "opt in source",
        "channel",
    ],
    "notes": ["notes", "note", "remarks", "comment", "comments"],
}


def auto_map_columns(headers: list[str]) -> dict[str, str]:
    """Map standard fields to matching spreadsheet column headers."""
    mapping: dict[str, str] = {}
    lower_headers = {
        h.strip().lower(): h for h in headers if h is not None and str(h).strip()
    }
    for field, aliases in COLUMN_ALIASES.items():
        for alias in aliases:
            if alias in lower_headers:
                mapping[field] = lower_headers[alias]
                break
    return mapping


def _cell_to_str(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, bool):
        return "Yes" if val else "No"
    if isinstance(val, float):
        if val != val:
            return ""
        if val.is_integer():
            return str(int(val))
        return str(val)
    return str(val).strip()


def read_spreadsheet_rows(
    file_bytes: bytes, filename: str
) -> tuple[list[str], list[dict[str, str]]]:
    """Read .xlsx or .csv file strictly preserving phone digits as strings."""
    ext = Path(filename).suffix.lower()
    if ext == ".csv":
        text = file_bytes.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        headers = [h.strip() for h in (reader.fieldnames or []) if h is not None]
        rows: list[dict[str, str]] = []
        for raw in reader:
            row = {k.strip(): _cell_to_str(v) for k, v in raw.items() if k is not None}
            if any(v for v in row.values()):
                rows.append(row)
            if len(rows) > 50000:
                raise ValueError("Use at most 50,000 rows.")
        return headers, rows

    if ext in (".xlsx", ".xlsm"):
        import zipfile

        try:
            with zipfile.ZipFile(io.BytesIO(file_bytes)) as z:
                if sum(i.file_size for i in z.infolist()) > 64000000:
                    raise ValueError("Workbook too large.")
        except zipfile.BadZipFile:
            raise ValueError("Invalid Excel workbook.")
        wb = openpyxl.load_workbook(
            io.BytesIO(file_bytes), data_only=True, read_only=True
        )
        ws = wb.active
        if (ws.max_column or 0) > 200 or (ws.max_row or 0) > 50001:
            raise ValueError("Use at most 50,000 rows and 200 columns.")
        iterator = ws.iter_rows(values_only=True)
        try:
            raw_headers = next(iterator)
        except StopIteration:
            wb.close()
            return [], []
        headers = [
            _cell_to_str(h) or f"Column_{i + 1}" for i, h in enumerate(raw_headers)
        ]
        rows = []
        for raw_row in iterator:
            if not raw_row or not any(
                c is not None and _cell_to_str(c) != "" for c in raw_row
            ):
                continue
            row = {}
            for idx, header in enumerate(headers):
                val = raw_row[idx] if idx < len(raw_row) else ""
                row[header] = _cell_to_str(val)
            rows.append(row)
            if len(rows) > 50000:
                raise ValueError("Use at most 50,000 rows.")
        wb.close()
        return headers, rows

    raise ValueError("Unsupported file format. Please upload a .xlsx or .csv file.")


def preview_upload(
    file_bytes: bytes, filename: str, max_preview: int = 15
) -> dict[str, Any]:
    headers, rows = read_spreadsheet_rows(file_bytes, filename)
    suggested_mapping = auto_map_columns(headers)
    return {
        "filename": filename,
        "headers": headers,
        "suggested_mapping": suggested_mapping,
        "total_rows": len(rows),
        "preview_rows": rows[:max_preview],
    }


def blank_import_workbook() -> bytes:
    """Build a downloadable blank Excel contact template with Text-formatted phone column."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Contacts Template"

    headers = [
        "Name",
        "Phone",
        "Country Code",
        "Company",
        "Email",
        "City",
        "Consent Status",
        "Consent Date",
        "Consent Source",
        "Notes",
    ]
    ws.append(headers)
    header_fill = PatternFill(
        start_color="075E54", end_color="075E54", fill_type="solid"
    )
    header_font = Font(color="FFFFFF", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    for letter in ("B", "C", "H"):
        ws.column_dimensions[letter].number_format = "@"
    widths = [20, 16, 14, 24, 24, 14, 16, 14, 24, 28]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = w

    # Add instructions sheet
    info = wb.create_sheet("Instructions")
    instructions = [
        ["HK Connect – Contact Import Instructions"],
        [""],
        [
            "1. Format the Phone column as Text so Excel never strips digits or adds scientific notation."
        ],
        ["2. Default Country Code is +91 when blank."],
        [
            "3. Mandatory for campaign eligibility: Phone + Consent Status ('opted_in') + Consent Source."
        ],
        [
            "4. Contacts with 'opted_out', 'pending', or 'unknown' consent are excluded from active campaigns."
        ],
        [
            "5. Never upload scraped lists or contacts without documented explicit opt-in consent."
        ],
    ]
    for row in instructions:
        info.append(row)
    info.column_dimensions["A"].width = 88
    info["A1"].font = Font(bold=True, size=13, color="075E54")

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
