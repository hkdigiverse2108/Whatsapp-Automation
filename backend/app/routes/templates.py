import json
from pathlib import Path
from fastapi import APIRouter, Depends
from app.database import Workspace, col, get_db, check, search as match, stamp, uid
from app.schemas import TemplateCreate, TemplateUpdate
from app.utils.security import extract_template_variables
from app.services.cache import cache_del, cache_get, cache_set

router = APIRouter(prefix="/api/templates")
DB = Depends(get_db)
DEFAULT_TEMPLATES_FILE = Path(__file__).resolve().parents[1] / "data" / "HK_Connect_Templates.json"


def seed_default_templates(ws_uuid: str) -> int:
    """Seed default templates from HK_Connect_Templates.json for a new user workspace."""
    if not DEFAULT_TEMPLATES_FILE.exists():
        return 0
    if col("templates").count_documents({"ws": ws_uuid}, limit=1):
        return 0
    raw = json.loads(DEFAULT_TEMPLATES_FILE.read_text(encoding="utf-8"))
    if not isinstance(raw, list) or not raw:
        return 0
    now_iso = stamp()
    docs = []
    for item in raw:
        header = str(item.get("header") or "").strip()
        body = str(item.get("message") or item.get("body") or "").strip()
        footer = str(item.get("footer") or "").strip()
        name = str(item.get("template_name") or item.get("name") or "").strip()
        if not name or not body:
            continue
        docs.append(
            dict(
                id=uid(),
                ws=ws_uuid,
                name=name[:120],
                category=str(item.get("category") or "Utility")[:80],
                language=str(item.get("language") or "EN")[:16],
                status=str(item.get("status") or "Ready"),
                header=header[:100],
                body=body[:4096],
                footer=footer[:100],
                link=str(item.get("link_url") or item.get("link") or ""),
                link_label=str(item.get("link_label") or ""),
                include_opt_out=bool(item.get("include_opt_out", False)),
                opt_out_text=str(
                    item.get("opt_out_text")
                    or "Reply STOP to opt out of future messages."
                )[:350],
                variables_used=extract_template_variables(header + body + footer),
                created_at=now_iso,
                updated_at=now_iso,
            )
        )
    if docs:
        col("templates").insert_many(docs)
        cache_del(ws_uuid, "templates")
    sa = col("users").find_one({"role": "super_admin"}, {"workspace_uuid": 1})
    if sa and sa.get("workspace_uuid") and sa["workspace_uuid"] != ws_uuid:
        existing_names = {t["name"] for t in col("templates").find({"ws": ws_uuid}, {"name": 1})}
        extra = []
        for st in col("templates").find({"ws": sa["workspace_uuid"]}):
            if st["name"] in existing_names:
                continue
            copy_doc = {k: val for k, val in st.items() if k != "_id"}
            copy_doc["id"] = uid()
            copy_doc["ws"] = ws_uuid
            copy_doc["shared_template_id"] = st["id"]
            extra.append(copy_doc)
        if extra:
            col("templates").insert_many(extra)
            cache_del(ws_uuid, "templates")
            return len(docs) + len(extra)
    return len(docs)


def sync_super_admin_template(db, tpl_or_id, action="upsert"):
    """Propagate templates created/updated/deleted by super_admin to all other users."""
    if db.user.get("role") != "super_admin":
        return
    other_ws = [
        u["workspace_uuid"]
        for u in col("users").find(
            {"workspace_uuid": {"$ne": db.ws}}, {"workspace_uuid": 1}
        )
        if u.get("workspace_uuid")
    ]
    if not other_ws:
        return
    if action == "delete":
        col("templates").delete_many(
            {"ws": {"$in": other_ws}, "shared_template_id": tpl_or_id}
        )
        for w in other_ws:
            cache_del(w, "templates")
        return
    tpl = tpl_or_id
    fields = {
        k: val
        for k, val in tpl.items()
        if k not in ("_id", "id", "ws", "shared_template_id")
    }
    for w in other_ws:
        res = col("templates").update_one(
            {"ws": w, "shared_template_id": tpl["id"]},
            {"$set": fields},
        )
        if res.matched_count == 0:
            col("templates").insert_one(
                {
                    **fields,
                    "id": uid(),
                    "ws": w,
                    "shared_template_id": tpl["id"],
                    "created_at": tpl.get("created_at") or stamp(),
                }
            )
        cache_del(w, "templates")


def save(db, d, key=None):
    v = d.model_dump()
    v["name"] = d.name.strip()
    check(
        0 < len(v["name"]) <= 120 and 0 < len(d.body.strip()) <= 4096,
        "Enter a name and a message of up to 4,096 characters.",
    )
    check(
        len(d.category) <= 80 and len(d.opt_out_text) <= 350,
        "Category or opt-out message too long.",
    )
    v.update(
        variables_used=extract_template_variables(d.header + d.body + d.footer),
        updated_at=stamp(),
    )
    if key:
        db.change("templates", key, **v)
    else:
        key = db.insert("templates", v)["id"]
    db.log("template", "saved", "Saved " + d.name, template_id=key)
    cache_del(db.ws, "templates")
    saved = db.one("templates", key)
    sync_super_admin_template(db, saved, "upsert")
    return saved


@router.get("")
def listing(search: str = "", db: Workspace = DB):
    if not search:
        cached = cache_get(db.ws, "templates")
        if cached is not None:
            return cached
    rows = list(
        db.find(
            "templates",
            match(search, "name body category header footer language status"),
        ).sort("updated_at", -1)
    )
    if not search:
        cache_set(db.ws, "templates", rows, ttl=60)
    return rows


@router.post("", status_code=201)
def create(d: TemplateCreate, db: Workspace = DB):
    with db.atomic():
        return save(db, d)


@router.put("/{key}")
def update(key: int, d: TemplateUpdate, db: Workspace = DB):
    with db.atomic():
        return save(
            db,
            TemplateCreate(
                **{**db.one("templates", key), **d.model_dump(exclude_none=True)}
            ),
            key,
        )


@router.post("/{key}/duplicate")
def copy(key: int, db: Workspace = DB):
    with db.atomic():
        d = TemplateCreate(**db.one("templates", key))
        d.name = d.name[:113] + " (copy)"
        return save(db, d)


@router.delete("/{key}")
def delete(key: int, db: Workspace = DB):
    with db.atomic():
        db.delete("templates", dict(id=key))
        db.log("template", "deleted", "Deleted template", template_id=key)
    cache_del(db.ws, "templates")
    sync_super_admin_template(db, key, "delete")
    return {"ok": True}
