#!/bin/sh
# Usage: curl -fsSL https://raw.githubusercontent.com/tigawanna/assets-toolbox/main/scripts/install.sh | sh
# Optional: pipe with `sh -s -- v0.2.0` to pin a version instead of latest.
set -eu

REPO="tigawanna/assets-toolbox"
VERSION="${1:-latest}"

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) echo "Unsupported OS: $(uname -s)" >&2; exit 1 ;;
esac

case "$(uname -m)" in
  x86_64 | amd64) ;;
  arm64 | aarch64) [ "$os" = darwin ] || { echo "Only amd64 Linux builds are published." >&2; exit 1; } ;;
  *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac

if [ "$os" = linux ]; then
  asset="assets-toolbox-linux-amd64"
else
  asset="assets-toolbox-darwin-universal.zip"
fi

if [ "$VERSION" = latest ]; then
  base="https://github.com/$REPO/releases/latest/download"
else
  base="https://github.com/$REPO/releases/download/$VERSION"
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM

echo "Downloading $asset ($VERSION)..."
curl -fsSL "$base/$asset" -o "$tmp/$asset"
curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS"

expected=$(awk -v name="$asset" '$2 == name { print $1 }' "$tmp/SHA256SUMS")
if [ -z "$expected" ]; then
  echo "No checksum found for $asset" >&2
  exit 1
fi
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$tmp/$asset" | awk '{ print $1 }')
elif command -v shasum >/dev/null 2>&1; then
  actual=$(shasum -a 256 "$tmp/$asset" | awk '{ print $1 }')
else
  echo "Need sha256sum or shasum to verify the download." >&2
  exit 1
fi
if [ "$actual" != "$expected" ]; then
  echo "Checksum mismatch: expected $expected, got $actual" >&2
  exit 1
fi
echo "Checksum verified."

if [ "$os" = linux ]; then
  install_dir=${ASSETS_TOOLBOX_INSTALL_DIR:-"$HOME/.local/bin"}
  mkdir -p "$install_dir"
  install -m 755 "$tmp/$asset" "$install_dir/assets-toolbox"

  # The dock links a running window to its launcher by app ID: on Wayland the
  # .desktop file name must equal the GTK application ID set in main.go, and on
  # X11 StartupWMClass must match the binary name. A mismatch shows a generic
  # icon in the dock even when the launcher itself has the right one.
  app_id="com.tigawanna.assets-toolbox"
  data_dir=${XDG_DATA_HOME:-"$HOME/.local/share"}
  applications="$data_dir/applications"
  icon_dir="$data_dir/icons/hicolor/512x512/apps"
  if [ "$VERSION" = latest ]; then ref=main; else ref="$VERSION"; fi
  icon_name=applications-graphics
  # The icon is cosmetic: a failed download must not fail the install.
  if mkdir -p "$icon_dir" 2>/dev/null &&
    curl -fsSL "https://raw.githubusercontent.com/$REPO/$ref/apps/desktop/build/appicon.png" \
      -o "$tmp/assets-toolbox.png"; then
    install -m 644 "$tmp/assets-toolbox.png" "$icon_dir/assets-toolbox.png"
    icon_name=assets-toolbox
  else
    echo "Could not fetch the app icon; using a generic one."
  fi

  if mkdir -p "$applications" 2>/dev/null; then
    # Older installers wrote a launcher under a name the dock cannot match.
    rm -f "$applications/assets-toolbox.desktop"
    cat > "$applications/$app_id.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Assets Toolbox
Comment=Generate brand, social preview, Expo and store-listing assets
Exec=$install_dir/assets-toolbox
Icon=$icon_name
Terminal=false
Categories=Graphics;Utility;
StartupWMClass=assets-toolbox
StartupNotify=true
EOF
    command -v update-desktop-database >/dev/null 2>&1 &&
      update-desktop-database -q "$applications" 2>/dev/null || true
    command -v gtk-update-icon-cache >/dev/null 2>&1 &&
      gtk-update-icon-cache -q -t "$data_dir/icons/hicolor" 2>/dev/null || true
  fi

  echo "Installed $install_dir/assets-toolbox"
  case ":$PATH:" in
    *":$install_dir:"*) ;;
    *) echo "Add $install_dir to your PATH to launch it by name." ;;
  esac
else
  unzip -q "$tmp/$asset" -d "$tmp/bundle"
  apps_dir=${ASSETS_TOOLBOX_APPS_DIR:-"$HOME/Applications"}
  mkdir -p "$apps_dir"
  rm -rf "$apps_dir/assets-toolbox.app"
  mv "$tmp/bundle/assets-toolbox.app" "$apps_dir/"
  echo "Installed $apps_dir/assets-toolbox.app"
  echo "On first launch: right-click the app and choose Open."
fi
