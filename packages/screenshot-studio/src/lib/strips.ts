import {
  boardCollections,
  collectionBottom,
  collectionFill,
  collectionFrame,
  collectionOrigin,
  COLLECTION_GAP,
  DEFAULT_COLLECTION_ID,
  defaultCollection,
  mirrorBoard,
  type SceneCollection,
} from "@/lib/scenes";
import { findPreset, STORE_LISTINGS, type StoreName } from "@/lib/presets";
import { boardBaseName, fileSlug } from "@/lib/store-rules";
import type { BoardRow, StudioNode } from "@/lib/studio";

/** A strip to add in one of the store sizes. */
export interface NewStrip {
  store: StoreName;
  presetId: string;
  /** Left out, the strip gets as many slices as the preset suggests. */
  slices?: number;
  name?: string;
}

function storeName(store: StoreName): string {
  return STORE_LISTINGS.find((listing) => listing.id === store)?.label ?? store;
}

/** Refuses more slices than the store takes. A strip that already has too many can still be edited. */
export function checkSliceCount(strip: SceneCollection, sliceCount: number): void {
  const { max, label, store } = collectionFrame(strip);
  if (sliceCount <= max || sliceCount <= strip.sliceCount) return;
  throw new Error(`${storeName(store)} takes at most ${max} for ${label}`);
}

/** Why the store would turn this strip down, or null when it fits. The pixel size itself is always exact. */
export function stripProblem(strip: SceneCollection): string | null {
  const { min, max, label, store, retired } = collectionFrame(strip);
  const by = storeName(store);
  if (retired === true) return `${by} does not take this size any more. Pick another one.`;
  if (strip.sliceCount > max) {
    return `${by} takes at most ${max} for ${label}. Remove ${strip.sliceCount - max}.`;
  }
  if (strip.sliceCount < min) {
    return `${by} asks for at least ${min} for ${label}. Add ${min - strip.sliceCount}.`;
  }
  return null;
}

/**
 * What a strip's files are called before the number, such as "android-play-store-phone-my-app". The strip name is
 * added only when it says more than the size does.
 */
export function exportStem(boardName: string, strip: SceneCollection): string {
  const { file, label } = collectionFrame(strip);
  const board = boardBaseName(boardName);
  let name = boardBaseName(strip.name);
  if (name === label) name = "";
  else if (name.startsWith(`${label} `)) name = name.slice(label.length + 1);
  const parts = [board === "Untitled" ? "" : board, name].filter((part) => part !== "");
  return [file, ...parts.map(fileSlug)].join("-");
}

function freeName(label: string, taken: Set<string>): string {
  let name = label;
  for (let count = 2; taken.has(name); count += 1) name = `${label} ${count}`;
  return name;
}

/** True for the strip a new board starts with, as long as nobody has done anything with it. */
function isUntouched(strip: SceneCollection, nodes: StudioNode[]): boolean {
  const first = defaultCollection();
  const fill = collectionFill(strip);
  return (
    nodes.length === 0 &&
    strip.id === DEFAULT_COLLECTION_ID &&
    strip.name === first.name &&
    strip.store === first.store &&
    strip.presetId === first.presetId &&
    strip.sliceCount === first.sliceCount &&
    fill.color === first.background &&
    (fill.imageId ?? "") === "" &&
    fill.bands.length === 0
  );
}

/**
 * Adds empty strips in the exact sizes a store asks for, stacked under the others. They take the place of the strip a
 * new board starts with if it was never used, so it does not end up in the export.
 */
export function addStrips(
  board: BoardRow,
  nodes: StudioNode[],
  strips: NewStrip[],
): { board: BoardRow; added: SceneCollection[] } {
  if (strips.length === 0) throw new Error("Pick at least one size");
  const current = boardCollections(board);
  const first = current[0] ?? defaultCollection();
  const origin = collectionOrigin(board, first.id);
  const kept = current.length === 1 && isUntouched(first, nodes) ? [] : current;
  const names = new Set(kept.map((strip) => strip.name));
  const added: SceneCollection[] = [];
  for (const { store, presetId, slices, name } of strips) {
    const preset = findPreset(store, presetId);
    if (preset === undefined || preset.retired === true) {
      throw new Error(`Unknown preset ${store}/${presetId}`);
    }
    const sliceCount = slices ?? preset.start;
    if (!Number.isInteger(sliceCount) || sliceCount < 1 || sliceCount > preset.max) {
      throw new Error(`${preset.label} takes 1 to ${preset.max} slices`);
    }
    const placed = [...kept, ...added];
    const strip: SceneCollection = {
      id: `col-${crypto.randomUUID().slice(0, 8)}`,
      name: freeName(name?.trim() || preset.label, names),
      store,
      presetId,
      sliceCount,
      background: defaultCollection().background,
      x: origin.x,
      y:
        placed.length === 0
          ? origin.y
          : collectionBottom({ ...board, collections: placed }) + COLLECTION_GAP,
    };
    names.add(strip.name);
    added.push(strip);
  }
  return { board: mirrorBoard({ ...board, collections: [...kept, ...added] }), added };
}

/** History entry for new strips. */
export function addedLabel(added: SceneCollection[]): string {
  return added.length === 1 ? `Add ${added[0]!.name}` : `Add ${added.length} strips`;
}
