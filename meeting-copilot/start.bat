@echo off
title Meeting Copilot
cd /d "%~dp0"

echo.
echo  Meeting Copilot
echo  ───────────────────────────────────
echo.

where node >nul 2>&1
if %errorlevel% neq 0 (
    echo  Node.js is not installed.
    echo.
    echo  Download and install it from:
    echo  https://nodejs.org  ^(click the LTS button^)
    echo.
    echo  After installing, double-click this file again.
    echo.
    pause
    exit
)

if not exist node_modules (
    echo  First run — installing dependencies...
    echo.
    call npm install --silent
    echo.
)

echo  Starting server...
echo  Opening Chrome at http://localhost:3000
echo.
echo  Keep this window open while using the app.
echo  Close it when you are done.
echo.

timeout /t 2 /nobreak >nul
start "" "http://localhost:3000"
npm start
