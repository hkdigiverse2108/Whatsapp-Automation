from fastapi import APIRouter, Depends
from app.database import Workspace, get_db, check, search as match, stamp
from app.schemas import TemplateCreate, TemplateUpdate
from app.utils.security import extract_template_variables
from app.services.cache import cache_del, cache_get, cache_set

router = APIRouter(prefix="/api/templates")
DB = Depends(get_db)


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
    return db.one("templates", key)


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
    return {"ok": True}
