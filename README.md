# HK Connect — WhatsApp Campaign & Workspace Manager

A role-based, single-origin web application for managing WhatsApp outreach, linked-device messaging, opt-in contacts, reusable templates, daily campaign batches, audit logs, and team access control. Built with a React + TypeScript frontend, a Python FastAPI backend backed by MongoDB (with change streams and Server-Sent Events), and a Node.js `whatsapp-web.js` linked-device bridge.

---

## Quick Navigation

- [What This App Does](#what-this-app-does)
- [Authentication & Role Routing](#authentication--role-routing)
- [Workspace Modules](#workspace-modules)
- [User Roles & Permissions](#user-roles--permissions)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Run Locally](#run-locally)
- [Environment Variables](#environment-variables)
- [Deployment & Health Checks](#deployment--health-checks)
- [Scripts & Commands](#scripts--commands)

---

## What This App Does

### Authentication & Role Routing

- Every login uses **email + bcrypt-hashed password** followed by a **6-digit email OTP** delivered over TLS SMTP (`STARTTLS` on port `587` or implicit TLS on `465`).
- OTP codes expire after **5 minutes** or **5 failed attempts**.
- **Super-admin** sessions expire **5 hours** after OTP verification; **sub-admin** sessions expire **12 hours** after verification.
- Access permissions are checked on every API request, and real-time updates (including suspension or permission changes) are pushed to open tabs via Server-Sent Events (`/api/auth/events`).

### Workspace Modules

| Module | Description |
| --- | --- |
| **Dashboard** | Workspace overview with connection status, delivery metrics, and quick navigation. |
| **Inbox** | Live 1-to-1 WhatsApp chat interface with unread/starred/pinned filters, phone directory lookup (`.vcf` & linked contacts), template insertion, emoji picker, and PDF/JPEG/PNG attachments (up to 5 MB). |
| **Contacts & Audience** | Manage contacts, consent statuses (`opted_in`, `pending`, `unknown`, `opted_out`), consent history, contact groups, Excel/CSV import with column mapping, **Add from WhatsApp** bulk selector, and CSV export. |
| **WhatsApp Connection** | Pair a phone via QR code using the linked-device bridge, monitor live connection state, or reset/disconnect the session. |
| **Campaigns** | 5-step Campaign Wizard to target opted-in contacts or groups, personalize templates with variables (`{{name}}`, `{{phone}}`, `{{company}}`, `{{city}}`), and auto-generate daily batches. |
| **Daily Batches** | Review, start, pause, and track day-wise send batches within per-campaign and workspace-wide daily limits. |
| **Templates** | Create and preview reusable WhatsApp message templates (`Marketing`, `Utility`, `Authentication`, `Custom`) with `Ready`, `Draft`, and `Archived` states and JSON export. |
| **Reports & Export Center** | Filter recipient-level outcomes by contact/phone, campaign, status, and planned date range, and export to Excel (`.xlsx`) or CSV. |
| **Activity Log** | Searchable, filterable audit trail of imports, campaigns, batches, template edits, WhatsApp events, and sign-ins (phone numbers masked). |
| **Team & Access** | Super-admin portal to create sub-admins, manage profile photos, reset passwords, suspend/activate accounts, toggle 10 feature permissions, and inspect per-account activity timelines. |
| **Settings** | Configure workspace name, company name, default country code, timezone, daily limits, light/dark theme, password updates, and MongoDB workspace backup snapshots. |
| **Help Center** | Built-in operational guide covering consent, batching, templates, and troubleshooting. |

---

## User Roles & Permissions

| Role | Capabilities |
| --- | --- |
| **Super Admin** | Provisioned on first boot from `.env` (`ADMIN_EMAIL` / `ADMIN_PASSWORD`). Has full workspace access plus the **Team & Access** portal to manage sub-admins and view audit timelines. |
| **Sub-Admin** | Created by the Super Admin with 10 toggleable feature permissions (`dashboard`, `inbox`, `contacts`, `whatsapp`, `campaigns`, `batches`, `templates`, `reports`, `logs`, `settings`). |

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS |
| **UI & Charts** | Lucide React, Recharts, custom `DatePicker`, `Select`, `Modal`, `Toast`, `StatusBadge` |
| **Backend API** | Python 3.12+, FastAPI, Uvicorn, Pydantic Settings, PyMongo, Redis (`redis`), `bcrypt`, `openpyxl`, Pillow |
| **Database & Cache** | MongoDB (Atlas or Replica Set with `changeStream`; `hk_live_` collections) + Redis 7 (with automatic in-memory TTL fallback) |
| **WhatsApp Bridge** | Node.js 22+, `whatsapp-web.js`, `qrcode`, Puppeteer / Chromium |
| **Containerization** | Docker & Docker Compose (`deploy/Dockerfile`, `backend/whatsapp/Dockerfile`, `compose.yaml`) |

---

## Project Structure

```text
hk-connect/
├── backend/
│   ├── app/
│   │   ├── routes/             # auth, admin, contacts, campaigns, templates, reports, settings, whatsapp
│   │   ├── schemas/            # Pydantic request/response models
│   │   ├── services/           # access (SSE), browser_service, cache (Redis + fallback), consent_service, contact_service
│   │   ├── utils/              # phone normalization/masking & security helpers
│   │   ├── check_mongo.py      # Read-only MongoDB & change-stream health check
│   │   ├── config.py           # Environment configuration via pydantic-settings
│   │   ├── database.py         # MongoDB client, atomic transactions & workspace scoping
│   │   └── main.py             # FastAPI entry point, middleware, static assets & lifespan
│   ├── whatsapp/
│   │   ├── Dockerfile          # Node 22 + Chromium container for WhatsApp bridge
│   │   ├── package.json
│   │   ├── server.cjs          # Authenticated HTTP bridge server (port 3100)
│   │   └── sessions.cjs        # whatsapp-web.js session & QR lifecycle manager
│   └── requirements.txt
├── deploy/
│   ├── configure.py            # Interactive .env setup & secret generator
│   ├── Dockerfile              # Multi-stage frontend build + Python runtime
│   └── start.ps1               # Windows PowerShell bootstrap & Compose launcher
├── frontend/
│   ├── public/                 # Static favicons & logo-mark
│   ├── src/
│   │   ├── assets/             # Bundled logo & touch icons
│   │   ├── components/         # PasswordField & ui/ (DatePicker, Modal, Select, Toast, etc.)
│   │   ├── layouts/            # AppLayout (sidebar, topbar, global search, sign-out confirm)
│   │   ├── pages/              # Auth, Dashboard, Inbox, Contacts, WhatsApp, Campaigns, Batches, Templates, Reports, Logs, Team, Settings, Help
│   │   ├── services/           # api, live (SSE), search, templates, vcard
│   │   ├── styles/             # workspace.css & updates.css
│   │   └── types/              # Shared TypeScript interfaces
│   ├── index.html
│   ├── package.json
│   └── vite.config.ts
├── .env.example                # Environment template
├── .gitignore
├── compose.yaml                # Docker Compose stack (app + whatsapp)
├── Start-Windows.bat           # One-click Windows launcher
└── README.md
```

---

## Run Locally

### Option 1: Docker Compose (Recommended)

#### Requirements

- Docker & Docker Compose
- A **MongoDB Atlas** cluster or **MongoDB Replica Set** (with transaction and `changeStream` support)
- An **SMTP** account (e.g., Gmail App Password, Mailtrap Sandbox, or transactional SMTP)

#### 1. Clone the Repository

```sh
git clone https://github.com/hkdigiverse2108/Whatsapp-Automation.git
cd Whatsapp-Automation
```

#### 2. Configure Environment & Start

On **Windows**, double-click [`Start-Windows.bat`](Start-Windows.bat) — it fills missing `.env` entries, generates `OTP_SECRET` and `BRIDGE_SECRET`, and runs Docker Compose.

On **Linux / macOS**:

```sh
python3 deploy/configure.py
docker compose config --quiet
docker compose up --build --detach --wait
```

> [!TIP]
> For local HTTP testing on `127.0.0.1`, set `COOKIE_SECURE=false` in `.env`. Keep `COOKIE_SECURE=true` in production behind an HTTPS reverse proxy.

#### 3. Open the App

Visit **http://127.0.0.1:8000** and sign in with your `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and the 6-digit verification code sent to your inbox. After the super admin is created, remove `ADMIN_PASSWORD` from `.env` and recreate the `app` container.

---

### Option 2: Run Directly Without Docker (Windows / Local Dev)

#### Requirements

- Python 3.12+
- Node.js 20+
- Google Chrome or Chromium installed

#### 1. Configure `.env`

Copy `.env.example` to `.env` and fill in `MONGODB_URI`, `MONGODB_DB`, `ADMIN_*`, `OTP_SECRET`, `BRIDGE_SECRET`, `SMTP_*`, and `COOKIE_SECURE=false`.

#### 2. Build Frontend

```sh
cd frontend
npm ci
npm run build
```

#### 3. Start Backend API (`http://127.0.0.1:8000`)

```sh
cd backend
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

#### 4. Start WhatsApp Bridge (`http://127.0.0.1:3100`)

```powershell
cd backend\whatsapp
$env:PUPPETEER_SKIP_DOWNLOAD="true"
npm ci
$env:BRIDGE_SECRET="<same BRIDGE_SECRET from .env>"
$env:HK_EVENT_URL="http://127.0.0.1:8000/api/internal/whatsapp-event"
$env:CHROMIUM_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe"
node server.cjs
```

---

## Environment Variables

All configuration lives in `.env` (see [`.env.example`](.env.example)):

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB Atlas or replica-set connection string |
| `MONGODB_DB` | Database name (overrides database in `MONGODB_URI` if both are set) |
| `ADMIN_NAME` | Display name for the initial super admin (default: `'Main Admin'`) |
| `ADMIN_EMAIL` | Initial super-admin login email |
| `ADMIN_PASSWORD` | Initial super-admin password (12–72 ASCII chars: upper, lower, digit, symbol; remove after first boot) |
| `OTP_SECRET` | Random secret (≥ 32 chars) used to HMAC-hash login OTP challenges |
| `BRIDGE_SECRET` | Random shared secret (≥ 32 chars) authenticating calls between FastAPI and the WhatsApp bridge |
| `SMTP_HOST` | SMTP server hostname (e.g., `smtp.gmail.com` or `sandbox.smtp.mailtrap.io`) |
| `SMTP_PORT` | SMTP port (`587` for STARTTLS, `465` for implicit TLS) |
| `SMTP_SSL` | `true` for implicit TLS (`465`), `false` for STARTTLS (`587`) |
| `SMTP_USERNAME` | SMTP authentication username |
| `SMTP_PASSWORD` | SMTP authentication password / app password |
| `SMTP_FROM` | Verified sender email address |
| `COOKIE_SECURE` | `false` for local `http://127.0.0.1` testing; `true` for HTTPS production |
| `APP_PORT` | Host port mapped to the app container (default: `8000`) |
| `REDIS_URL` | Optional Redis connection string (e.g., `redis://redis:6379/0` in Compose; falls back to in-memory TTL cache if unset) |

---

## Deployment & Health Checks

Verify MongoDB connectivity, replica-set topology, and change-stream permissions:

```sh
# With Docker:
docker compose exec app python -m app.check_mongo

# Local Python:
cd backend && python -m app.check_mongo
```

Health endpoints:

- App API: `GET http://127.0.0.1:8000/api/health` → `{"status":"ok","version":"3.1","cache":"redis"}` (or `"memory"` when `REDIS_URL` is unset)
- WhatsApp Bridge: `GET http://127.0.0.1:3100/health` → `{"ok":true}`

---

## Scripts & Commands

| Command | Where to Run | Purpose |
| --- | --- | --- |
| `npm run dev` | `frontend/` | Starts the Vite dev server with HMR |
| `npm run build` | `frontend/` | Type-checks (`tsc -b`) and builds `frontend/dist` |
| `npm run preview` | `frontend/` | Previews the production frontend bundle |
| `python -m app.check_mongo` | `backend/` | Tests MongoDB connection and change stream access |
| `docker compose up --build --detach --wait` | Project root | Builds and starts `app` and `whatsapp` services |
