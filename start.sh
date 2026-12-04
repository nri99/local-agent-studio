#!/usr/bin/env sh
# Starts Ruvo on Linux (or macOS) and opens it in your browser.
# First time: npm install && npm run setup
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-4777}"
URL="http://localhost:$PORT"
( sleep 3; if command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL"; elif command -v open >/dev/null 2>&1; then open "$URL"; fi ) >/dev/null 2>&1 &
exec node server/index.js
