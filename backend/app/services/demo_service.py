"""Isolated Demo Mode generator with 1,000 synthetic opted-in contacts & 15 batches.

Demo Mode NEVER launches Chrome or contacts WhatsApp Web.
"""
from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models import (
    ActivityLog,
    Batch,
    Campaign,
    ConsentRecord,
    Contact,
    ContactGroup,
    ContactGroupMember,
    DailyUsage,
    MessageTemplate,
    SuppressionEntry,
)
from app.services.batch_service import simulate_demo_progress
from app.services.campaign_service import create_campaign_with_batches
from app.services.settings_service import get_timezone, log_activity, set_setting
from app.utils.timezone import parse_iso_date, today_str


FIRST_NAMES = [
    "Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan", "Krishna", "Ishaan",
    "Ananya", "Diya", "Saanvi", "Aadhya", "Pari", "Kiara", "Myra", "Sara", "Riya", "Kavya",
    "Rohan", "Karan", "Neha", "Priya", "Vikram", "Pooja", "Rahul", "Sneha", "Amit", "Nisha",
]
LAST_NAMES = [
    "Sharma", "Verma", "Patel", "Nair", "Iyer", "Reddy", "Kulkarni", "Joshi", "Mehta", "Gupta",
    "Singh", "Desai", "Chopra", "Bhat", "Malhotra", "Kapoor", "Rao", "Das", "Bose", "Menon",
]
COMPANIES = [
    "Demo Retail Pvt Ltd", "Sample Studio", "Synthetic Tech Labs", "Mockup Logistics", "Example Foods",
    "Test Consulting", "Preview Interiors", "Sandbox Media", "Virtual Healthcare", "Trial Motors",
]
CITIES = ["Mumbai", "Bengaluru", "Delhi", "Pune", "Hyderabad", "Chennai", "Ahmedabad", "Kolkata", "Jaipur", "Surat"]


def seed_demo_data(db: Session) -> dict[str, Any]:
    """Seed exactly 1,000 synthetic opted-in contacts, daily limit 70 → 15 batches (14×70 + 1×20)."""
    existing_count = db.scalar(select(func.count(Contact.id)).where(Contact.is_demo.is_(True))) or 0
    if existing_count >= 1000:
        set_setting(db, "demo_mode", True)
        db.flush()
        return {"already_seeded": True, "contacts_count": existing_count}

    # Clear any partial demo records first
    clear_demo_data(db, keep_mode=True)

    tz = get_timezone(db)
    today = today_str(tz)

    group = ContactGroup(
        name="Demo 1,000 Opted-In Contacts",
        description="Synthetic opted-in audience for testing 15-batch day-wise scheduling (no real numbers).",
        color="#25D366",
        is_demo=True,
    )
    db.add(group)
    db.flush()

    contacts: list[Contact] = []
    members: list[ContactGroupMember] = []
    consent_recs: list[ConsentRecord] = []

    # Generate 1,000 deterministic synthetic Indian-format test numbers (+919000000000 .. +919000000999)
    for i in range(1000):
        fn = FIRST_NAMES[i % len(FIRST_NAMES)]
        ln = LAST_NAMES[(i // len(FIRST_NAMES)) % len(LAST_NAMES)]
        phone = f"+919000{i:06d}"
        c = Contact(
            name=f"{fn} {ln}",
            phone=phone,
            raw_phone=f"9000{i:06d}",
            country_code="+91",
            company=COMPANIES[i % len(COMPANIES)],
            email=f"demo{i+1}@example.invalid",
            city=CITIES[i % len(CITIES)],
            consent_status="opted_in",
            consent_date=(parse_iso_date(today) - timedelta(days=30 - (i % 25))).isoformat(),
            consent_source="Synthetic Demo Opt-in Form",
            consent_verified=True,
            notes="Synthetic demo contact — never contacted on WhatsApp",
            tags="demo,synthetic",
            is_demo=True,
        )
        db.add(c)
        contacts.append(c)

    db.flush()
    for c in contacts:
        members.append(ContactGroupMember(group_id=group.id, contact_id=c.id))
        consent_recs.append(
            ConsentRecord(
                contact_id=c.id,
                status="opted_in",
                consent_date=c.consent_date,
                source="Synthetic Demo Opt-in Form",
                verified_by="demo_seeder",
                notes="Synthetic dataset",
            )
        )
    db.add_all(members)
    db.add_all(consent_recs)

    # Add 5 synthetic opted-out records in suppression list for realistic dashboard distribution
    for k in range(5):
        p = f"+919099{k:06d}"
        sup_c = Contact(
            name=f"Demo OptedOut {k+1}",
            phone=p,
            raw_phone=f"9099{k:06d}",
            country_code="+91",
            company="Excluded Demo Corp",
            city=CITIES[k],
            consent_status="opted_out",
            consent_source="Demo Reply STOP",
            consent_verified=False,
            is_demo=True,
        )
        db.add(sup_c)
        db.flush()
        db.add(
            SuppressionEntry(
                phone=p,
                contact_id=sup_c.id,
                reason="Simulated unsubscribe in Demo Mode",
                source="demo",
                is_demo=True,
            )
        )

    # Demo templates
    tpl = MessageTemplate(
        name="Demo Client Follow-up",
        category="Customer Follow-up",
        body="Hi {{name}}, thank you for opting in to updates from {{company}} in {{city}}. Let us know if you would like to schedule a quick demo!",
        include_opt_out=True,
        opt_out_text="Reply STOP to opt out of future messages.",
        variables_used="name,company,city",
        is_demo=True,
    )
    tpl2 = MessageTemplate(
        name="Demo Service Update",
        category="Service Update",
        body="Hello {{name}}, here is a sample service update for {{company}} prepared inside HK Connect Demo Mode.",
        include_opt_out=False,
        variables_used="name,company",
        is_demo=True,
    )
    db.add_all([tpl, tpl2])
    db.flush()

    # Main 1,000-contact campaign with daily limit 70 -> exactly 15 batches (14x70 + 1x20)
    create_campaign_with_batches(
        db,
        name="HK Digiverse Client Follow-up (Demo)",
        client_name="HK Digiverse (Demo)",
        description="Demonstrates automatic 15-batch generation for 1,000 opted-in contacts at 70 contacts/day.",
        campaign_type="Customer Follow-up",
        start_date=today,
        daily_limit=70,
        skip_weekends=False,
        message_body=tpl.body,
        template_id=tpl.id,
        template_name=tpl.name,
        include_opt_out=True,
        opt_out_text=tpl.opt_out_text,
        group_id=group.id,
        is_demo=True,
    )

    # Simulate partial progress (40 contacts) on Day 1 batch to showcase resume & reports immediately
    first_batch = db.scalar(
        select(Batch).where(Batch.is_demo.is_(True), Batch.day_number == 1).limit(1)
    )
    if first_batch:
        simulate_demo_progress(db, first_batch, count=40, failure_rate=0.05)

    set_setting(db, "demo_mode", True)
    log_activity(
        db,
        category="system",
        action="demo_seeded",
        severity="success",
        summary="Seeded Demo Mode: 1,000 synthetic opted-in contacts → 15 batches (daily limit 70), 40 simulated on Day 1",
        is_demo=True,
    )
    db.flush()
    return {
        "seeded": True,
        "contacts_count": 1000,
        "daily_limit": 70,
        "total_batches": 15,
        "simulated_on_day_1": 40,
    }


def clear_demo_data(db: Session, *, keep_mode: bool = False) -> None:
    db.execute(delete(Campaign).where(Campaign.is_demo.is_(True)))
    db.execute(delete(ContactGroup).where(ContactGroup.is_demo.is_(True)))
    db.execute(delete(SuppressionEntry).where(SuppressionEntry.is_demo.is_(True)))
    db.execute(delete(Contact).where(Contact.is_demo.is_(True)))
    db.execute(delete(MessageTemplate).where(MessageTemplate.is_demo.is_(True)))
    db.execute(delete(DailyUsage).where(DailyUsage.is_demo.is_(True)))
    db.execute(delete(ActivityLog).where(ActivityLog.is_demo.is_(True)))
    if not keep_mode:
        set_setting(db, "demo_mode", False)
    db.flush()
