import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { generateExpoAssets } from "../src/assets";
import { configPath } from "../src/utils";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "expo-assets-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const icon = join(import.meta.dirname, "fixtures", "logo.svg");

/** Width and height of the non-transparent pixels in a PNG. */
async function artSize(file: string): Promise<{ width: number; height: number }> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let minX = info.width;
  let minY = info.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] === 0) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return { width: maxX - minX + 1, height: maxY - minY + 1 };
}

describe("generateExpoAssets", () => {
  it("sizes the adaptive foreground by the drawn art, not the SVG viewBox", async () => {
    const shape = '<rect width="100" height="50" rx="8" fill="#e01b24"/>';
    const dir = makeTempDir();
    const tight = join(dir, "tight.svg");
    const padded = join(dir, "padded.svg");
    writeFileSync(
      tight,
      `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50">${shape}</svg>`,
    );
    writeFileSync(
      padded,
      `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="-100 -75 300 200">${shape}</svg>`,
    );
    const sizes = [];
    for (const source of [tight, padded]) {
      const out = makeTempDir();
      await generateExpoAssets({ icon: source, outDir: out, writeConfig: false });
      sizes.push(await artSize(join(out, "adaptive-icon.png")));
    }
    for (const size of sizes) {
      expect(size.width).toBeGreaterThanOrEqual(430);
      expect(size.width).toBeLessThanOrEqual(432);
      expect(size.height).toBeGreaterThanOrEqual(214);
      expect(size.height).toBeLessThanOrEqual(217);
    }
  });

  it("writes the Expo asset set with the expected dimensions", async () => {
    const out = makeTempDir();
    const result = await generateExpoAssets({ icon, outDir: out });

    expect(result.assets.map((asset) => asset.name).sort()).toEqual(
      [
        "adaptive-icon.png",
        "android-icon-background.png",
        "android-icon-monochrome.png",
        "favicon.png",
        "icon.png",
        "notification-icon.png",
        "play-store-icon.png",
        "splash-icon.png",
      ].sort(),
    );

    const dimensions = Object.fromEntries(
      result.assets.map((asset) => [asset.name, `${asset.width}x${asset.height}`]),
    );
    expect(dimensions).toMatchObject({
      "icon.png": "1024x1024",
      "play-store-icon.png": "512x512",
      "adaptive-icon.png": "1024x1024",
      "splash-icon.png": "1024x1024",
      "favicon.png": "48x48",
      "notification-icon.png": "96x96",
    });

    for (const asset of result.assets) {
      const meta = await sharp(join(out, asset.name)).metadata();
      expect(meta.width).toBe(asset.width);
      expect(meta.height).toBe(asset.height);
    }
  });

  it("writes an app.json fragment with paths relative to the project", async () => {
    const out = makeTempDir();
    const result = await generateExpoAssets({
      icon,
      outDir: out,
      imageWidth: 180,
      splashBackground: "#101010",
    });

    expect(result.config.expo.icon).toBe(configPath(out, "icon.png"));
    expect(result.config.expo.web.favicon).toBe(configPath(out, "favicon.png"));
    const plugin = result.config.expo.plugins[0];
    expect(plugin?.[0]).toBe("expo-splash-screen");
    expect(plugin?.[1]).toMatchObject({ imageWidth: 180, backgroundColor: "#101010" });
    expect(JSON.parse(readFileSync(result.configPath ?? "", "utf8"))).toEqual(result.config);
    expect(result.agentPrompt).toContain("app.json");
  });

  it("makes the monochrome icon a white silhouette on transparency", async () => {
    const out = makeTempDir();
    await generateExpoAssets({ icon, outDir: out });

    const { data, info } = await sharp(join(out, "android-icon-monochrome.png"))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const corner = 4 * (10 * info.width + 10);
    expect(data[corner + 3]).toBe(0); // transparent outside the logo

    const center = 4 * ((info.height / 2) * info.width + info.width / 2);
    expect(data[center + 3]).toBe(255); // opaque inside
    expect(data[center]).toBe(255); // white
    expect(data[center + 1]).toBe(255);
    expect(data[center + 2]).toBe(255);
  });

  it("honors dark/tinted sources and the no-monochrome flag", async () => {
    const out = makeTempDir();
    const result = await generateExpoAssets({
      icon,
      darkIcon: icon,
      tintedIcon: icon,
      noMonochrome: true,
      outDir: out,
    });

    const names = result.assets.map((asset) => asset.name);
    expect(names).toContain("splash-icon-dark.png");
    expect(names).toContain("ios-tinted.png");
    expect(names).not.toContain("android-icon-monochrome.png");
  });
});
