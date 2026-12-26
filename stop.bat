@echo off
setlocal
title HK Connect - Stop

echo Stopping HK Connect local server on port 8000...

set FOUND=0
for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":8000 " ^| findstr "LISTENING"') do (
    echo Terminating PID %%P...
    taskkill /PID %%P /T /F >nul 2>&1
    set FOUND=1
)

if "%FOUND%"=="1" (
    echo HK Connect stopped cleanly.
) else (
    echo No running HK Connect instance found on port 8000.
)

timeout /t 2 /nobreak >nul
