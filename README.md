# HK Connect – WhatsApp Campaign Manager

A local-first Windows desktop web application for consent-based WhatsApp Web campaign management, Excel contact import, automatic day-wise batching, persistent recovery, and reporting.

> **No Meta Cloud API. No paid messaging API. No external hosting.** Runs 100% locally on Windows 10/11 at `http://localhost:8000` (bound strictly to `127.0.0.1`).

---

## Core Features

1. **Dashboard** — Live KPI cards, 4 Recharts visualizations (daily/weekly activity, campaign completion, sent vs failed, eligibility distribution), Today's Batch card, quota tracker, and recent activity.
2. **WhatsApp Connection** — Launches the official `https://web.whatsapp.com` inside a dedicated local Google Chrome profile (`storage/browser-profile/`) with standard QR code login. Never extracts cookies, OTPs, or passwords.
3. **Contacts & Consent Management** — Drag-and-drop `.xlsx`/`.csv` import, column mapping, phone normalization (default `+91`), string-safe storage (no scientific notation), duplicate & invalid detection, downloadable sample Excel template, rejected-rows `.xlsx` download, groups, full consent audit trail, and global opt-out suppression list.
4. **Campaign Creation Wizard (5 Steps)** — Details → Contact group selection → Message editor with `{{name}}`, `{{phone}}`, `{{company}}`, `{{city}}` + emojis + saved template + immutable message version snapshot → Daily limit (`25`, `50`, `70`, `100`, or custom) + optional weekend skipping → Review & Confirm.
5. **Automatic Day-Wise Batching** — `Total Batches = ceil(Eligible Contacts / Daily Limit)`. Example: **1,000 contacts ÷ 70/day = 15 batches** (Days 1–14: 70 each, Day 15: 20). Zero duplicates across batches, future batches locked until their planned date (`Asia/Kolkata` default).
6. **Daily Batch Management & Recovery** — Start/Pause/Resume/Stop, atomic SQLite transactions, single active batch per WhatsApp session, overall daily workload limit across campaigns, contact-by-contact human-confirmed workflow, automatic pause on disconnection, and safe resume after app restart.
7. **Message Templates** — Create, edit, duplicate, search, categorize, preview, and attach optional opt-out instructions.
8. **Activity Logs** — Filterable audit log with automatic phone number masking.
9. **Reports & Exports** — Filtered by campaign, date range, status, and contact; exports formula-safe `.xlsx` and `.csv`.
10. **Settings & Local Backups** — Workspace config, timezone, working days, daily limits, theme (light/dark), online SQLite backup & restore, safe reset with automatic pre-reset backup.
11. **Demo Mode** — Isolated synthetic dataset (`is_demo = True`) with **1,000 opted-in contacts**, **daily limit 70 → 15 batches**, **40 contacts simulated on Day 1**, failure/review scenarios, and Excel export. Never contacts WhatsApp.

---

## Quick Start (Windows 10 / 11)

1. Double-click **`setup.bat`** (one-time setup: installs Python venv, backend packages, builds React frontend, initializes SQLite, generates sample Excel).
2. Double-click **`start.bat`** to start HK Connect and open `http://localhost:8000` in your default browser.
3. Double-click **`stop.bat`** when finished to stop the local server cleanly.

See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) if you run into Chrome, Excel, or port issues.

---

## Manual Development Mode

```powershell
# Backend
cd backend
venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# Frontend (in another terminal)
cd frontend
npm run dev
```

Run automated tests:

```powershell
cd backend
venv\Scripts\pytest -v
```

---

## Security & Compliance Notes

- Binds strictly to `127.0.0.1` — never exposed publicly.
- Only contacts with explicit documented `opted_in` consent and source enter campaigns.
- Opted-out / suppressed numbers are rechecked immediately before preparing each message.
- Automated sending without human confirmation is intentionally unsupported.
- Prepared or opened WhatsApp Web messages are **never** marked as sent automatically.
- Uncertain (`needs_review`) messages are **never** automatically retried.
- Exports sanitize leading spreadsheet formula characters (`=`, `+`, `-`, `@`) to prevent CSV/Excel injection.
- Diagnostic/activity logs mask phone numbers.
