"""Automated test suite covering HK Connect's 22 acceptance criteria."""
from __future__ import annotations

import io
import os
import sys
from datetime import timedelta
from pathlib import Path

import openpyxl
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app import database  # noqa: E402
from app.database import Base, SessionLocal, reconfigure_database  # noqa: E402
from app.main import app  # noqa: E402
from app.migrations import run_migrations  # noqa: E402
from app.models import Batch, BatchContact, Campaign, Contact  # noqa: E402
from app.services.backup_service import create_backup, restore_backup  # noqa: E402
from app.services.batch_service import (  # noqa: E402
    pause_batch,
    prepare_next_contact,
    record_contact_outcome,
    simulate_demo_progress,
    start_or_resume_batch,
)
from app.services.browser_service import browser_service  # noqa: E402
from app.services.campaign_service import create_campaign_with_batches  # noqa: E402
from app.services.contact_service import import_contacts_from_file  # noqa: E402
from app.services.demo_service import seed_demo_data  # noqa: E402
from app.services.settings_service import get_timezone, set_setting  # noqa: E402
from app.utils.phone import mask_phone, normalize_phone  # noqa: E402
from app.utils.security import sanitize_csv_cell  # noqa: E402
from app.utils.timezone import parse_iso_date, today_str  # noqa: E402
from sqlalchemy import select  # noqa: E402


@pytest.fixture()
def isolated_db(tmp_path: Path):
    test_db = tmp_path / "test_hk_connect.db"
    os.environ["HK_CONNECT_DB_PATH"] = str(test_db)
    reconfigure_database(test_db)
    Base.metadata.drop_all(bind=database.engine)
    run_migrations()
    yield test_db
    database.engine.dispose()


def _make_xlsx_bytes(rows: list[list[str]]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(
        ["Name", "Phone", "Country Code", "Company", "Email", "City", "Consent Status", "Consent Date", "Consent Source", "Notes"]
    )
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_phone_normalization_and_validation():
    p, cc, err = normalize_phone("9876543210")
    assert err is None and p == "+919876543210" and cc == "+91"

    p2, _, err2 = normalize_phone("09876543210")
    assert err2 is None and p2 == "+919876543210"

    p3, _, err3 = normalize_phone("9.19876E+11")
    assert p3 is None and err3 is not None

    p4, _, err4 = normalize_phone("12345")
    assert p4 is None and err4 is not None

    assert "••••" in mask_phone("+919876543210")
    assert sanitize_csv_cell("=SUM(A1:A2)").startswith("'")
    assert sanitize_csv_cell("+919876543210") == "+919876543210"


def test_import_1000_contacts_and_generate_15_batches(isolated_db):
    rows = [
        [
            f"User {i+1}",
            f"9100{i:06d}",
            "+91",
            "Test Co",
            f"u{i}@example.invalid",
            "Mumbai",
            "opted_in",
            "2026-01-10",
            "Web Form",
            "",
        ]
        for i in range(1000)
    ]
    # Add invalid phone + duplicate + opted-out rows to confirm rejection/exclusion
    rows.append(["Bad Phone", "123", "+91", "Bad Co", "", "Delhi", "opted_in", "2026-01-10", "Form", ""])
    rows.append(["Duplicate", "9100000000", "+91", "Dup Co", "", "Delhi", "opted_in", "2026-01-10", "Form", ""])
    rows.append(["OptOut", "9899999991", "+91", "Out Co", "", "Pune", "opted_out", "2026-01-10", "Reply STOP", ""])

    xlsx = _make_xlsx_bytes(rows)
    with SessionLocal() as db:
        summary = import_contacts_from_file(db, file_bytes=xlsx, filename="bulk_1000.xlsx", group_name="Bulk 1000")
        db.commit()

        assert summary["total_rows"] == 1003
        assert summary["eligible_contacts"] == 1000
        assert summary["invalid_contacts"] == 1
        assert summary["duplicate_contacts"] == 1
        assert summary["rejected_file"] is not None

        camp = create_campaign_with_batches(
            db,
            name="1000 Contact Campaign",
            daily_limit=70,
            message_body="Hi {{name}}, update from {{company}}!",
            group_id=summary["group_id"],
        )
        db.commit()

        batches = camp["batches"]
        # Criteria 3, 4, 5: Exactly 15 batches: first 14 have 70, last has 20
        assert len(batches) == 15
        for idx in range(14):
            assert batches[idx]["total_contacts"] == 70
        assert batches[14]["total_contacts"] == 20

        # Criterion 6: Zero duplicate contacts across batches
        all_cids = list(
            db.scalars(select(BatchContact.contact_id).where(BatchContact.campaign_id == camp["id"])).all()
        )
        assert len(all_cids) == 1000
        assert len(set(all_cids)) == 1000


def test_process_40_restart_and_resume_remaining_30(isolated_db):
    with SessionLocal() as db:
        seed_demo_data(db)
        db.commit()

        b1 = db.scalar(select(Batch).where(Batch.is_demo.is_(True), Batch.day_number == 1))
        assert b1 is not None
        bcs = db.scalars(select(BatchContact).where(BatchContact.batch_id == b1.id)).all()
        processed = sum(1 for bc in bcs if bc.status != "pending")
        pending = sum(1 for bc in bcs if bc.status == "pending")
        assert processed == 40
        assert pending == 30

        # Simulate full app restart by disposing & re-binding DB engine
        reconfigure_database(isolated_db)

    with SessionLocal() as db:
        b1_after = db.scalar(select(Batch).where(Batch.is_demo.is_(True), Batch.day_number == 1))
        assert b1_after is not None
        res = simulate_demo_progress(db, b1_after, count=30, failure_rate=0.05)
        db.commit()
        assert res["processed_now"] == 30
        assert res["batch"]["status"] == "completed"
        assert res["batch"]["pending_contacts"] == 0


def test_future_batch_locked_and_daily_quota_enforced(isolated_db):
    with SessionLocal() as db:
        seed_demo_data(db)
        set_setting(db, "overall_daily_limit", 50)
        db.commit()

        # Criterion 10: Day 2 (future date) cannot start
        b2 = db.scalar(select(Batch).where(Batch.is_demo.is_(True), Batch.day_number == 2))
        assert b2 is not None
        with pytest.raises(ValueError, match="locked"):
            start_or_resume_batch(db, b2)

        # Criterion 9 & 16: Overall daily workload limit (50) cannot be exceeded (40 already done)
        b1 = db.scalar(select(Batch).where(Batch.is_demo.is_(True), Batch.day_number == 1))
        assert b1 is not None
        res = simulate_demo_progress(db, b1, count=25, failure_rate=0.0)
        db.commit()
        assert res["processed_now"] == 10
        assert res["allowance"]["remaining"] == 0
        assert res["batch"]["status"] == "paused"


def test_whatsapp_disconnect_pauses_and_needs_review_and_opted_out(isolated_db):
    with SessionLocal() as db:
        # Create 3 opted-in contacts + 1 opted-out
        c1 = Contact(name="Alice", phone="+919876543201", consent_status="opted_in", consent_source="Form", consent_verified=True)
        c2 = Contact(name="Bob", phone="+919876543202", consent_status="opted_in", consent_source="Form", consent_verified=True)
        c3 = Contact(name="Charlie", phone="+919876543203", consent_status="opted_out", consent_source="STOP", consent_verified=False)
        db.add_all([c1, c2, c3])
        db.flush()

        camp = create_campaign_with_batches(
            db,
            name="Live Test Campaign",
            daily_limit=10,
            message_body="Hello {{name}}",
            contact_ids=[c1.id, c2.id, c3.id],
            is_demo=False,
        )
        assert camp["eligible_contacts"] == 2
        assert camp["excluded_contacts"] == 1

        batch_id = camp["batches"][0]["id"]
        batch = db.get(Batch, batch_id)
        assert batch is not None

        # Cannot start without WhatsApp confirmation
        with pytest.raises(ValueError, match="not connected"):
            start_or_resume_batch(db, batch)

        # Confirm WhatsApp session
        browser_service.confirm_connected(db, notes="test")
        start_or_resume_batch(db, batch)

        # Prepare first contact & mark needs_review
        nxt = prepare_next_contact(db, batch)
        assert nxt["done"] is False
        bc1 = db.get(BatchContact, nxt["batch_contact_id"])
        assert bc1 is not None
        record_contact_outcome(db, bc1, outcome="needs_review", error_reason="Uncertain outcome")

        # Next call must NOT auto-retry bc1; it moves to Bob
        nxt2 = prepare_next_contact(db, batch)
        assert nxt2["contact_id"] == c2.id

        # Disconnecting WhatsApp auto-pauses active batch (Criterion 13)
        browser_service.mark_disconnected(db, expired=False)
        db.refresh(batch)
        assert batch.status == "paused"


def test_backup_restore_and_api_endpoints(isolated_db):
    with SessionLocal() as db:
        seed_demo_data(db)
        db.commit()
        bak = create_backup(db, backup_type="manual", notes="test backup")
        db.commit()
        assert Path(bak["file_path"]).exists()

        # Restore verifies integrity and succeeds
        res = restore_backup(db, bak["id"])
        assert res["restored"] is True

    client = TestClient(app)
    assert client.get("/api/health").status_code == 200

    dash = client.get("/api/dashboard?demo=true")
    assert dash.status_code == 200
    assert dash.json()["cards"]["eligible_contacts"] == 1000

    xlsx_resp = client.get("/api/reports/export?fmt=xlsx&demo=true")
    assert xlsx_resp.status_code == 200
    assert xlsx_resp.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert len(xlsx_resp.content) > 1000

    sample_resp = client.get("/api/contacts/sample-template")
    assert sample_resp.status_code == 200
    assert len(sample_resp.content) > 1000
