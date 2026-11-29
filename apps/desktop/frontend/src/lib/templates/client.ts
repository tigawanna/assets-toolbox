import { hasNativeBackend } from "../projects/client";
import { deleteLegacyTemplate, readLegacyTemplates, writeLegacyTemplate } from "./legacy-client";
import type { TemplateInput, TemplateRecord, TemplateTool } from "./types";

// Global templates now live in <user config>/assets-toolbox/templates/index.json.
// The exported API is unchanged so editors, Studio and MCP share one store.

const API = "/api/templates";
const MIGRATED_KEY = "assets-toolbox-templates-migrated";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers });
  const body = await response.text();
  if (!response.ok) {
    let message = `Templates API error (${response.status})`;
    try {
      const parsed = JSON.parse(body) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      // Keep the status-based message.
    }
    throw new Error(message);
  }
  return body ? (JSON.parse(body) as T) : ({} as T);
}

let migration: Promise<void> | null = null;

/** Copy templates from the old IndexedDB store once, then mark it migrated. */
async function ensureMigrated(): Promise<void> {
  if (!hasNativeBackend() || typeof indexedDB === "undefined") return;
  try {
    if (localStorage.getItem(MIGRATED_KEY) === "1") return;
  } catch {
    return;
  }
  if (!migration) {
    migration = (async () => {
      const legacy = await readLegacyTemplates();
      for (const record of legacy) {
        await request(API, {
          method: "POST",
          body: JSON.stringify({
            tool: record.tool,
            name: record.name,
            description: record.description,
            data: record.data,
          }),
        });
      }
      try {
        localStorage.setItem(MIGRATED_KEY, "1");
      } catch {
        // Retry the migration next launch if storage is unavailable.
      }
    })().catch(() => {
      migration = null;
    });
  }
  await migration;
}

/** Global templates are shared by every project inside an app install. */
export async function listTemplates<T = unknown>(
  tool: TemplateTool,
): Promise<Array<TemplateRecord<T>>> {
  if (!hasNativeBackend()) {
    const legacy = await readLegacyTemplates();
    return legacy.filter((template) => template.tool === tool) as Array<TemplateRecord<T>>;
  }
  await ensureMigrated();
  const { templates } = await request<{ templates: Array<TemplateRecord<T>> }>(
    `${API}?tool=${encodeURIComponent(tool)}`,
  );
  return templates ?? [];
}

export async function saveTemplate<T = unknown>(
  input: TemplateInput<T>,
): Promise<TemplateRecord<T>> {
  if (!hasNativeBackend()) return writeLegacyTemplate(input);
  await ensureMigrated();
  const { template } = await request<{ template: TemplateRecord<T> }>(API, {
    method: "POST",
    body: JSON.stringify({
      tool: input.tool,
      name: input.name,
      description: input.description ?? "",
      data: input.data,
    }),
  });
  return template;
}

export async function deleteTemplate(id: string): Promise<void> {
  if (!hasNativeBackend()) {
    await deleteLegacyTemplate(id);
    return;
  }
  await ensureMigrated();
  await request(`${API}/${encodeURIComponent(id)}`, { method: "DELETE" });
}
