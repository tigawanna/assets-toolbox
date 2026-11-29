# Install Assets Toolbox

Downloads are published on the [latest GitHub release](https://github.com/tigawanna/assets-toolbox/releases/latest).
Releases contain one artifact per platform plus `SHA256SUMS`. There are no
installers or tarballs — each artifact is the file the updater also swaps in.

Verify a download before running it. On Linux/macOS, from the download folder:

```bash
curl -LO https://github.com/tigawanna/assets-toolbox/releases/latest/download/SHA256SUMS
sha256sum -c --ignore-missing SHA256SUMS
```

On Windows (PowerShell):

```powershell
Get-FileHash .\assets-toolbox-windows-amd64.exe -Algorithm SHA256
```

Compare the printed hash with the matching line in `SHA256SUMS`.

## Linux (amd64)

The binary needs GTK 3 and WebKitGTK 4.1. On Debian 12 / Ubuntu 23.04+ (or
Zorin 18):

```bash
sudo apt update
sudo apt install -y \
  libgtk-3-0 libwebkit2gtk-4.1-0 libjavascriptcoregtk-4.1-0 \
  libsoup-3.0-0 libayatana-appindicator3-1
```

Download the binary and install it somewhere you can write to:

```bash
curl -LO https://github.com/tigawanna/assets-toolbox/releases/latest/download/assets-toolbox-linux-amd64
chmod +x assets-toolbox-linux-amd64
mkdir -p ~/.local/bin
mv assets-toolbox-linux-amd64 ~/.local/bin/assets-toolbox
~/.local/bin/assets-toolbox
```

Add `~/.local/bin` to `PATH` (in `~/.profile` or your shell rc) to launch it by
name from anywhere.

Optional desktop entry (`~/.local/share/applications/assets-toolbox.desktop`):

```ini
[Desktop Entry]
Type=Application
Name=Assets Toolbox
Exec=%h/.local/bin/assets-toolbox
Icon=applications-graphics
Terminal=false
Categories=Graphics;Utility;
```

> Self-updates stage the new binary next to the running one. Installing into
> `/usr/bin` with root means an ordinary user cannot write there, so updates
> will fail. Prefer `~/.local/bin` or another user-writable directory.

## macOS (universal: Apple Silicon and Intel)

Download `assets-toolbox-darwin-universal.zip`, unzip it, and move the bundle:

```bash
curl -LO https://github.com/tigawanna/assets-toolbox/releases/latest/download/assets-toolbox-darwin-universal.zip
unzip assets-toolbox-darwin-universal.zip
mv assets-toolbox.app /Applications/
open /Applications/assets-toolbox.app
```

The app is not notarized, so macOS may block the first launch. Open it from
Finder with **Right-click → Open → Open**, or allow it under
**System Settings → Privacy & Security**.

## Windows (amd64)

Download `assets-toolbox-windows-amd64.exe` and run it. WebView2 is required;
it ships with Windows 11 and many Windows 10 installs, otherwise install the
[WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
SmartScreen may warn because the executable is unsigned — choose **More info →
Run anyway** only after verifying the checksum.

## Updates

Production builds check GitHub on launch and every six hours afterwards. When
an update is found, the updater window offers **Install** followed by
**Restart & Apply**. Dev builds and headless MCP modes never check for updates.

If your install directory is not writable, install the new release manually
using the steps above.
