#!/bin/bash
# sayed212 for Mac: double-click this file (Terminal opens and runs the app).
# Works on Apple Silicon and Intel Macs. If Node.js or FFmpeg are not installed, it downloads
# its own copies into the .tools folder next to this file (nothing is installed on the Mac).
cd "$(dirname "$0")" || exit 1
TOOLS="$PWD/.tools"

# Homebrew's folders (Apple Silicon and Intel) so node / ffmpeg are found when double-clicked
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

stop() {
  echo ""
  echo "  $1"
  echo ""
  read -r -p "  Press Enter to close..." _
  exit 1
}

# download URL FILE SHA256: downloads and checks the file is exactly the expected one
download() {
  curl -fL --retry 3 --progress-bar -o "$2" "$1" || return 1
  [ "$(shasum -a 256 "$2" | cut -d ' ' -f 1)" = "$3" ]
}

NODE_VERSION="v22.24.0" # runs on macOS 11 and newer
FF_URL="https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1"
if [ "$(uname -m)" = "arm64" ]; then
  ARCH="arm64"
  NODE_SHA="3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b"
  FFMPEG_SHA="a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584"
  FFPROBE_SHA="bb2db6f5d8cef919da12fbf592119a987202a8c060a886f3cab091f9cab90b64"
else
  ARCH="x64"
  NODE_SHA="c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741"
  FFMPEG_SHA="ebdddc936f61e14049a2d4b549a412b8a40deeff6540e58a9f2a2da9e6b18894"
  FFPROBE_SHA="fa3add0ce901f7241abe0dfc0155d958fc834aca3f8ce61f87cc712ae669c1e0"
fi

node_ok() { node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)" >/dev/null 2>&1; }

echo ""
echo "  Starting sayed212 (score reels)..."
echo ""

# --- Node.js: the Mac's own if it is version 20 or newer, otherwise our copy ---
if ! node_ok; then
  export PATH="$TOOLS/node/bin:$PATH"
  if ! node_ok; then
    echo "  First start: downloading Node.js..."
    mkdir -p "$TOOLS/node"
    download "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-darwin-$ARCH.tar.gz" "$TOOLS/node.tar.gz" "$NODE_SHA" \
      || stop "Node.js could not be downloaded. Check the internet connection and open this again."
    tar -xzf "$TOOLS/node.tar.gz" -C "$TOOLS/node" --strip-components 1 || stop "Node.js could not be unpacked."
    rm -f "$TOOLS/node.tar.gz"
    node_ok || stop "Node.js does not run on this Mac. It needs macOS 11 or newer."
  fi
fi

# --- FFmpeg (ffmpeg + ffprobe): same idea ---
get_ff() { # NAME SHA256
  echo "  First start: downloading $1..."
  curl -fL --retry 3 --progress-bar -o "$TOOLS/bin/$1.gz" "$FF_URL/$1-darwin-$ARCH.gz" \
    && gunzip -f "$TOOLS/bin/$1.gz" \
    && [ "$(shasum -a 256 "$TOOLS/bin/$1" | cut -d ' ' -f 1)" = "$2" ] \
    && chmod +x "$TOOLS/bin/$1"
}
if ! ffmpeg -version >/dev/null 2>&1 || ! ffprobe -version >/dev/null 2>&1; then
  export PATH="$TOOLS/bin:$PATH"
  mkdir -p "$TOOLS/bin"
  ffmpeg -version >/dev/null 2>&1 || get_ff ffmpeg "$FFMPEG_SHA" \
    || stop "FFmpeg could not be downloaded. Check the internet connection and open this again."
  ffprobe -version >/dev/null 2>&1 || get_ff ffprobe "$FFPROBE_SHA" \
    || stop "FFprobe could not be downloaded. Check the internet connection and open this again."
  ffmpeg -version >/dev/null 2>&1 || stop "FFmpeg does not run on this Mac."
fi

# First run: install the packages. WhatsApp uses your installed Google Chrome,
# so Puppeteer's own browser download is skipped.
if ! node -e "import('whatsapp-web.js').then(()=>process.exit(0),()=>process.exit(1))" >/dev/null 2>&1; then
  echo "  First start: installing packages, this takes a minute..."
  PUPPETEER_SKIP_DOWNLOAD=true npm install --no-audit --no-fund \
    || stop "Installing failed. Check the internet connection and open this again."
  echo ""
fi

echo "  Keep this window open while you use it. Close it (or press Ctrl+C) to stop."
echo ""
( sleep 2; open "http://localhost:3005" ) &

node server.js

echo ""
echo "  sayed212 stopped."
