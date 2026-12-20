#!/bin/sh
# Installs or updates Insta Saver on macOS and Linux. No admin password needed.
# Everything goes in ~/.insta-saver, including its own copy of Python.
set -eu

main() {
  APP="${INSTA_SAVER_APP:-$HOME/.insta-saver}"
  SOURCE="${INSTA_SAVER_SOURCE:-https://github.com/Parthi-bun/insta-saver/archive/refs/heads/main.zip}"
  export INSTA_SAVER_APP="$APP"
  export UV_TOOL_DIR="$APP/app" UV_TOOL_BIN_DIR="$APP/bin" UV_PYTHON_INSTALL_DIR="$APP/python"
  export UV_CACHE_DIR="$APP/cache" UV_PYTHON_PREFERENCE=only-managed UV_NO_CONFIG=1

  echo "Installing Insta Saver (about a minute)..."
  mkdir -p "$APP"
  if [ ! -x "$APP/uv/uv" ]; then
    fetch https://astral.sh/uv/install.sh | env UV_UNMANAGED_INSTALL="$APP/uv" sh >/dev/null 2>&1 || true
    [ -x "$APP/uv/uv" ] || { echo "Download failed. Check your internet connection and try again." >&2; exit 1; }
  fi
  [ ! -x "$APP/bin/insta-saver" ] || "$APP/bin/insta-saver" stop || true
  "$APP/uv/uv" tool install --quiet --force --reinstall --python 3.12 "$SOURCE" 2>"$APP/install.log" ||
    { cat "$APP/install.log" >&2; exit 1; }
  rm -rf "$APP/cache"
  "$APP/bin/insta-saver" install
  "$APP/bin/insta-saver" open
  echo "Done. Insta Saver is open in your browser, and there's an icon for next time."
}

fetch() {
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$1"; else wget -qO- "$1"; fi
}

main
