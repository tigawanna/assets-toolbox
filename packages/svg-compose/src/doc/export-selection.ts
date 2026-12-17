/**
 * Export part of the document: one or more selected objects as a standalone
 * SVG, the way Figma's "Copy as SVG" / per-layer export works.
 *
 * Each object keeps exactly how it looks on the canvas: the transforms of
 * the groups it sits in are kept as wrapper `<g transform>`s (outermost
 * first), and anything it references by `url(#id)` / `href="#id"`
 * (gradients, clip paths, masks, symbols) is copied into `<defs>`.
 */
import { safeBBox, type Box } from "./export";

const SVG_NS = "http://www.w3.org/2000/svg";
const round = (value: number) => Math.round(value * 1000) / 1000;

/** Wrap a clone of `element` in its ancestors' transforms, up to `docGroup`. */
function placedClone({ element, docGroup }: { element: Element; docGroup: Element }): Element {
  let placed = element.cloneNode(true) as Element;
  for (
    let parent = element.parentElement;
    parent && parent !== docGroup;
    parent = parent.parentElement
  ) {
    const transform = parent.getAttribute("transform");
    if (!transform) continue;
    const wrapper = document.createElementNS(SVG_NS, "g");
    wrapper.setAttribute("transform", transform);
    wrapper.append(placed);
    placed = wrapper;
  }
  return placed;
}

/** Ids referenced by `url(#id)` or `href="#id"` inside `root`, followed transitively. */
function referencedDefs({ roots, docGroup }: { roots: Element[]; docGroup: Element }): Element[] {
  const found = new Map<string, Element>();
  const scan = (markup: string) => {
    for (const match of markup.matchAll(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)|href="#([^"]+)"/g)) {
      const id = match[1] ?? match[2];
      if (!id || found.has(id)) continue;
      const target =
        docGroup.ownerDocument.getElementById(id) ?? docGroup.querySelector(`[id="${id}"]`);
      if (!target) continue;
      found.set(id, target);
      scan(target.outerHTML);
    }
  };
  for (const root of roots) scan(root.outerHTML);
  // A def that is itself one of the exported objects is already included.
  return [...found.values()].filter((def) => !roots.some((root) => root.contains(def)));
}

/**
 * Measure the wrapped objects in document coordinates. Browsers lay them out
 * in a hidden host; test DOMs without getBBox fall back to `fallback`.
 */
function measure({
  content,
  host,
  fallback,
}: {
  content: Element;
  host?: Element;
  fallback: Box;
}): Box {
  if (!host) return fallback;
  host.append(content);
  try {
    return safeBBox(content, fallback);
  } finally {
    content.remove();
  }
}

/**
 * Serialize `elements` (all inside `docGroup`) into one standalone SVG.
 * `host` is an untransformed element in the live `<svg>` where the content
 * can be measured; it must not be part of the exported document.
 */
export function serializeElements({
  elements,
  docGroup,
  host,
  padding = 0,
}: {
  elements: Element[];
  docGroup: Element;
  host?: Element;
  padding?: number;
}): string | null {
  const roots = elements.filter(
    // Drop objects whose ancestor is also selected: the ancestor brings them.
    (element) => !elements.some((other) => other !== element && other.contains(element)),
  );
  if (roots.length === 0) return null;
  const content = document.createElementNS(SVG_NS, "g");
  content.append(...roots.map((element) => placedClone({ element, docGroup })));
  const box = measure({ content, host, fallback: { x: 0, y: 0, width: 100, height: 100 } });
  const defs = referencedDefs({ roots, docGroup });
  const defsMarkup = defs.length ? `<defs>${defs.map((def) => def.outerHTML).join("")}</defs>` : "";
  const x = box.x - padding;
  const y = box.y - padding;
  const width = box.width + padding * 2;
  const height = box.height + padding * 2;
  return (
    `<svg xmlns="${SVG_NS}" width="${round(width)}" height="${round(height)}" ` +
    `viewBox="${round(x)} ${round(y)} ${round(width)} ${round(height)}">` +
    `${defsMarkup}${content.innerHTML}</svg>`
  );
}

/**
 * A stable file name for one exported object: its layer name, or its id when
 * it has none. Re-exporting the same object gives the same name, so the host
 * overwrites the earlier file instead of adding a copy. When another object
 * in the document shares the layer name, the id is appended so the two never
 * overwrite each other.
 */
export function exportFileName({
  element,
  docGroup,
}: {
  element: Element;
  docGroup: Element;
}): string {
  const label = element.getAttribute("data-name") ?? "";
  const slug = label
    .replace(/\.svg$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  if (!slug) return `icon-${element.id || "untitled"}.svg`;
  const shared = Array.from(docGroup.querySelectorAll("[data-name]")).filter(
    (other) => other !== element && other.getAttribute("data-name") === label,
  );
  return shared.length > 0 ? `${slug}-${element.id}.svg` : `${slug}.svg`;
}
