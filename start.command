#!/bin/bash
# sayed212 for Mac: double-click this file (Terminal opens and runs the app).
cd "$(dirname "$0")" || exit 1

# Homebrew's folders (Apple Silicon and Intel) so node / ffmpeg are found when double-clicked
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

echo ""
echo "  Starting sayed212 (score reels)..."
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "  Node.js is not installed. Get it from https://nodejs.org (or: brew install node), then open this again."
  echo ""
  read -r -p "  Press Enter to close..." _
  exit 1
fi
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "  FFmpeg is not installed. In Terminal run:  brew install ffmpeg"
  echo "  (no Homebrew yet? see https://brew.sh) then open this again."
  echo ""
  read -r -p "  Press Enter to close..." _
  exit 1
fi

# First run: install the packages. WhatsApp uses your installed Google Chrome,
# so Puppeteer's own browser download is skipped.
if ! node -e "import('whatsapp-web.js').then(()=>process.exit(0),()=>process.exit(1))" >/dev/null 2>&1; then
  echo "  First start: installing packages, this takes a minute..."
  if ! PUPPETEER_SKIP_DOWNLOAD=true npm install --no-audit --no-fund; then
    echo "  Installing failed. Check your internet connection and try again."
    read -r -p "  Press Enter to close..." _
    exit 1
  fi
  echo ""
fi

echo "  Keep this window open while you use it. Close it (or press Ctrl+C) to stop."
echo ""
( sleep 2; open "http://localhost:3005" ) &

node server.js

echo ""
echo "  sayed212 stopped."
