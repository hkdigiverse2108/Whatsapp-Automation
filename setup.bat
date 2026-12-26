@echo off
setlocal enabledelayedexpansion
title HK Connect - Setup

echo ========================================================
echo   HK Connect - WhatsApp Campaign Manager Setup
echo ========================================================
echo.

cd /d "%~dp0"

echo [1/7] Checking Python installation...
python --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Python 3.11+ is not installed or not in PATH.
    echo Download from https://www.python.org/downloads/ and check "Add Python to PATH".
    pause
    exit /b 1
)
python --version

echo.
echo [2/7] Checking Node.js installation...
node --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Node.js is not installed or not in PATH.
    echo Download LTS from https://nodejs.org/
    pause
    exit /b 1
)
node --version

echo.
echo [3/7] Creating local storage folders...
for %%D in (database browser-profile uploads exports backups logs) do (
    if not exist "storage\%%D" mkdir "storage\%%D"
)

echo.
echo [4/7] Creating Python virtual environment...
if not exist "backend\venv\Scripts\python.exe" (
    python -m venv "backend\venv"
    if errorlevel 1 (
        echo ERROR: Failed to create virtual environment.
        pause
        exit /b 1
    )
)

echo.
echo [5/7] Installing backend Python dependencies...
"backend\venv\Scripts\python.exe" -m pip install --upgrade pip
"backend\venv\Scripts\pip.exe" install -r "backend\requirements.txt"
if errorlevel 1 (
    echo ERROR: Failed to install backend dependencies.
    pause
    exit /b 1
)

echo.
echo [6/7] Installing frontend dependencies and building UI...
pushd frontend
call npm install
if errorlevel 1 (
    popd
    echo ERROR: npm install failed.
    pause
    exit /b 1
)
call npm run build
if errorlevel 1 (
    popd
    echo ERROR: Frontend production build failed.
    pause
    exit /b 1
)
popd

echo.
echo [7/7] Initializing SQLite database and sample Excel template...
pushd backend
"venv\Scripts\python.exe" -c "from app.migrations import run_migrations; run_migrations(); print('Database initialized successfully.')"
if errorlevel 1 (
    popd
    echo ERROR: Database initialization failed.
    pause
    exit /b 1
)
popd
"backend\venv\Scripts\python.exe" "scripts\generate_sample_excel.py"

echo.
echo ========================================================
echo   HK Connect setup completed successfully!
echo   Double-click start.bat to launch the dashboard.
echo ========================================================
pause
