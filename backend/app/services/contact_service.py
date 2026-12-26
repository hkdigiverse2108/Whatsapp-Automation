"""Excel/CSV contact import, validation, column mapping, rejected-row export, and sample template."""
from __future__ import annotations

import csv
import io
import uuid
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.styles import Font, PatternFill
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import (
    ConsentRecord,
    Contact,
    ContactGroup,
    ContactGroupMember,
    ImportHistory,
    SuppressionEntry,
)
from app.services.consent_service import normalize_consent_status
from app.services.settings_service import get_setting, log_activity
from app.utils.phone import normalize_phone
from app.utils.security import safe_filename, sanitize_csv_cell, sanitize_text_input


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
    "phone": ["phone", "phone number", "mobile", "mobile number", "whatsapp", "whatsapp number", "contact", "number"],
    "country_code": ["country code", "country_code", "cc", "dial code", "isd"],
    "company": ["company", "company name", "business", "organization", "org"],
    "email": ["email", "email address", "e-mail"],
    "city": ["city", "location", "town"],
    "consent_status": ["consent status", "consent_status", "consent", "opt in", "opt-in", "opt_in", "opted in", "status"],
    "consent_date": ["consent date", "consent_date", "opt in date", "opt-in date", "date"],
    "consent_source": ["consent source", "consent_source", "source", "opt in source", "channel"],
    "notes": ["notes", "note", "remarks", "comment", "comments"],
}


def auto_map_columns(headers: list[str]) -> dict[str, str]:
    """Map standard fields to matching spreadsheet column headers."""
    mapping: dict[str, str] = {}
    lower_headers = {h.strip().lower(): h for h in headers if h is not None and str(h).strip()}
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


def read_spreadsheet_rows(file_bytes: bytes, filename: str) -> tuple[list[str], list[dict[str, str]]]:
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
        return headers, rows

    if ext in (".xlsx", ".xlsm"):
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True, read_only=True)
        ws = wb.active
        iterator = ws.iter_rows(values_only=True)
        try:
            raw_headers = next(iterator)
        except StopIteration:
            wb.close()
            return [], []
        headers = [_cell_to_str(h) or f"Column_{i+1}" for i, h in enumerate(raw_headers)]
        rows = []
        for raw_row in iterator:
            if not raw_row or not any(c is not None and _cell_to_str(c) != "" for c in raw_row):
                continue
            row = {}
            for idx, header in enumerate(headers):
                val = raw_row[idx] if idx < len(raw_row) else ""
                row[header] = _cell_to_str(val)
            rows.append(row)
        wb.close()
        return headers, rows

    raise ValueError("Unsupported file format. Please upload a .xlsx or .csv file.")


def preview_upload(file_bytes: bytes, filename: str, max_preview: int = 15) -> dict[str, Any]:
    headers, rows = read_spreadsheet_rows(file_bytes, filename)
    suggested_mapping = auto_map_columns(headers)
    return {
        "filename": filename,
        "headers": headers,
        "suggested_mapping": suggested_mapping,
        "total_rows": len(rows),
        "preview_rows": rows[:max_preview],
    }


def _export_rejected_rows(rejected: list[dict[str, Any]], base_name: str) -> str:
    settings.exports_path.mkdir(parents=True, exist_ok=True)
    out_name = f"rejected_{safe_filename(Path(base_name).stem)}_{uuid.uuid4().hex[:8]}.xlsx"
    out_path = settings.exports_path / out_name

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Rejected Rows"
    headers = ["Row #", "Name", "Raw Phone", "Country Code", "Consent Status", "Consent Source", "Reason"]
    ws.append(headers)
    header_fill = PatternFill(start_color="075E54", end_color="075E54", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    for r_idx, item in enumerate(rejected, start=2):
        values = [
            item.get("row_number", ""),
            sanitize_csv_cell(item.get("name", "")),
            sanitize_csv_cell(item.get("raw_phone", "")),
            sanitize_csv_cell(item.get("country_code", "")),
            sanitize_csv_cell(item.get("consent_status", "")),
            sanitize_csv_cell(item.get("consent_source", "")),
            sanitize_csv_cell(item.get("reason", "")),
        ]
        for c_idx, v in enumerate(values, start=1):
            c = ws.cell(row=r_idx, column=c_idx, value=v)
            c.number_format = "@"

    wb.save(out_path)
    return out_name


def import_contacts_from_file(
    db: Session,
    *,
    file_bytes: bytes,
    filename: str,
    column_mapping: dict[str, str] | None = None,
    group_name: str | None = None,
    default_country_code: str | None = None,
    is_demo: bool = False,
) -> dict[str, Any]:
    headers, rows = read_spreadsheet_rows(file_bytes, filename)
    if not rows:
        raise ValueError("The uploaded file contains no non-empty rows.")

    mapping = column_mapping or auto_map_columns(headers)
    if not mapping.get("phone"):
        raise ValueError("Phone column mapping is required.")

    default_cc = default_country_code or str(get_setting(db, "default_country_code", "+91"))

    # Preload existing phones & suppression phones
    existing_contacts = {
        c.phone: c
        for c in db.scalars(select(Contact).where(Contact.is_demo == is_demo)).all()
    }
    suppressed_phones = {
        p
        for p in db.scalars(
            select(SuppressionEntry.phone).where(SuppressionEntry.is_demo == is_demo)
        ).all()
    }

    target_group: ContactGroup | None = None
    if group_name and group_name.strip():
        clean_gname = sanitize_text_input(group_name, 120)
        target_group = db.scalar(
            select(ContactGroup).where(
                ContactGroup.name == clean_gname,
                ContactGroup.is_demo == is_demo,
            )
        )
        if not target_group:
            target_group = ContactGroup(name=clean_gname, description=f"Imported from {filename}", is_demo=is_demo)
            db.add(target_group)
            db.flush()

    seen_in_file: set[str] = set()
    total_rows = len(rows)
    valid_contacts = 0
    invalid_contacts = 0
    duplicate_contacts = 0
    eligible_contacts = 0
    excluded_contacts = 0
    rejected_rows: list[dict[str, Any]] = []
    imported_contact_ids: list[int] = []

    def _get_field(row: dict[str, str], field: str) -> str:
        col = mapping.get(field)
        if not col:
            return ""
        return sanitize_text_input(row.get(col, ""), 500)

    for idx, row in enumerate(rows, start=2):
        raw_phone = _get_field(row, "phone")
        raw_cc = _get_field(row, "country_code")
        name = _get_field(row, "name")
        company = _get_field(row, "company")
        email = _get_field(row, "email")
        city = _get_field(row, "city")
        raw_consent = _get_field(row, "consent_status")
        consent_date = _get_field(row, "consent_date") or None
        consent_source = _get_field(row, "consent_source")
        notes = _get_field(row, "notes")

        norm_phone, resolved_cc, err = normalize_phone(
            raw_phone, raw_cc or None, default_country_code=default_cc
        )
        if err or not norm_phone:
            invalid_contacts += 1
            excluded_contacts += 1
            rejected_rows.append(
                {
                    "row_number": idx,
                    "name": name,
                    "raw_phone": raw_phone,
                    "country_code": raw_cc or default_cc,
                    "consent_status": raw_consent,
                    "consent_source": consent_source,
                    "reason": err or "Invalid phone number",
                }
            )
            continue

        if norm_phone in seen_in_file or norm_phone in existing_contacts:
            duplicate_contacts += 1
            excluded_contacts += 1
            # Still link existing contact to target group if requested
            if target_group and norm_phone in existing_contacts:
                existing_c = existing_contacts[norm_phone]
                mem = db.scalar(
                    select(ContactGroupMember).where(
                        ContactGroupMember.group_id == target_group.id,
                        ContactGroupMember.contact_id == existing_c.id,
                    )
                )
                if not mem:
                    db.add(ContactGroupMember(group_id=target_group.id, contact_id=existing_c.id))
            rejected_rows.append(
                {
                    "row_number": idx,
                    "name": name,
                    "raw_phone": norm_phone,
                    "country_code": resolved_cc,
                    "consent_status": raw_consent,
                    "consent_source": consent_source,
                    "reason": "Duplicate phone number",
                }
            )
            continue

        seen_in_file.add(norm_phone)
        consent_status = normalize_consent_status(raw_consent)

        if norm_phone in suppressed_phones:
            consent_status = "opted_out"

        is_eligible = (
            consent_status == "opted_in"
            and norm_phone not in suppressed_phones
            and bool(consent_source)
        )

        contact = Contact(
            name=name,
            phone=norm_phone,
            raw_phone=raw_phone,
            country_code=resolved_cc,
            company=company,
            email=email,
            city=city,
            consent_status=consent_status,
            consent_date=consent_date,
            consent_source=consent_source,
            consent_verified=is_eligible,
            notes=notes,
            is_demo=is_demo,
        )
        db.add(contact)
        db.flush()
        existing_contacts[norm_phone] = contact
        imported_contact_ids.append(contact.id)
        valid_contacts += 1

        db.add(
            ConsentRecord(
                contact_id=contact.id,
                status=consent_status,
                consent_date=consent_date,
                source=consent_source or f"import:{filename}",
                verified_by="excel_import",
                notes="Imported from spreadsheet",
            )
        )

        if target_group:
            db.add(ContactGroupMember(group_id=target_group.id, contact_id=contact.id))

        if consent_status == "opted_out":
            excluded_contacts += 1
            if norm_phone not in suppressed_phones:
                db.add(
                    SuppressionEntry(
                        phone=norm_phone,
                        contact_id=contact.id,
                        reason="Marked opted_out in import",
                        source=f"import:{filename}",
                        is_demo=is_demo,
                    )
                )
                suppressed_phones.add(norm_phone)
            rejected_rows.append(
                {
                    "row_number": idx,
                    "name": name,
                    "raw_phone": norm_phone,
                    "country_code": resolved_cc,
                    "consent_status": consent_status,
                    "consent_source": consent_source,
                    "reason": "Excluded: opted out / suppressed",
                }
            )
        elif is_eligible:
            eligible_contacts += 1
        else:
            excluded_contacts += 1
            reason = (
                "Excluded: missing consent source"
                if consent_status == "opted_in" and not consent_source
                else f"Excluded: consent status is '{consent_status}'"
            )
            rejected_rows.append(
                {
                    "row_number": idx,
                    "name": name,
                    "raw_phone": norm_phone,
                    "country_code": resolved_cc,
                    "consent_status": consent_status,
                    "consent_source": consent_source,
                    "reason": reason,
                }
            )

    rejected_file = _export_rejected_rows(rejected_rows, filename) if rejected_rows else None

    history = ImportHistory(
        filename=filename,
        file_type=Path(filename).suffix.lower().lstrip(".") or "unknown",
        total_rows=total_rows,
        valid_contacts=valid_contacts,
        invalid_contacts=invalid_contacts,
        duplicate_contacts=duplicate_contacts,
        eligible_contacts=eligible_contacts,
        excluded_contacts=excluded_contacts,
        rejected_file_path=rejected_file,
        group_name=target_group.name if target_group else None,
        is_demo=is_demo,
    )
    db.add(history)
    db.flush()

    log_activity(
        db,
        category="import",
        action="contacts_imported",
        severity="success" if valid_contacts > 0 else "warning",
        entity_type="import_history",
        entity_id=history.id,
        summary=f"Imported {valid_contacts}/{total_rows} contacts from {filename} ({eligible_contacts} eligible)",
        details={
            "invalid": invalid_contacts,
            "duplicates": duplicate_contacts,
            "excluded": excluded_contacts,
        },
        is_demo=is_demo,
    )

    return {
        "import_id": history.id,
        "filename": filename,
        "total_rows": total_rows,
        "valid_contacts": valid_contacts,
        "invalid_contacts": invalid_contacts,
        "duplicate_contacts": duplicate_contacts,
        "eligible_contacts": eligible_contacts,
        "excluded_contacts": excluded_contacts,
        "rejected_file": rejected_file,
        "group_id": target_group.id if target_group else None,
        "group_name": target_group.name if target_group else None,
        "contact_ids": imported_contact_ids,
    }


def generate_sample_excel_bytes() -> bytes:
    """Build a downloadable sample Excel contact template with Text-formatted phone column."""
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
    header_fill = PatternFill(start_color="075E54", end_color="075E54", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font

    sample_rows = [
        [
            "Aarav Sharma",
            "9876543210",
            "+91",
            "Demo Retail Pvt Ltd",
            "aarav@example.com",
            "Mumbai",
            "opted_in",
            "2026-01-15",
            "Website Signup Form",
            "Explicit opt-in checked",
        ],
        [
            "Priya Nair",
            "9820123456",
            "+91",
            "Sample Consulting",
            "priya@example.com",
            "Bengaluru",
            "opted_in",
            "2026-02-01",
            "Customer Onboarding Form",
            "WhatsApp updates requested",
        ],
        [
            "Rohan Verma",
            "9811122233",
            "+91",
            "Test Logistics",
            "rohan@example.com",
            "Delhi",
            "opted_out",
            "2026-02-10",
            "Reply STOP",
            "Will be excluded automatically",
        ],
        [
            "Sneha Kulkarni",
            "9765432109",
            "+91",
            "Acme Studio",
            "sneha@example.com",
            "Pune",
            "pending",
            "",
            "Pending Inquiry",
            "Not eligible until opted in",
        ],
    ]

    for r_idx, row in enumerate(sample_rows, start=2):
        for c_idx, value in enumerate(row, start=1):
            cell = ws.cell(row=r_idx, column=c_idx, value=value)
            if c_idx in (2, 3, 8):
                cell.number_format = "@"

    widths = [20, 16, 14, 24, 24, 14, 16, 14, 24, 28]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = w

    # Add instructions sheet
    info = wb.create_sheet("Instructions")
    instructions = [
        ["HK Connect – Contact Import Instructions"],
        [""],
        ["1. Format the Phone column as Text so Excel never strips digits or adds scientific notation."],
        ["2. Default Country Code is +91 when blank."],
        ["3. Mandatory for campaign eligibility: Phone + Consent Status ('opted_in') + Consent Source."],
        ["4. Contacts with 'opted_out', 'pending', or 'unknown' consent are excluded from active campaigns."],
        ["5. Never upload scraped lists or contacts without documented explicit opt-in consent."],
    ]
    for row in instructions:
        info.append(row)
    info.column_dimensions["A"].width = 88
    info["A1"].font = Font(bold=True, size=13, color="075E54")

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
