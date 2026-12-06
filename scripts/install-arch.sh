#!/usr/bin/env bash
set -euo pipefail

# Build and install PaseoX natively (unpacked, no AppImage FUSE overhead) on Arch Linux.
ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL_DIR="${PASEOX_INSTALL_DIR:-$HOME/.local/lib/paseox}"
BIN_DIR="${PASEOX_BIN_DIR:-$HOME/.local/bin}"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICONS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"

cd "$ROOT_DIR"

if [ "${PASEOX_SKIP_BUILD:-0}" != "1" ]; then
  echo "==> Building workspace dependencies"
  npm run build:app-deps:clean

  echo "==> Exporting Electron web bundle"
  (cd packages/app && PASEO_WEB_PLATFORM=electron npx expo export --platform web)

  echo "==> Building server, CLI, and desktop main process"
  npm run build:server:clean
  npm run build:main --workspace=@getpaseo/desktop

  echo "==> Packaging unpacked Linux desktop bundle (dir target, zero FUSE overhead)"
  (cd packages/desktop && npx electron-builder --config electron-builder.yml --linux dir)
fi

UNPACKED_DIR="$ROOT_DIR/packages/desktop/release/linux-unpacked"
if [ ! -d "$UNPACKED_DIR" ]; then
  echo "ERROR: Expected unpacked build at $UNPACKED_DIR" >&2
  exit 1
fi

echo "==> Installing to $INSTALL_DIR"
STAGE_DIR="${INSTALL_DIR}.staging.$$"
rm -rf "$STAGE_DIR"
mkdir -p "$(dirname -- "$INSTALL_DIR")"
cp -a "$UNPACKED_DIR" "$STAGE_DIR"
rm -rf "$INSTALL_DIR"
mv "$STAGE_DIR" "$INSTALL_DIR"

echo "==> Installing CLI/desktop launcher symlinks in $BIN_DIR"
mkdir -p "$BIN_DIR"
ln -sfn "$INSTALL_DIR/Paseo" "$BIN_DIR/paseox"

echo "==> Installing icons and desktop entry"
install -Dm644 "$ROOT_DIR/packages/desktop/assets/icon.png" "$ICONS_DIR/512x512/apps/paseo.png"
for spec in "32x32:32x32.png" "64x64:64x64.png" "128x128:128x128.png" "256x256:128x128@2x.png"; do
  size="${spec%%:*}"
  src="${spec#*:}"
  if [ -f "$ROOT_DIR/packages/desktop/assets/$src" ]; then
    install -Dm644 "$ROOT_DIR/packages/desktop/assets/$src" "$ICONS_DIR/$size/apps/paseo.png"
  fi
done

mkdir -p "$APPS_DIR"
cat > "$APPS_DIR/paseo.desktop" <<EOF
[Desktop Entry]
Name=Paseo
Comment=Orchestrate multiple coding agents from desktop and mobile (Arch optimized)
Exec=$INSTALL_DIR/Paseo %U
Terminal=false
Type=Application
Icon=paseo
StartupWMClass=Paseo
MimeType=x-scheme-handler/paseo;
Categories=Development;IDE;
Keywords=agents;claude;codex;opencode;paseox;
EOF

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS_DIR" || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t "$ICONS_DIR" || true
fi

# Remove stale maximized state from previous upstream AppImage runs so tiling WMs start tiled.
WINDOW_STATE="$HOME/.config/Paseo/window-state.json"
if [ -f "$WINDOW_STATE" ]; then
  rm -f "$WINDOW_STATE"
fi

echo "==> Done! Launch with 'paseox' or from your application launcher (Paseo)."
