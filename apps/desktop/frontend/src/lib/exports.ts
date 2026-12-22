import { notifySaved } from "./toast";

export type ExportTool = "compose" | "studio" | "brand" | "expo" | "web-store";

/** Native export bindings. Optional so browser previews keep their downloads. */
export interface ExportApp {
  SaveProjectExport?(
    projectID: string,
    tool: ExportTool,
    name: string,
    dataURL: string,
  ): Promise<string>;
  SaveAssetArtifactToProject?(
    jobID: string,
    projectID: string,
    tool: ExportTool,
    name: string,
  ): Promise<string>;
  /** Writes every file of a job into the project's export folder; returns that folder. */
  SaveAssetSetToProject?(jobID: string, projectID: string, tool: ExportTool): Promise<string>;
}

interface ExportWindow extends Window {
  go?: { main?: { App?: ExportApp } };
}

export function getExportApp(): ExportApp | null {
  if (typeof window === "undefined") return null;
  return (window as ExportWindow).go?.main?.App ?? null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(binary);
}

export function bytesDataUrl(mime: string, bytes: Uint8Array): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

export function textDataUrl(mime: string, text: string): string {
  return bytesDataUrl(mime, new TextEncoder().encode(text));
}

/** Write a browser-generated file to the project folder and report the path. */
export async function saveProjectExport(
  projectID: string | undefined,
  tool: ExportTool,
  name: string,
  dataURL: string,
  title?: string,
): Promise<string | null> {
  const app = getExportApp();
  if (!app?.SaveProjectExport || !projectID) return null;
  const path = await app.SaveProjectExport(projectID, tool, name, dataURL);
  notifySaved(path, title);
  return path;
}
