@echo off
setlocal
title HK Connect - Running

cd /d "%~dp0"

:: If venv was copied from another PC/path and is broken, recreate it
if exist "backend\venv\Scripts\python.exe" (
    "backend\venv\Scripts\python.exe" -c "import sys" >nul 2>&1
    if errorlevel 1 (
        echo Detected moved folder. Recreating virtual environment for this PC...
        rmdir /s /q "backend\venv"
    )
)

if not exist "backend\venv\Scripts\python.exe" (
    echo [1/3] Checking Python installation...
    set "PYTHON_CMD="
    where python >nul 2>&1
    if not errorlevel 1 set "PYTHON_CMD=python"
    if not defined PYTHON_CMD (
        where py >nul 2>&1
        if not errorlevel 1 set "PYTHON_CMD=py -3"
    )
    if not defined PYTHON_CMD (
        echo Python not found. Installing Python automatically...
        where winget >nul 2>&1
        if not errorlevel 1 (
            winget install -e --id Python.Python.3.12 --silent --accept-package-agreements --accept-source-agreements
        ) else (
            powershell -NoProfile -Command "Invoke-WebRequest -Uri 'https://www.python.org/ftp/python/3.12.8/python-3.12.8-amd64.exe' -OutFile '%TEMP%\python-installer.exe'"
            "%TEMP%\python-installer.exe" /quiet InstallAllUsers=0 PrependPath=1 Include_test=0
            del "%TEMP%\python-installer.exe" >nul 2>&1
        )
        if exist "%LocalAppData%\Programs\Python\Python312\python.exe" (
            set "PYTHON_CMD=%LocalAppData%\Programs\Python\Python312\python.exe"
        ) else (
            set "PYTHON_CMD=python"
        )
    )
    echo [2/3] Creating Python virtual environment...
    %PYTHON_CMD% -m venv backend\venv
    if errorlevel 1 (
        echo ERROR: Failed to create virtual environment. Please install Python 3.10+ manually and re-run start.bat.
        pause
        exit /b 1
    )
)

:: Check if required Python libraries are installed; install if missing
echo [3/3] Checking required Python libraries...
"backend\venv\Scripts\python.exe" -c "import fastapi, uvicorn, sqlalchemy, openpyxl, bcrypt, pymongo" >nul 2>&1
if errorlevel 1 (
    echo [3/3] Downloading and installing required libraries... Please wait.
    "backend\venv\Scripts\python.exe" -m pip install --upgrade pip
    "backend\venv\Scripts\python.exe" -m pip install -r backend\requirements.txt
    if errorlevel 1 (
        echo ERROR: Failed to install required libraries.
        pause
        exit /b 1
    )
)

:: Check if already running on port 8000
netstat -ano | findstr ":8000 " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo HK Connect appears to already be running at http://localhost:8000
    start "" "http://localhost:8000"
    exit /b 0
)

echo ========================================================
echo   Starting HK Connect at http://localhost:8000
echo   Keep this window open or run stop.bat to exit.
echo ========================================================

:: Launch browser after brief delay in background
start "" /b cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:8000"

cd /d "%~dp0backend"
"venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
