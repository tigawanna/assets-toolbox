/**
 * Keeps a README.md with placement notes beside the generated brand files, so
 * pointing an agent at the brand-assets folder is enough for it to know where
 * each file belongs. The note lives in the project library like the assets, so
 * it sits in the same directory (e.g. `.assets-toolbox/assets/brand-assets/`).
 */

import { getProjectClient } from "../../lib/projects/client";
import type { ProjectId } from "../../lib/projects/types";
import {
  BRAND_INSTRUCTIONS_FILE,
  BRAND_INSTRUCTIONS_MIME,
  buildBrandInstructions,
  type BrandGeneratedFile,
  type BrandPromptOptions,
} from "./generated-set";

function base64Text(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(binary);
}

function decodeBase64Text(base64: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
}

/**
 * Write the instructions file that matches the kept files, replacing the old
 * one only when its text changed. An empty set removes the file.
 */
export async function syncBrandInstructions(
  projectId: ProjectId,
  files: readonly BrandGeneratedFile[],
  options: BrandPromptOptions,
): Promise<void> {
  const text = buildBrandInstructions(files, options);
  const client = getProjectClient();
  try {
    const assets = await client.listAssets(projectId);
    const existing = assets.find(
      (asset) => asset.name === BRAND_INSTRUCTIONS_FILE && asset.origin?.tool === "brand",
    );
    if (!text) {
      if (existing) await client.deleteAsset(projectId, existing.id);
      return;
    }
    if (existing) {
      const current = decodeBase64Text(await client.getAssetBlob(projectId, existing.id));
      if (current === text) return;
      await client.deleteAsset(projectId, existing.id);
    }
    await client.addAsset(projectId, {
      name: BRAND_INSTRUCTIONS_FILE,
      mime: BRAND_INSTRUCTIONS_MIME,
      base64: base64Text(text),
      kind: "generated",
      origin: { tool: "brand" },
    });
  } catch {
    // The board works without the note; a later generation retries the write.
  }
}
