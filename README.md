# HK Connect 3.1 · Live workspace

## First start

This package contains source, a rebuilt frontend and Docker Compose configuration. It uses one MongoDB database. No MongoDB or SMTP credentials were included in the source ZIP. The supplied .env and .env.example contain blank entries.

1. Install Docker with Compose and use an Atlas cluster or MongoDB replica set with transaction support. Supply the URI of your existing database, including the database name, or set MONGODB_DB separately. Allow the server to connect and grant the app permission to read, write and create collections and indexes there. Application collections start with hk_live_. Grant changeStream and find privileges for the configured database to enable live notifications. The app never starts another database.
2. On Windows, double-click Start-Windows.bat. It fills missing settings, generates independent secrets, and runs Compose. On Linux or macOS, run the commands below. For SMTP with implicit TLS, first set SMTP_PORT=465 and SMTP_SSL=true. Otherwise use STARTTLS on port 587. Use a verified sender address. If entering values manually, use single quotes for values containing $ or #. Generate OTP_SECRET and BRIDGE_SECRET independently with a secure generator, at least 32 random characters each. Keep .env private.
3. For local HTTP testing on 127.0.0.1 only, set COOKIE_SECURE=false. For remote use keep it true and serve through an HTTPS reverse proxy. Use a separate staging environment for release checks. Keep the bridge private, disable proxy buffering on /api/auth/events and allow an idle timeout greater than 30 seconds. Limit uploads and login requests at the proxy. Run one app worker and one WhatsApp bridge as packaged.
4. Open the application. Sign in with the initial email and password, then use the six-digit code sent to that inbox. Remove ADMIN_PASSWORD from .env once the super admin is created and recreate the app container. Account changes thereafter use MongoDB. Never distribute the configured .env.

```sh
python3 deploy/configure.py
docker compose config --quiet
docker compose up --build --detach --wait
```

For an existing configured installation, skip configure.py. For local access visit http://127.0.0.1:8000. If startup fails check docker compose logs app and /api/health. No fallback password or OTP bypass is provided.

## Fresh start

This release uses only the configured MongoDB database. It provisions the first super admin in hk_live_users and starts without contacts, chats, campaigns or templates. No earlier collections are read, copied or deleted. If you have already run this live build on that database, its hk_live_ records persist across restarts. Docker uses a fresh live-linked-devices volume. Link WhatsApp again to load conversations and saved contacts from the actual phone.

Old consent records and blocks are outside this new workspace. Before messaging anyone, verify their current consent and record any existing opt-outs in the new workspace.

## Live updates

MongoDB change streams and post-commit notifications signal connected tabs through /api/auth/events. The browser fetches the latest data under the signed-in account. Keep event streaming enabled on the reverse proxy. No second database, queue or cache service is needed. The WhatsApp bridge sends internal refresh notifications for incoming and outgoing messages, acknowledgements and connection changes. Background tabs resync on return. If notifications are interrupted, the app periodically refreshes open views. Linking a phone can take time.

## Operating the workspace

- **Accounts** use unique emails, bcrypt password hashes and email verification on every new sign-in. Passwords require 12–72 visible ASCII characters, uppercase, lowercase, a digit and a symbol. Generate produces 18 characters locally with Web Crypto. Codes expire after five minutes or five guesses. Requesting another invalidates the earlier code. Super-admin sessions expire five hours after OTP verification, including during active use. Sub-admin sessions expire after 12 hours. Reloading or opening another tab does not restart the clock. Password changes and suspension revoke all sessions.
- **Team** is exclusive to the super admin. Name is the display name. Profile is an optional image. Manage controls account status and ten feature permissions. Access is checked on each API request. Server-sent events refresh active tabs, with periodic checks as fallback. A change cannot stop a message that WhatsApp already accepted. Team → Activity shows real workspace records. Open a campaign to see its creator, dates, planned batches, message text, individual phones, outcomes and actual sender where available. The account timeline shows the most recent 100 events. Removing a campaign keeps its audit history.
- **Access dependencies** are intentional. Campaign creation needs Contacts. Scheduled sends need Daily batches and WhatsApp. Inbox allows reading linked contacts and replying directly. Reports and batch views contain recipient information even when the contact editor is disabled. Dashboard has aggregate activity. Enable only the features appropriate for each operator.
- **WhatsApp** uses the original linked-device bridge, not the official Cloud API. Scan a QR code in Linked devices. Phone contacts lists the saved contacts the linked session exposes. For desktop access to other numbers, export a UTF-8 .vcf from your phone and choose Open .vcf in the directory. The file is read in the browser. Supported mobile browsers can share additional selected contacts through the system picker on a secure origin. This is not an unrestricted background address-book sync. Personal chats show up to 100 recent messages. PDF, JPEG and PNG attachments are limited to 5 MB. Human and Bot are handling labels only. They do not run an autonomous bot.
- **Assistant** has offline quick replies. Ask AI, Summary and Polish draft require the optional AI_URL, AI_MODEL and AI_KEY settings. Only configure an approved HTTPS chat-completions endpoint. Explicit requests send up to the last 12 messages and, for polishing, the draft to that provider. Review suggestions before sending.
- **Templates** have a local live phone preview and text formatting. Ready, Draft and Archived are workspace states. No Meta approval or interactive template submission is implied.
- **Campaigns** accept CSV/Excel through Contacts, groups, selected contacts or pasted numbers. Separate pasted entries with commas, new lines, semicolons or tabs. Use the full +country code for international numbers. The default local code is +91. Record the actual opt-in source. Eligible existing numbers are reused. Manually mark STOP requests in Contacts. Removing the opt-out list from navigation keeps suppression in force. A linked-device directory entry alone does not establish campaign consent.
- **Daily batches** use a fixed daily size of 20, 40, 50, 100 or a custom integer up to 5,000 within the overall cap. The preview counts from the first planned send through the last including intervening weekends. With 101 contacts at 40 per day the plan is 40, 40 and 21. The schedule is a plan. An operator starts each eligible batch and reviews each live message. Other campaigns share the workspace allowance. An acknowledgement records WhatsApp acceptance, not proof of recipient delivery. Check uncertain sends manually before resolving them in batch details. A reserved send is never automatically retried.
- **Backups** in Settings store snapshots in the same MongoDB database for this account. Restores pause restored campaigns and preserve the delivery ledger, activity history and blocks. These snapshots do not cover account credentials, settings, or the linked-device volume. Maintain independent database and encrypted profile backups. The persistent live-linked-devices Docker volume holds browser credentials, not a separate application database. Treat it as sensitive.
- **Search** uses Ctrl/Cmd K and page-level controls. Searches accept up to 100 printable characters. Report date filters use planned dates.

## Deployment check

Run the following read-only check after startup to verify connectivity and permission to open a MongoDB change stream.

```sh
docker compose exec app python -m app.check_mongo
```

The frontend bundle is included and Docker rebuilds it from source. Before sending campaigns, verify delivery of the login code, HTTPS session cookies, notifications in a second tab and one consented message on the linked device. The public health endpoint checks MongoDB reachability. It does not verify SMTP or WhatsApp delivery.
