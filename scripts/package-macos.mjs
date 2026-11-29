import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktopDirectory = path.join(repositoryRoot, "apps", "desktop");
const binDirectory = path.join(desktopDirectory, "build", "bin");
const appBundle = path.join(binDirectory, "assets-toolbox.app");
const archDirectory = path.join(binDirectory, "darwin-arch");
const appVersion = (process.env.APP_VERSION ?? "0.1.0").replace(/^v/, "");

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { cwd: desktopDirectory, stdio: "inherit", env });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message ?? `${command} exited with ${result.status}`);
  }
}

fs.rmSync(appBundle, { recursive: true, force: true });
fs.rmSync(archDirectory, { recursive: true, force: true });
fs.mkdirSync(path.join(appBundle, "Contents", "MacOS"), { recursive: true });
fs.mkdirSync(path.join(appBundle, "Contents", "Resources"), { recursive: true });
fs.mkdirSync(archDirectory, { recursive: true });

const binaries = [];
for (const arch of ["amd64", "arm64"]) {
  const output = path.join(archDirectory, `assets-toolbox-${arch}`);
  run(
    "go",
    [
      "build",
      "-tags",
      "gtk3,production",
      "-trimpath",
      "-ldflags",
      `-s -w -X main.appVersion=${appVersion}`,
      "-o",
      output,
      ".",
    ],
    {
      ...process.env,
      GOOS: "darwin",
      GOARCH: arch,
      CGO_ENABLED: "1",
    },
  );
  binaries.push(output);
}

run("lipo", [
  "-create",
  ...binaries,
  "-output",
  path.join(appBundle, "Contents", "MacOS", "assets-toolbox"),
]);

fs.writeFileSync(
  path.join(appBundle, "Contents", "Info.plist"),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Assets Toolbox</string>
  <key>CFBundleDisplayName</key><string>Assets Toolbox</string>
  <key>CFBundleIdentifier</key><string>com.tigawanna.assets-toolbox</string>
  <key>CFBundleExecutable</key><string>assets-toolbox</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>${process.env.RELEASE_TAG?.replace(/^v/, "") ?? "0.1.0"}</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`,
);
fs.copyFileSync(
  path.join(desktopDirectory, "build", "appicon.png"),
  path.join(appBundle, "Contents", "Resources", "assets-toolbox.png"),
);
fs.rmSync(archDirectory, { recursive: true, force: true });

console.log(`Packaged ${appBundle}`);
