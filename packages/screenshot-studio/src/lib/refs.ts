import { parseBandSelection, parseSliceSelection } from "@/lib/bands";
import {
  boardCollections,
  collectionFill,
  findCollection,
  findCollectionForBand,
  parseCollectionSelection,
} from "@/lib/scenes";
import type { BoardRow, StudioNode } from "@/lib/studio";

/**
 * A ref names one thing on one board, so it can be pasted to an agent:
 *   screenshot-studio/<project>/layer/<id>
 *   screenshot-studio/<project>/strip/<id>
 *   screenshot-studio/<project>/strip/<id>/slice/<n>   (or <from>-<to>, from 1)
 */
export const STUDIO_REF_PREFIX = "screenshot-studio";

export interface StudioRef {
  projectId: string;
  kind: "layer" | "strip";
  id: string;
  /** Zero-based slices of a strip. */
  slices?: { start: number; count: number };
}

export function parseStudioRef(value: string): StudioRef | null {
  const match =
    /^screenshot-studio\/([^/\s]+)\/(layer|strip)\/([^/\s]+)(?:\/slice\/(\d+)(?:-(\d+))?)?$/.exec(
      value.trim(),
    );
  if (match === null) return null;
  const [, projectId = "", kind, id = "", from, to] = match;
  if (kind === "layer") return from === undefined ? { projectId, kind, id } : null;
  if (from === undefined) return { projectId, kind: "strip", id };
  const start = Number(from) - 1;
  const count = Number(to ?? from) - start;
  return start < 0 || count < 1 ? null : { projectId, kind: "strip", id, slices: { start, count } };
}

/** The ref for a canvas selection, or for the first strip when nothing is selected. */
export function studioRef(
  projectId: string,
  selection: string | null,
  board: BoardRow,
  nodes: StudioNode[],
): string {
  const base = `${STUDIO_REF_PREFIX}/${projectId}`;
  if (selection !== null && nodes.some((node) => node.id === selection)) {
    return `${base}/layer/${selection}`;
  }
  const slice = parseSliceSelection(selection);
  if (slice !== null) {
    const strip = findCollection(board, slice.collectionId);
    return `${base}/strip/${strip.id}/slice/${slice.index + 1}`;
  }
  const bandId = parseBandSelection(selection);
  const bandStrip = bandId === null ? undefined : findCollectionForBand(board, bandId);
  const band = bandStrip && collectionFill(bandStrip).bands.find((item) => item.id === bandId);
  if (bandStrip && band) {
    const last = band.start + band.count;
    const span = band.count === 1 ? `${last}` : `${band.start + 1}-${last}`;
    return `${base}/strip/${bandStrip.id}/slice/${span}`;
  }
  const stripId = parseCollectionSelection(selection) ?? boardCollections(board)[0]?.id;
  return `${base}/strip/${findCollection(board, stripId).id}`;
}
