import type { SceneCollection, StudioNode } from "@tigawanna/screenshot-studio/core";

/**
 * Short fingerprints of what an agent was shown. An agent sends one back with
 * an edit, so an edit planned before the user changed that same thing is refused
 * instead of overwriting it. Each layer and strip has its own, so work on one
 * never blocks work on another.
 */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
  let hash = 0x811c9dc5; // FNV-1a
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** The stacking order is left out: it has its own version, and restacking touches every layer. */
export function layerVersion(node: StudioNode): string {
  return fingerprint(
    Object.fromEntries(Object.entries(node).filter(([key]) => key !== "z" && !key.startsWith("$"))),
  );
}

export function stripVersion(strip: SceneCollection): string {
  return fingerprint(strip);
}

export function orderVersion(ids: string[]): string {
  return fingerprint(ids);
}
