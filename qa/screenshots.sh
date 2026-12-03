#!/usr/bin/env bash
# Take desktop (1440 px) and tablet (840 px) screenshots of the three dashboard steps with the built-in sample.
# Usage: start a server in the project root (python3 -m http.server 8000), then run qa/screenshots.sh.
# Set CHROME to the Chrome or Chromium binary if it is not in the default macOS location.
# Headless Chrome does not lay out windows narrower than about 500 px, so check the phone layout
# (640 px and below) in a browser's device mode instead.
set -euo pipefail
cd "$(dirname "$0")"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
BASE="${BASE:-http://127.0.0.1:8000/site/}"
SAMPLE="cur=15-1232.00&t=15-1211.00,15-1252.00,11-3021.00,15-1299.09,15-1212.00&sel=15-1211.00&sal=61860&min=55000"
shoot() { # name, width, height, step
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --window-size="$2,$3" --virtual-time-budget=5000 --screenshot="$1.png" "$BASE#$4?$SAMPLE" 2>/dev/null
}
for step in setup compare route; do
  shoot "desktop-$step" 1440 2600 "$step"
  shoot "tablet-$step" 840 3200 "$step"
done
echo "Wrote $(ls -1 ./*.png | wc -l | tr -d ' ') screenshots to qa/"
