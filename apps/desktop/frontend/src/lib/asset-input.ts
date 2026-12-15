import { getAssetApp, type AssetInput } from "./asset-generation";
import { pickProjectFiles } from "./project-files";
import { getProjectClient } from "./projects/client";
import type { AssetId } from "./projects/types";

export interface WebAssetSelection {
  input: AssetInput;
  preview: string;
}

/**
 * Browser fallback for the native file dialog. It only reads the image for
 * preview — the handle is deliberately non-native, so generation stays disabled
 * outside the Wails app.
 */
export function selectWebImage(): Promise<WebAssetSelection | null> {
  return new Promise((resolve, reject) => {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept =
      ".png,.svg,.jpg,.jpeg,.webp,.ico,image/png,image/svg+xml,image/jpeg,image/webp,image/x-icon";
    picker.hidden = true;

    const finish = (selection: WebAssetSelection | null, error?: Error) => {
      picker.remove();
      if (error) reject(error);
      else resolve(selection);
    };

    picker.addEventListener("change", () => {
      const file = picker.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => finish(null, new Error("Could not read that image."));
      reader.onload = () => {
        const result = reader.result;
        finish({
          input: {
            handle: `web:${file.name}:${file.size}`,
            name: file.name,
            size: file.size,
            mimeType: file.type || "image/png",
          },
          preview: typeof result === "string" ? result : "",
        });
      };
      reader.readAsDataURL(file);
    });

    document.body.append(picker);
    picker.click();
  });
}

export interface ProjectImageSelection extends WebAssetSelection {
  assetId: AssetId;
}

/** The native dialog reports a cancelled pick as an error. */
function isCancelledPick(cause: unknown): boolean {
  return /no image selected/i.test(cause instanceof Error ? cause.message : String(cause));
}

/**
 * Import one image from the computer. On desktop this is the native OS file
 * dialog; in the browser preview it falls back to a plain file input. The image
 * is stored in the project library and staged as a native handle when the
 * runtime supports it (the same path used when restoring a source after a
 * restart).
 */
export async function selectNativeImage(
  projectId: string,
  role: string,
): Promise<ProjectImageSelection | null> {
  const app = getAssetApp();
  let selection: WebAssetSelection | null;
  let base64: string;

  if (app) {
    let selected: AssetInput;
    try {
      selected = await app.SelectAssetImage(role);
    } catch (cause) {
      if (isCancelledPick(cause)) return null;
      throw cause;
    }
    base64 = await app.GetAssetInputPreview(selected.handle);
    selection = {
      input: selected,
      preview: `data:${selected.mimeType || "image/png"};base64,${base64}`,
    };
  } else {
    selection = await selectWebImage();
    if (!selection) return null;
    base64 = selection.preview.split(",").at(-1) ?? "";
  }

  const asset = await getProjectClient().addAsset(projectId as `p_${string}`, {
    name: selection.input.name,
    mime: selection.input.mimeType || "image/png",
    base64,
  });

  let input = selection.input;
  const staged = await app?.StageProjectAsset?.(projectId, asset.id, role);
  if (staged) input = staged;

  return { ...selection, input, assetId: asset.id as AssetId };
}

/**
 * Import a project/Pictures/Downloads image through the in-app browser, store
 * it in the project library, and stage a native handle when generation is
 * available (same path used when restoring a source after a restart).
 */
export async function selectProjectImage(
  projectId: string,
  role: string,
): Promise<ProjectImageSelection | null> {
  const files = await pickProjectFiles({
    title: "Choose an image from your project",
    accept: "images",
    multiple: false,
  });
  const file = files?.[0];
  if (!file) return null;

  const preview = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.readAsDataURL(file);
  });
  const base64 = preview.split(",").at(-1) ?? "";
  const asset = await getProjectClient().addAsset(projectId as `p_${string}`, {
    name: file.name,
    mime: file.type || "image/png",
    base64,
  });

  let input: AssetInput = {
    handle: `web:${file.name}:${file.size}`,
    name: file.name,
    size: file.size,
    mimeType: file.type || "image/png",
  };
  const staged = await getAssetApp()?.StageProjectAsset?.(projectId, asset.id, role);
  if (staged) input = staged;

  return { input, preview, assetId: asset.id as AssetId };
}
