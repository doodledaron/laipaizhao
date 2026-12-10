#!/bin/bash
# Double-click to start laipaizhao! on this Mac (no internet needed).
cd "$(dirname "$0")"
PORT=8772
if ! lsof -i :$PORT >/dev/null 2>&1; then
  python3 -m http.server $PORT --bind 127.0.0.1 >/dev/null 2>&1 &
  sleep 1
fi
open -a "Google Chrome" "http://localhost:$PORT/"
echo "laipaizhao! is running at http://localhost:$PORT/  (close this window to stop it)"
wait
