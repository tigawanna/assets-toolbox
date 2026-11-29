import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktopDirectory = path.join(repositoryRoot, "apps", "desktop");
const buildDirectory = path.join(desktopDirectory, "build");

const args = process.argv.slice(2);
function option(name, fallback) {
  const flag = `--${name}`;
  const index = args.indexOf(flag);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const binaryPath = path.resolve(
  option("binary", path.join(buildDirectory, "bin", "assets-toolbox-linux-amd64")),
);
const iconPath = path.resolve(option("icon", path.join(buildDirectory, "appicon.png")));
const outputDirectory = path.resolve(option("out", path.join(buildDirectory, "dist")));
const releaseTag = option("version", process.env.RELEASE_TAG ?? "v0.0.0");

/** Turn a release tag into a version usable by both dpkg and the tarball name. */
function normalizeVersion(tag) {
  const candidate = tag
    .trim()
    .replace(/^v/, "")
    .replace(/[^A-Za-z0-9.+~-]/g, "");
  return /^[0-9]/.test(candidate) ? candidate : "0.0.0";
}

// Debian does not allow a hyphen when there is no revision component; `~`
// sorts before the final release, which is what we want for pre-releases.
function debVersion(version) {
  return version.replace(/-/g, "~");
}

const version = normalizeVersion(releaseTag);
const versionForDeb = debVersion(version);
const packageName = "assets-toolbox";
const binaryName = "assets-toolbox-linux-amd64";
const tarballName = `${binaryName}.tar.gz`;
const debName = `${packageName}_${versionForDeb}_amd64.deb`;

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit" });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message ?? `${command} exited with ${result.status}`);
  }
}

if (!fs.existsSync(binaryPath)) {
  throw new Error(`Built binary not found at ${binaryPath}. Run wails3 build first.`);
}
if (!fs.existsSync(iconPath)) {
  throw new Error(`App icon not found at ${iconPath}.`);
}

for (const directory of [outputDirectory, path.join(buildDirectory, "package")]) {
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
}

const packageRoot = path.join(buildDirectory, "package");
const debianDirectory = path.join(packageRoot, "deb", "DEBIAN");
const debBinDirectory = path.join(packageRoot, "deb", "usr", "bin");
const debDesktopDirectory = path.join(packageRoot, "deb", "usr", "share", "applications");
const debIconDirectory = path.join(
  packageRoot,
  "deb",
  "usr",
  "share",
  "icons",
  "hicolor",
  "512x512",
  "apps",
);
for (const directory of [debianDirectory, debBinDirectory, debDesktopDirectory, debIconDirectory]) {
  fs.mkdirSync(directory, { recursive: true });
}

const desktopEntry = `[Desktop Entry]
Type=Application
Name=Assets Toolbox
Comment=Generate brand, social preview, Expo and store-listing assets
Exec=assets-toolbox
Icon=assets-toolbox
Terminal=false
Categories=Graphics;Utility;
`;

const control = `Package: ${packageName}
Version: ${versionForDeb}
Section: utils
Priority: optional
Architecture: amd64
Maintainer: Tigawanna <denniskinuthiaw@gmail.com>
Homepage: https://github.com/tigawanna/assets-toolbox
Depends: libgtk-3-0, libwebkit2gtk-4.1-0, libjavascriptcoregtk-4.1-0, libsoup-3.0-0, libayatana-appindicator3-1
Description: Desktop toolkit for brand and store-listing assets
 Assets Toolbox bundles SVG composition, social preview inspection, brand
 assets, Expo assets, screenshot capture and sound tools in one desktop app.
`;

fs.writeFileSync(path.join(debianDirectory, "control"), control);
fs.copyFileSync(binaryPath, path.join(debBinDirectory, packageName));
fs.chmodSync(path.join(debBinDirectory, packageName), 0o755);
const debDesktopEntryPath = path.join(debDesktopDirectory, `${packageName}.desktop`);
fs.writeFileSync(debDesktopEntryPath, desktopEntry);
fs.chmodSync(debDesktopEntryPath, 0o644);
fs.copyFileSync(iconPath, path.join(debIconDirectory, `${packageName}.png`));

const debPath = path.join(outputDirectory, debName);
run("dpkg-deb", ["--build", "--root-owner-group", path.join(packageRoot, "deb"), debPath]);

// The archive keeps the executable bit, which a bare GitHub artifact does not.
const archiveName = binaryName;
const archiveRoot = path.join(packageRoot, "tarball", archiveName);
fs.mkdirSync(archiveRoot, { recursive: true });
fs.copyFileSync(binaryPath, path.join(archiveRoot, packageName));
fs.chmodSync(path.join(archiveRoot, packageName), 0o755);
const archiveDesktopEntryPath = path.join(archiveRoot, `${packageName}.desktop`);
fs.writeFileSync(archiveDesktopEntryPath, desktopEntry);
fs.chmodSync(archiveDesktopEntryPath, 0o644);
fs.copyFileSync(iconPath, path.join(archiveRoot, `${packageName}.png`));
fs.writeFileSync(
  path.join(archiveRoot, "INSTALL.txt"),
  `Assets Toolbox ${version} for Linux (amd64)

Requires a desktop distribution with WebKitGTK 4.1, GTK 3 and libsoup 3
(Debian 12 or Ubuntu 23.04 and newer).

Run without installing:

  tar -xzf ${tarballName}
  cd ${archiveName}
  ./${packageName}

Debian and Ubuntu users can install the .deb package instead:

  sudo apt install ./${debName}
  assets-toolbox
`,
);

run("tar", [
  "--owner=0",
  "--group=0",
  "--numeric-owner",
  "-czf",
  path.join(outputDirectory, tarballName),
  "-C",
  path.join(packageRoot, "tarball"),
  archiveName,
]);

console.log(`Packaged ${version}:`);
console.log(`  ${debPath}`);
console.log(`  ${path.join(outputDirectory, tarballName)}`);
