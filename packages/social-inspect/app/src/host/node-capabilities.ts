import type { InspectReport } from "../../../src/types";
import { inspectorApiPath, inspectorAssetUrl } from "../inspector-utils";
import type { InspectorCapabilities } from "../ui/capabilities";

/** Standalone host adapter for the TanStack Start API routes. */
export const standaloneInspectorCapabilities: InspectorCapabilities = {
  async inspect(url, signal) {
    const response = await fetch(inspectorApiPath(undefined, "inspect"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
      signal,
    });
    const data = (await response.json()) as InspectReport & { error?: string };
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  },
  assetUrl(url) {
    return inspectorAssetUrl(undefined, url);
  },
};
