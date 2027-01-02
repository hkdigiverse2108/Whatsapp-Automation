import io, csv, json, re
from typing import Literal
import httpx
from fastapi import APIRouter, Depends, HTTPException, Form, UploadFile, Response
from pydantic import BaseModel, Field
import openpyxl
from app.database import Workspace, get_db, check, uid, stamp, search
from app.schemas import ContactCreate, ContactUpdate, GroupCreate, ConsentUpdateRequest
from app.services.contact_service import (
    preview_upload,
    blank_import_workbook,
    read_spreadsheet_rows,
    STANDARD_FIELDS,
)
from app.services.consent_service import normalize_consent_status
from app.utils.phone import normalize_phone
from app.utils.security import sanitize_csv_cell, safe_filename

router = APIRouter(prefix="/api")
DB = Depends(get_db)


def download(data, name):
    return Response(
        data,
        media_type="text/csv"
        if name.endswith(".csv")
        else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


def export_rows(rows, fields, name, fmt="csv"):
    check(fmt in ["xlsx", "csv"])
    if fmt == "csv":
        out = io.StringIO()
        write = csv.writer(out).writerow
    else:
        wb = openpyxl.Workbook(write_only=True)
        write = wb.create_sheet().append
    write(fields)
    for r in rows:
        write([sanitize_csv_cell(r.get(k, "")) for k in fields])
    if fmt == "xlsx":
        out = io.BytesIO()
        wb.save(out)
        return download(out.getvalue(), name + ".xlsx")
    return download(out.getvalue().encode("utf-8-sig"), name + ".csv")


def block(db, phone):
    if not db.one("blocked", {"phone": phone}, False):
        db.insert("blocked", dict(phone=phone))
    db.change(
        "contacts",
        {"phone": phone},
        eligible=False,
        consent_status="opted_out",
        consent_verified=False,
    )


def clean(db, values, blocked=None):
    v = {k: x.strip() if isinstance(x, str) else x for k, x in values.items()}
    check(
        all(len(x) <= 2000 for x in v.values() if isinstance(x, str)),
        "Contact field too long.",
    )
    phone, cc, err = normalize_phone(
        v["phone"], v.get("country_code"), db.prefs["default_country_code"]
    )
    check(phone, err)
    email = (v.get("email") or "").strip().lower()
    if email:
        check(
            ".." not in email
            and re.fullmatch(
                r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}",
                email,
            ),
            "Enter a valid email address.",
        )
    v["email"] = email
    status = normalize_consent_status(v["consent_status"])
    if blocked is None:
        blocked = {phone} if db.one("blocked", {"phone": phone}, False) else set()
    if phone in blocked:
        status = "opted_out"
    eligible = status == "opted_in" and bool(v["consent_source"])
    check(status != "opted_in" or eligible, "Enter the documented opt-in source.")
    v.update(
        phone=phone,
        raw_phone=v["phone"],
        country_code=cc,
        consent_status=status,
        consent_verified=eligible,
        eligible=eligible,
        updated_at=stamp(),
    )
    return v


def save(db, v, key=None):
    groups = set(v["group_ids"])
    check(
        not groups or db.count("groups", {"id": {"$in": list(groups)}}) == len(groups),
        "Group not found.",
    )
    row = clean(db, v)
    if key:
        db.change("contacts", key, **row)
    else:
        key = db.insert("contacts", row)["id"]
    if row["consent_status"] == "opted_out":
        block(db, row["phone"])
    db.insert(
        "consents",
        dict(
            contact_id=key,
            status=row["consent_status"],
            source=row["consent_source"],
            actor_id=db.user["id"],
        ),
    )
    db.log(
        "consent",
        "contact",
        "Contact saved",
        contact_id=key,
        status=row["consent_status"],
    )
    return db.one("contacts", key)


@router.get("/contacts")
def contacts(
    search: str = "",
    consent_status: str = "all",
    group_id: int | None = None,
    page: int = 1,
    page_size: int = 25,
    db: Workspace = DB,
):
    check(page >= 1 and 1 <= page_size <= 500)
    q = contact_search(search, "phone name company city tags email")
    if consent_status not in ("", "all"):
        q["consent_status"] = consent_status
    if group_id:
        q["group_ids"] = group_id
    return {
        "total": db.count("contacts", q),
        "items": list(
            db.find("contacts", q)
            .sort([("created_at", -1), ("id", 1)])
            .skip((page - 1) * page_size)
            .limit(page_size)
        ),
    }


contact_search = search


@router.post("/contacts", status_code=201)
def create(d: ContactCreate, db: Workspace = DB):
    with db.atomic():
        return save(db, d.model_dump())


def edit(db, key, values):
    old = db.one("contacts", key)
    if (
        values.get("phone", old["phone"]) != old["phone"]
        and "consent_source" not in values
    ):
        values.update(consent_status="pending", consent_source="")
    return save(db, ContactCreate.model_validate({**old, **values}).model_dump(), key)


@router.put("/contacts/{key}")
def update(key: int, d: ContactUpdate, db: Workspace = DB):
    with db.atomic():
        return edit(db, key, d.model_dump(exclude_none=True))


@router.post("/contacts/{key}/consent")
def consent(key: int, d: ConsentUpdateRequest, db: Workspace = DB):
    with db.atomic():
        return edit(
            db,
            key,
            dict(
                consent_status=d.status,
                consent_source=d.source,
                consent_date=d.consent_date,
            ),
        )


@router.get("/contacts/{key}/consent-history")
def history(key: int, db: Workspace = DB):
    return list(db.find("consents", dict(contact_id=key)))


@router.delete("/contacts/{key}")
def delete(key: int, db: Workspace = DB):
    with db.atomic():
        db.one("contacts", key)
        db.delete("contacts", dict(id=key))
        db.log("consent", "deleted", "Contact removed", contact_id=key)
    return {"ok": True}


@router.get("/groups")
def groups(db: Workspace = DB):
    data = {
        g["id"]: {**g, "total_members": 0, "eligible_members": 0}
        for g in db.find("groups")
    }
    for c in db.find("contacts", {}, {"group_ids": 1, "eligible": 1}):
        for gid in set(c["group_ids"]):
            if gid in data:
                data[gid]["total_members"] += 1
                data[gid]["eligible_members"] += int(c["eligible"])
    return list(data.values())


def new_group(db, d):
    name = d.name.strip()
    check(0 < len(name) <= 100, "Enter a group name up to 100 characters.")
    return db.insert(
        "groups",
        dict(name=name, key=name.casefold(), color=d.color, description=d.description),
    )


@router.post("/groups", status_code=201)
def create_group(d: GroupCreate, db: Workspace = DB):
    with db.atomic():
        return new_group(db, d)


@router.delete("/groups/{gid}")
def delete_group(gid: int, db: Workspace = DB):
    with db.atomic():
        db.delete("groups", dict(id=gid))
        db.update("contacts", dict(group_ids=gid), {"$pull": {"group_ids": gid}})
    return {"ok": True}


class Members(BaseModel):
    contact_ids: list[int]
    remove: bool = False


@router.post("/groups/{gid}/members")
def members(gid: int, d: Members, db: Workspace = DB):
    with db.atomic():
        db.one("groups", gid)
        return {
            "changed": db.update(
                "contacts",
                {"id": {"$in": d.contact_ids}},
                {"$pull" if d.remove else "$addToSet": {"group_ids": gid}},
            )
        }


@router.get("/contacts/export")
def export(db: Workspace = DB):
    return export_rows(db.find("contacts"), STANDARD_FIELDS + ["tags"], "contacts")


@router.get("/contacts/import-template")
def blank_template():
    return download(blank_import_workbook(), "contacts-template.xlsx")


def read(file, preview=False):
    data = file.file.read(15000001)
    check(0 < len(data) <= 15000000, "Select a valid file up to 15 MB.")
    try:
        return (preview_upload if preview else read_spreadsheet_rows)(
            data, file.filename
        )
    except Exception:
        raise HTTPException(422, "Check CSV or Excel format and the 50,000 row limit.")


@router.post("/contacts/preview-upload")
def preview(file: UploadFile):
    return read(file, True)


def bulk(db, rows, group=None, manual=False):
    known = {
        x["phone"]: x
        for x in db.find("contacts", {}, {"phone": 1, "id": 1, "eligible": 1})
    }
    blocked = {x["phone"] for x in db.find("blocked")}
    ids = []
    seen = set()
    bad = []
    added = []
    duplicates = 0
    events = []
    existing = []
    for idx, v in enumerate(rows, 1):
        try:
            row = clean(db, ContactCreate(**v).model_dump(), blocked)
        except HTTPException as e:
            bad.append(dict(row=idx, phone=v["phone"][:100], reason=e.detail))
            continue
        phone = row["phone"]
        if phone in seen or phone in known:
            duplicates += 1
            if not manual and row["consent_status"] == "opted_out":
                blocked.add(phone)
                block(db, phone)
            if phone in seen:
                continue
            if group:
                existing.append(known[phone]["id"])
            if manual and not known[phone]["eligible"]:
                bad.append(
                    dict(
                        row=idx, phone=phone, reason="Existing contact is not opted in"
                    )
                )
            elif known[phone]["eligible"] and phone not in blocked:
                ids.append(known[phone]["id"])
            seen.add(phone)
            continue
        seen.add(phone)
        if manual and phone in blocked:
            bad.append(dict(row=idx, phone=phone, reason="Opted out"))
            continue
        if row["consent_status"] == "opted_out" and phone not in blocked:
            block(db, phone)
            blocked.add(phone)
        row.update(id=uid(), created_at=stamp(), group_ids=[group] if group else [])
        added.append(row)
        if row["eligible"]:
            ids.append(row["id"])
    for row in added:
        if row["phone"] in blocked:
            row.update(
                eligible=False, consent_status="opted_out", consent_verified=False
            )
        events.append(
            dict(
                contact_id=row["id"],
                created_at=stamp(),
                status=row["consent_status"],
                source=row["consent_source"],
                actor_id=db.user["id"],
            )
        )
    db.many("contacts", added)
    db.many("consents", events)
    if existing:
        db.update(
            "contacts", {"id": {"$in": existing}}, {"$addToSet": {"group_ids": group}}
        )
    return ids, bad, len(added), duplicates, sum(int(x["eligible"]) for x in added)


class Numbers(BaseModel):
    text: str = Field(max_length=250000)
    source: str = Field(max_length=200)


class WhatsappContactItem(BaseModel):
    name: str = Field(default="", max_length=120)
    phone: str = Field(max_length=40)


class WhatsappImport(BaseModel):
    contacts: list[WhatsappContactItem] = Field(min_length=1, max_length=10000)
    group_id: int | None = None
    consent_status: Literal["opted_in", "pending"] = "opted_in"
    consent_source: str = Field(default="WhatsApp directory", max_length=200)


@router.post("/contacts/whatsapp-import")
def whatsapp_import(d: WhatsappImport, db: Workspace = DB):
    if d.group_id is not None:
        db.one("groups", d.group_id)
    source = d.consent_source.strip() or "WhatsApp directory"
    with db.atomic():
        ids, bad, n, dup, _ = bulk(
            db,
            [
                dict(
                    name=c.name.strip(),
                    phone=c.phone.strip(),
                    consent_status=d.consent_status,
                    consent_source=source,
                )
                for c in d.contacts
            ],
            group=d.group_id,
            manual=True,
        )
        db.log("import", "whatsapp", f"Added {n} contacts from WhatsApp ({dup} duplicates)")
    return dict(ids=ids, issues=bad, added=n, duplicates=dup)


@router.post("/contacts/numbers")
def numbers(d: Numbers, db: Workspace = DB):
    entries = [s.strip() for s in re.split("[,;\n\r\t，]+", d.text) if s.strip()]
    check(
        d.source.strip() and 1 <= len(entries) <= 10000,
        "Enter a consent source and 1–10,000 numbers.",
    )
    with db.atomic():
        ids, bad, n, dup, _ = bulk(
            db,
            [
                dict(phone=s, consent_status="opted_in", consent_source=d.source)
                for s in entries
            ],
            manual=True,
        )
        db.log("import", "numbers", f"{n} contacts added, {len(ids)} selected")
    return dict(ids=ids, issues=bad, added=n, duplicates=dup)


@router.post("/contacts/import")
def upload(
    file: UploadFile,
    column_mapping: str = Form(...),
    group_name: str = Form(""),
    db: Workspace = DB,
):
    headers, rows = read(file)
    try:
        m = json.loads(column_mapping)
    except ValueError:
        m = {}
    check(
        isinstance(m, dict)
        and m.get("phone") in headers
        and all(isinstance(v, str) for v in m.values()),
        "Map the phone column.",
    )
    name = group_name.strip()
    with db.atomic():
        group = (
            (
                db.one("groups", dict(key=name.casefold()), False)
                or new_group(db, GroupCreate(name=name))
            )
            if name
            else {}
        )
        data = [{k: r.get(m.get(k), "") or "" for k in STANDARD_FIELDS} for r in rows]
        _, bad, n, dup, eligible = bulk(db, data, group.get("id"))
        key = uid()
        db.many("rejected", [dict(import_id=key, **x) for x in bad])
        result = db.insert(
            "imports",
            dict(
                id=key,
                import_id=key,
                filename=safe_filename(file.filename),
                total_rows=len(rows),
                valid_contacts=n,
                eligible_contacts=eligible,
                invalid_contacts=len(bad),
                duplicate_contacts=dup,
                excluded_contacts=n - eligible,
                rejected_file=str(key) if bad else None,
                group_id=group.get("id"),
                group_name=name,
                imported_at=stamp(),
            ),
        )
        db.log("import", "upload", f"{n} contacts imported", import_id=key)
        return result


class GoogleSheetPreviewRequest(BaseModel):
    url: str = Field(min_length=10, max_length=1000)


class GoogleSheetImportRequest(BaseModel):
    url: str = Field(min_length=10, max_length=1000)
    column_mapping: dict[str, str]
    group_name: str = ""


def fetch_google_sheet_csv(url: str) -> bytes:
    m = re.search(r"/spreadsheets/d/([a-zA-Z0-9_-]+)", url.strip())
    check(m, "Enter a valid Google Sheets URL (https://docs.google.com/spreadsheets/d/...).")
    sheet_id = m.group(1)
    gid_match = re.search(r"[?&#]gid=(\d+)", url)
    export_url = f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv"
    if gid_match:
        export_url += f"&gid={gid_match.group(1)}"
    try:
        r = httpx.get(export_url, follow_redirects=True, timeout=15)
    except httpx.HTTPError:
        raise HTTPException(502, "Could not reach Google Sheets. Check your internet connection.")
    ctype = (r.headers.get("content-type") or "").lower()
    check(
        r.is_success and "text/html" not in ctype and not r.content.lstrip().startswith(b"<"),
        "Could not access this Google Sheet. Set sharing to 'Anyone with the link can view' and try again.",
    )
    check(len(r.content) <= 10 * 1024 * 1024, "Google Sheet exceeds 10 MB limit.")
    return r.content


@router.post("/contacts/google-sheet/preview")
def google_sheet_preview(d: GoogleSheetPreviewRequest, db: Workspace = DB):
    raw = fetch_google_sheet_csv(d.url)
    return preview_upload(raw, "google_sheet.csv")


@router.post("/contacts/google-sheet/import")
def google_sheet_import(d: GoogleSheetImportRequest, db: Workspace = DB):
    raw = fetch_google_sheet_csv(d.url)
    headers, rows = read_spreadsheet_rows(raw, "google_sheet.csv")
    m = d.column_mapping
    check(
        isinstance(m, dict)
        and m.get("phone") in headers
        and all(isinstance(v, str) for v in m.values()),
        "Map the phone column.",
    )
    name = d.group_name.strip()
    with db.atomic():
        group = (
            (
                db.one("groups", dict(key=name.casefold()), False)
                or new_group(db, GroupCreate(name=name))
            )
            if name
            else {}
        )
        data = [{k: r.get(m.get(k), "") or "" for k in STANDARD_FIELDS} for r in rows]
        _, bad, n, dup, eligible = bulk(db, data, group.get("id"))
        key = uid()
        db.many("rejected", [dict(import_id=key, **x) for x in bad])
        result = db.insert(
            "imports",
            dict(
                id=key,
                import_id=key,
                filename="Google Sheet",
                total_rows=len(rows),
                valid_contacts=n,
                eligible_contacts=eligible,
                invalid_contacts=len(bad),
                duplicate_contacts=dup,
                excluded_contacts=n - eligible,
                rejected_file=str(key) if bad else None,
                group_id=group.get("id"),
                group_name=name,
                imported_at=stamp(),
            ),
        )
        db.log("import", "google_sheet", f"{n} contacts imported from Google Sheet", import_id=key)
        return result


@router.get("/imports/history")
def imports(db: Workspace = DB):
    return list(db.find("imports").sort("created_at", -1))


@router.get("/imports/rejected/{key}")
def rejected(key: int, db: Workspace = DB):
    return export_rows(
        db.find("rejected", dict(import_id=key)), ["row", "phone", "reason"], "rejected"
    )


@router.get("/contacts/audience")
def audience(db: Workspace = DB):
    fields = {
        "_id": 0,
        "id": 1,
        "phone": 1,
        "name": 1,
        "company": 1,
        "email": 1,
        "group_ids": 1,
        "city": 1,
    }
    return list(
        db.find("contacts", {"consent_status": {"$ne": "opted_out"}}, fields).sort(
            "name", 1
        )
    )
