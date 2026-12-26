# HK Connect – Troubleshooting Guide

## 1. `setup.bat` says Python or Node.js not found
- Install Python 3.11+ from https://www.python.org/downloads/ and check **"Add Python to PATH"**.
- Install Node.js LTS from https://nodejs.org/.
- Close and re-open Command Prompt / double-click `setup.bat` again.

## 2. PowerShell blocks `npm` scripts
- HK Connect's `.bat` scripts run in `cmd.exe`, so they work normally.
- If running manually in PowerShell, use `npm.cmd run build` instead of `npm run build`.

## 3. Google Chrome not detected
- Install Google Chrome normally, or copy `.env.example` to `.env` and set:
  ```env
  CHROME_EXECUTABLE_PATH=C:\Path\To\chrome.exe
  ```

## 4. Phone numbers corrupted as `9.19876E+11`
- Excel automatically formats long digits as scientific notation unless the column is **Text**.
- Select the Phone column → Right-click → **Format Cells** → **Text** before pasting phone numbers.
- HK Connect detects and rejects scientific-notation values during import rather than saving corrupted numbers.

## 5. Future batch shows locked icon
- Batches cannot start before their planned execution date in your configured timezone (`Asia/Kolkata` by default).
- Change timezone only if your business operates in another timezone (Settings page).

## 6. Daily workload limit reached
- HK Connect enforces both the per-campaign daily limit and the **Overall Daily Workload Limit** across all campaigns.
- Adjust the limit on the **Settings** page if your internal operational policy permits.

## 7. App closed in the middle of a batch
- Reopen HK Connect via `start.bat`.
- All confirmed sent, failed, skipped, and needs-review records remain permanently saved in `storage/database/hk_connect.db`.
- Click **Resume Batch** to continue strictly with the remaining pending contacts.

## 8. Port 8000 already in use
- Run `stop.bat` to stop any lingering HK Connect instance.
- If another application uses port 8000, update `PORT` in `.env` and start Uvicorn on that port.

## 9. Backups & Restoration
- Automatic startup backups are saved in `storage/backups/`.
- You can create a manual backup or restore any verified snapshot from **Settings → Local Database Backups**.
