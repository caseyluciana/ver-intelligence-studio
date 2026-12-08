#!/bin/bash
cd "$(dirname "$0")"

echo ""
echo " Meeting Copilot"
echo " ───────────────────────────────────"
echo ""

if ! command -v node &> /dev/null; then
    echo " Node.js is not installed."
    echo ""
    echo " Download and install it from:"
    echo " https://nodejs.org  (click the LTS button)"
    echo ""
    echo " After installing, double-click this file again."
    echo ""
    read -p " Press Enter to close..."
    exit 1
fi

if [ ! -d "node_modules" ]; then
    echo " First run — installing dependencies..."
    echo ""
    npm install --silent
    echo ""
fi

echo " Starting server..."
echo " Opening Chrome at http://localhost:3000"
echo ""
echo " Keep this window open while using the app."
echo " Close it when you are done."
echo ""

sleep 2
open -a "Google Chrome" http://localhost:3000 2>/dev/null || open http://localhost:3000
npm start
