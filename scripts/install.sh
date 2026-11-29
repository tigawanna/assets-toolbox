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

  applications="$HOME/.local/share/applications"
  if mkdir -p "$applications" 2>/dev/null; then
    cat > "$applications/assets-toolbox.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Assets Toolbox
Exec=$install_dir/assets-toolbox
Icon=applications-graphics
Terminal=false
Categories=Graphics;Utility;
EOF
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
