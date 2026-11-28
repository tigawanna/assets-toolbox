import type { InspectorCapabilities } from "@tigawanna/social-inspect/ui";

type InspectResponse = Awaited<ReturnType<InspectorCapabilities["inspect"]>> & {
  error?: string;
};

const inspect: InspectorCapabilities["inspect"] = async (url, signal) => {
  const response = await fetch("/api/inspect", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
    signal,
  });
  const data = (await response.json()) as InspectResponse;
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
};

export const desktopInspectorCapabilities: InspectorCapabilities = {
  inspect,
  assetUrl: (url) => `/api/asset?url=${encodeURIComponent(url)}`,
};
