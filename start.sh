#!/usr/bin/env bash
# Starts the game on port 5173 and opens it. Ctrl+C stops it.
# Usage: ./start.sh   (from Git Bash, macOS or Linux)

set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
URL="http://127.0.0.1:5173/"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required but was not found. Get it from https://nodejs.org" >&2
  exit 1
fi

if ! node -e "const s=require('net').connect(5173,'127.0.0.1');s.on('connect',()=>process.exit(1));s.on('error',()=>process.exit(0))"; then
  echo "Port 5173 is already in use. Stop whatever is using it and try again." >&2
  exit 1
fi

(cd "$ROOT/fly-poker" && PORT=5173 exec node server.mjs) & PID=$!
trap 'trap - INT TERM EXIT; echo; echo "Shutting down..."; kill "$PID" 2>/dev/null; wait 2>/dev/null' INT TERM EXIT

sleep 1
echo "Full Houseflies is running at $URL"
echo "Press Ctrl+C to stop."

# Open the browser if we can.
if   command -v start    >/dev/null 2>&1; then start "" "$URL" >/dev/null 2>&1
elif command -v open     >/dev/null 2>&1; then open "$URL" >/dev/null 2>&1
elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1
fi

wait "$PID"
