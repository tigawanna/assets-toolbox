import {
  boardCollections,
  collectionFill,
  collectionFrame,
  collectionSelectionId,
  createSliceBand,
  DEVICE_MODEL_IDS,
  eventGroup,
  findCollection,
  findPreset,
  layerOrder,
  listPresets,
  parseStudioRef,
  patchBand,
  resizeDevice,
  retargetDevice,
  selectionCollection,
  sizeLabel,
  setBandSpan,
  stackNodes,
  stripProblem,
  studioRef,
  writeBoardFill,
  type AssetRow,
  type BoardRow,
  type DeviceModelId,
  type DeviceNode,
  type SceneCollection,
  type ShapeKind,
  type StoreName,
  type StudioNode,
  type StudioSnapshot,
} from "@tigawanna/screenshot-studio/core";
import {
  createStudioCollections,
  createStudioMutations,
  exportSnapshotSlices,
  pictureOfSlices,
  type AgentEdit,
  type StudioEdits,
  type StudioLiveBoard,
} from "@tigawanna/screenshot-studio/ui";

import { noteAgentDone, noteAgentStep } from "../agent-activity";
import { saveProjectExports } from "../exports";
import { isFollowingAgent, openPageForAgent } from "../follow-agent";
import { getActiveProjectId } from "../projects/client";
import { isProjectId } from "../projects/types";
import { notify } from "../toast";
import { desktopStudioApi } from "./api";
import { getLiveBoard, waitForLiveBoard } from "./live-board";
import { layerVersion, orderVersion, stripVersion } from "./live-version";

/**
 * The studio_* tools of the live MCP server (internal/app/live_mcp.go, which
 * also checks the arguments). Each one goes through the open board's own
 * mutations, the path a click takes, so an edit is on screen at once, in the
 * user's undo history, and queued with whatever the user is doing.
 */

type Args = Record<string, unknown>;

/** A board while one call works on it. */
interface Board extends StudioLiveBoard {
  /** The board's edits, tagged so that one undo takes back the whole call. */
  edits: StudioEdits;
  /** Marks and animates an edit on the canvas; does nothing for a quiet agent. */
  show(edit: AgentEdit): Promise<void>;
  /** What this call itself last made of a layer or strip, by id. */
  seen: Map<string, string>;
}

/** Long enough for the first visit on a cold dev server, which took 12 s. */
const OPEN_BOARD_MS = 20_000;
/** Someone who leaves the board during a run of edits is not pulled back to it. */
const SAME_RUN_MS = 60_000;

const text = (args: Args, key: string) => args[key] as string | undefined;
const number = (args: Args, key: string) => args[key] as number | undefined;

/** The project the arguments name, by id or inside a ref. */
function projectOf(args: Args): string | undefined {
  const ref = [args.ref, args.strip, ...((args.refs as string[] | undefined) ?? [])]
    .map((value) => (typeof value === "string" ? parseStudioRef(value) : null))
    .find((value) => value !== null);
  const asked = text(args, "projectId");
  if (asked && ref && ref.projectId !== asked) {
    throw new Error(`That ref is on project ${ref.projectId}, not ${asked}`);
  }
  return asked || ref?.projectId;
}

function requestedProject(args: Args): string {
  const id = projectOf(args) || getLiveBoard()?.projectId || getActiveProjectId();
  if (!id) throw new Error("No project is open. Pass projectId; projects.list has them.");
  if (!isProjectId(id)) throw new Error(`${id} is not a project id`);
  return id;
}

let lastEdit = { projectId: "", at: -SAME_RUN_MS };

/**
 * Runs `work` on the project's board: the one on screen, or one loaded for this
 * edit. A quiet agent never has a board opened for it. If the user has the board
 * open anyway, its edits still go through it, just without the animation.
 */
async function onBoard<T>(
  projectId: string,
  quiet: boolean,
  work: (board: Board) => Promise<T>,
): Promise<T> {
  const sameRun = lastEdit.projectId === projectId && performance.now() - lastEdit.at < SAME_RUN_MS;
  let board = getLiveBoard()?.projectId === projectId ? getLiveBoard() : null;
  if (!quiet) {
    if (board === null && !sameRun && isFollowingAgent() && openPageForAgent(projectId, "studio")) {
      board = await waitForLiveBoard(projectId, OPEN_BOARD_MS);
    }
    lastEdit = { projectId, at: performance.now() };
  }
  if (board !== null) {
    await board.mutations.flush(); // let a load or the user's own edit land first
    return inOneStep(board, quiet, work);
  }

  const collections = createStudioCollections(`agent:${projectId}:${crypto.randomUUID()}`);
  const mutations = createStudioMutations({ projectId, collections, api: desktopStudioApi });
  try {
    await mutations.hydrate();
    const background: StudioLiveBoard = {
      projectId,
      mutations,
      read: () => ({
        board: collections.board.toArray[0]!,
        nodes: collections.nodes.toArray,
        assets: collections.assets.toArray,
      }),
      selection: () => null,
    };
    return await inOneStep(background, quiet, work);
  } finally {
    mutations.dispose();
  }
}

/** Runs a call so that it is one undo step, and leaves nothing behind when it fails. */
async function inOneStep<T>(
  live: StudioLiveBoard,
  quiet: boolean,
  work: (board: Board) => Promise<T>,
): Promise<T> {
  const group = `agent:${crypto.randomUUID()}`;
  let edited = false;
  const edits = new Proxy(live.mutations.grouped(group), {
    get(target, key: keyof StudioEdits) {
      edited = true;
      return target[key];
    },
  });
  try {
    const show = quiet ? async () => {} : live.mutations.commands.showEdit;
    return await work({ ...live, edits, show, seen: new Map() });
  } catch (cause) {
    if (!edited) throw cause;
    const reason = cause instanceof Error ? cause.message : String(cause);
    const board = await live.mutations.undo(group).catch(() => null);
    const undone = !board?.events.some((event) => eventGroup(event.detail) === group);
    throw new Error(
      board !== null && undone
        ? `${reason}. The board is back as it was`
        : `${reason}. The user edited the board meanwhile, so what was done before this is still there`,
    );
  }
}

type View = { board: BoardRow; nodes: StudioNode[]; assets: AssetRow[] };

function findLayer(view: View, value: string): StudioNode {
  const ref = parseStudioRef(value);
  const id = ref === null ? value : ref.id;
  const node = view.nodes.find((item) => item.id === id);
  if (node === undefined)
    throw new Error(`No layer ${value} on this board. studio_look lists them.`);
  return node;
}

function findStrip(live: StudioLiveBoard, value: string | undefined): SceneCollection {
  const view = live.read();
  if (value === undefined) return selectionCollection(view.board, view.nodes, live.selection());
  const id = parseStudioRef(value)?.id ?? value;
  const strip = boardCollections(view.board).find((item) => item.id === id);
  if (strip === undefined)
    throw new Error(`No strip ${value} on this board. studio_look lists them.`);
  return strip;
}

function checkImage(view: View, id: string): string {
  if (view.assets.some((asset) => asset.id === id)) return id;
  throw new Error(`No image ${id} on this board. Bring it in with studio_add_image.`);
}

/** Refuses an edit planned on something that has changed since the agent saw it. */
function checkVersion(live: Board, id: string, now: string, args: Args, current: () => unknown) {
  const given = text(args, "version");
  if (given === now || live.seen.get(id) === now) return;
  const why =
    given === undefined
      ? "Pass the version you last saw, so an edit never overwrites the user's work"
      : "The user changed this after you read it, so nothing was done. Check that your edit still makes sense";
  throw new Error(`${why}. It is now ${JSON.stringify(current())}`);
}

function checkLayer(live: Board, node: StudioNode, args: Args): void {
  checkVersion(live, node.id, layerVersion(node), args, () => describeLayer(live, node));
}

function checkStrip(live: Board, strip: SceneCollection, args: Args): void {
  checkVersion(live, strip.id, stripVersion(strip), args, () => describeStrip(live, strip));
}

/** A layer this call made or changed, as saved. */
function changedLayer(live: Board, id: string) {
  const node = live.read().nodes.find((item) => item.id === id);
  if (node === undefined) throw new Error("The layer was deleted meanwhile");
  live.seen.set(id, layerVersion(node));
  return { layer: describeLayer(live, node) };
}

function changedStrip(live: Board, id: string) {
  const strip = findCollection(live.read().board, id);
  live.seen.set(id, stripVersion(strip));
  return { strip: describeStrip(live, strip) };
}

const SHARED = ["name", "x", "y", "rotation", "opacity", "locked", "hidden"];
const FIELDS: Record<StudioNode["type"], string[]> = {
  text: ["width", "height", "text", "fontSize", "fontWeight", "align", "color"],
  device: ["width", "height", "device", "color", "screenColor", "image"],
  shape: ["width", "height", "shape", "fill", "radius", "image"],
  line: ["stroke", "strokeWidth", "smooth", "points"],
};
const NOT_FIELDS = new Set(["projectId", "quiet", "ref", "version", "kind", "strip", "slice"]);

function deviceModelId(value: string): DeviceModelId {
  if ((DEVICE_MODEL_IDS as string[]).includes(value)) return value as DeviceModelId;
  throw new Error(`Unknown device ${value}. Choose one of ${DEVICE_MODEL_IDS.join(", ")}`);
}

/** Turns tool arguments into a patch, refusing settings this kind of layer does not have. */
export function layerPatch(type: StudioNode["type"], args: Args, view: View): Args {
  const patch: Args = {};
  for (const [key, value] of Object.entries(args)) {
    if (NOT_FIELDS.has(key)) continue;
    if (!SHARED.includes(key) && !FIELDS[type].includes(key)) {
      throw new Error(
        `A ${type} layer has no ${key}. It has ${[...SHARED, ...FIELDS[type]].join(", ")}`,
      );
    }
    if (key === "image") {
      patch[type === "device" ? "screenAssetId" : "imageId"] = checkImage(view, value as string);
    } else if (key === "device") {
      patch.model = deviceModelId(value as string);
    } else patch[key] = value;
  }
  if (type === "device" && patch.color !== undefined) {
    if (!["black", "white", "silver"].includes(patch.color as string)) {
      throw new Error("A device's color must be black, white or silver");
    }
  }
  if (type === "line" && Array.isArray(patch.points) && patch.points.length < 2) {
    throw new Error("A line needs at least two points");
  }
  return patch;
}

/** Applies a patch the way the inspector does: a device swaps frame and keeps its proportions. */
export function settlePatch(node: StudioNode, patch: Args): Args {
  if (node.type !== "device") return patch;
  const { model, width, height, ...rest } = patch as Args & {
    model?: DeviceModelId;
    width?: number;
    height?: number;
  };
  let device: DeviceNode = node;
  let sized: Partial<DeviceNode> = {};
  const add = (change: Partial<DeviceNode>) => {
    sized = { ...sized, ...change };
    device = { ...device, ...change };
  };
  if (model !== undefined) add(retargetDevice(device, model));
  if (width !== undefined) add(resizeDevice(device, "width", width));
  else if (height !== undefined) add(resizeDevice(device, "height", height));
  return { ...sized, ...rest };
}

function describeLayer(live: StudioLiveBoard, node: StudioNode) {
  const view = live.read();
  const strip = findCollection(view.board, node.collectionId);
  const slice = Math.floor((node.x + node.width / 2) / collectionFrame(strip).width) + 1;
  return {
    ref: studioRef(live.projectId, node.id, view.board, view.nodes),
    version: layerVersion(node),
    strip: strip.id,
    slice,
    // The collection adds bookkeeping fields such as $key to the rows it returns.
    ...Object.fromEntries(Object.entries(node).filter(([key]) => !key.startsWith("$"))),
  };
}

function describeStrip(live: StudioLiveBoard, strip: SceneCollection) {
  const { board, nodes } = live.read();
  const frame = collectionFrame(strip);
  const fill = collectionFill(strip);
  return {
    ref: studioRef(live.projectId, collectionSelectionId(strip.id), board, nodes),
    version: stripVersion(strip),
    id: strip.id,
    name: strip.name,
    store: strip.store,
    size: strip.presetId,
    slices: strip.sliceCount,
    minSlices: frame.min,
    maxSlices: frame.max,
    /** Why the store would turn the strip down, when it would. */
    problem: stripProblem(strip) ?? undefined,
    sliceWidth: frame.width,
    sliceHeight: frame.height,
    background: fill.color,
    backgroundImage: fill.imageId,
    sliceBackgrounds: fill.bands.map((band) => ({
      slice: band.start + 1,
      count: band.count,
      background: band.color,
      backgroundImage: band.imageId,
    })),
  };
}

/** A board to read from: the one on screen, or else the saved one. */
async function readBoard(projectId: string): Promise<StudioLiveBoard> {
  const shown = getLiveBoard();
  if (shown?.projectId === projectId) {
    await shown.mutations.flush();
    return shown;
  }
  const saved = await desktopStudioApi.document.loadStudio(projectId);
  // Its mutations are left out, so nothing may edit through it.
  return { projectId, read: () => saved, selection: () => null } as unknown as StudioLiveBoard;
}

async function look(args: Args) {
  const projectId = requestedProject(args);
  const live = await readBoard(projectId);
  const view = live.read();
  const wanted = text(args, "ref");
  if (wanted !== undefined) {
    const ref = parseStudioRef(wanted);
    if (ref?.kind === "strip") {
      const strip = findStrip(live, wanted);
      return {
        strip: describeStrip(live, strip),
        ...(ref.slices && { slice: ref.slices.start + 1, count: ref.slices.count }),
      };
    }
    return { layer: describeLayer(live, findLayer(view, wanted)) };
  }
  const selection = live.selection();
  return {
    projectId,
    name: view.board.name,
    onScreen: live === getLiveBoard(),
    selected: selection === null ? null : studioRef(projectId, selection, view.board, view.nodes),
    strips: boardCollections(view.board).map((strip) => describeStrip(live, strip)),
    orderVersion: orderVersion(layerOrder(view.nodes)),
    // Front first, as in the Layers panel.
    layers: stackNodes(view.nodes)
      .reverse()
      .map((node) => describeLayer(live, node)),
    images: view.assets.map(({ id, name }) => ({ id, name })),
  };
}

/** The layer the last add or copy made. */
function added(live: StudioLiveBoard, snapshot: StudioSnapshot | null): StudioNode {
  const id = snapshot?.events.at(-1)?.nodeId;
  const node = snapshot?.nodes.find((item) => item.id === id);
  if (node === undefined) throw new Error("The board closed before the layer was added");
  return live.read().nodes.find((item) => item.id === node.id) ?? node;
}

function motionOf(patch: Args): AgentEdit["to"] {
  const to: Record<string, unknown> = {};
  for (const key of ["x", "y", "rotation", "opacity"]) {
    if (patch[key] !== undefined) to[key] = patch[key];
  }
  return Object.keys(to).length === 0 ? undefined : to;
}

async function patchLayer(live: Board, node: StudioNode, patch: Args, label: string) {
  await live.show({ id: node.id, label, to: motionOf(patch) });
  const now = live.read().nodes.find((item) => item.id === node.id);
  try {
    if (now === undefined) throw new Error("The user deleted this layer meanwhile");
    if (layerVersion(now) !== layerVersion(node)) {
      throw new Error("The user changed this layer at the same moment, so their change was kept");
    }
    const next = { ...now, ...patch } as StudioNode;
    await live.edits.patchNode({ id: node.id, patch, label, kind: "edit" }, next);
  } catch (cause) {
    // The canvas already moved it; put it back where the saved board has it.
    const { x, y, rotation, opacity } = now ?? node;
    await live.show({ id: node.id, label, to: { x, y, rotation, opacity } });
    throw cause;
  }
}

function editLabel(patch: Args): string {
  if (patch.text !== undefined) return "Writing";
  if (patch.x !== undefined || patch.y !== undefined) return "Moving";
  if (patch.width !== undefined || patch.height !== undefined) return "Resizing";
  if (patch.screenAssetId !== undefined || patch.imageId !== undefined) return "Placing image";
  return "Styling";
}

const KIND_TYPE: Record<string, StudioNode["type"]> = {
  headline: "text",
  subtext: "text",
  device: "device",
  shape: "shape",
  image: "shape",
  line: "line",
};

async function addLayer(live: Board, args: Args) {
  const kind = text(args, "kind")!;
  const strip = findStrip(live, text(args, "strip"));
  const slice = (number(args, "slice") ?? 1) - 1;
  if (slice >= strip.sliceCount) {
    throw new Error(`${strip.name} has ${strip.sliceCount} slices`);
  }
  // Check everything before adding, so a mistake never leaves half a layer.
  const patch = layerPatch(KIND_TYPE[kind]!, args, live.read());
  const place = { slice, collectionId: strip.id };
  const { edits } = live;
  let snapshot: StudioSnapshot | null;
  if (kind === "device") {
    if (patch.model === undefined) throw new Error("device is required for a device layer");
    snapshot = await edits.addDevice({ ...place, model: patch.model as DeviceModelId });
    delete patch.model;
  } else if (kind === "line") {
    snapshot = await edits.addLine({ ...place, smooth: patch.smooth as boolean | undefined });
    delete patch.smooth;
  } else if (kind === "headline" || kind === "subtext") {
    snapshot = await edits.addText({ ...place, role: kind });
  } else {
    const imageId = patch.imageId as string | undefined;
    if (kind === "image" && imageId === undefined) {
      throw new Error("image is required for an image layer");
    }
    snapshot = await edits.addOverlay({
      ...place,
      kind: kind as "shape" | "image",
      shape: patch.shape as ShapeKind | undefined,
      imageId,
      assetName: live.read().assets.find((asset) => asset.id === imageId)?.name,
    });
    delete patch.imageId;
  }
  const node = added(live, snapshot);
  const styled = settlePatch(node, patch);
  if (Object.keys(styled).length > 0) await patchLayer(live, node, styled, "Adding");
  else await live.show({ id: node.id, label: "Adding" });
  return changedLayer(live, node.id);
}

async function editLayer(live: Board, args: Args) {
  const view = live.read();
  const node = findLayer(view, text(args, "ref")!);
  checkLayer(live, node, args);
  const patch = settlePatch(node, layerPatch(node.type, args, view));
  if (Object.keys(patch).length === 0) throw new Error("Nothing to change");
  await patchLayer(live, node, patch, editLabel(patch));
  return changedLayer(live, node.id);
}

async function orderLayers(live: Board, args: Args) {
  const view = live.read();
  const ids = (args.refs as string[]).map((ref) => findLayer(view, ref).id);
  const missing = layerOrder(view.nodes).filter((id) => !ids.includes(id));
  if (missing.length > 0 || new Set(ids).size !== ids.length) {
    throw new Error(`List every layer once. Missing: ${missing.join(", ") || "none"}`);
  }
  const order = layerOrder(view.nodes);
  checkVersion(live, "order", orderVersion(order), args, () => ({
    orderVersion: orderVersion(order),
    order,
  }));
  await live.edits.reorderStack({ ids });
  const version = orderVersion(layerOrder(live.read().nodes));
  live.seen.set("order", version);
  return { order: ids, orderVersion: version };
}

function stripBackground(view: View, strip: SceneCollection, args: Args): string | undefined {
  const color = text(args, "background");
  const image = text(args, "backgroundImage");
  if (color === undefined && image === undefined) return undefined;
  if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) {
    throw new Error("background must look like #1a2b3c");
  }
  const imageId = image === undefined ? undefined : checkImage(view, image);
  const fill = collectionFill(strip);
  const slice = number(args, "slice");
  if (slice === undefined) {
    return writeBoardFill({
      ...fill,
      color: color ?? fill.color,
      imageId: imageId ?? fill.imageId,
    });
  }
  const index = slice - 1;
  const covering = fill.bands.find(
    (band) => index >= band.start && index < band.start + band.count,
  );
  if (covering?.count === 1) {
    const change = { color: color ?? covering.color, imageId: imageId ?? covering.imageId };
    return writeBoardFill({ ...fill, bands: patchBand(fill.bands, covering.id, change) });
  }
  const band = createSliceBand(index, 1, color ?? covering?.color ?? fill.color, imageId);
  return writeBoardFill({
    ...fill,
    bands: setBandSpan(fill.bands, band, band.start, band.count, strip.sliceCount),
  });
}

function checkSize(store: StoreName, size: string): void {
  if (findPreset(store, size) !== undefined) return;
  const sizes = listPresets().filter((preset) => preset.store === store);
  const list = sizes.map((preset) => `${preset.id} (${sizeLabel(preset)})`).join(", ");
  throw new Error(`Pass a size for that store: ${list}`);
}

/** The sizes stores take, so an agent plans its artwork in the right pixels from the start. */
function listSizes() {
  return {
    sizes: listPresets().map((preset) => ({
      store: preset.store,
      size: preset.id,
      name: preset.label,
      width: preset.width,
      height: preset.height,
      minSlices: preset.min,
      maxSlices: preset.max,
      note: preset.hint,
    })),
  };
}

async function addStrip(live: Board, args: Args) {
  const store = text(args, "store") as StoreName;
  const presetId = text(args, "size")!;
  checkSize(store, presetId);
  const snapshot = await live.edits.addCollections({
    strips: [{ store, presetId, slices: number(args, "slices"), name: text(args, "name") }],
  });
  const strip = snapshot === null ? undefined : boardCollections(snapshot.board).at(-1);
  if (strip === undefined) throw new Error("The board closed before the strip was added");
  await live.show({ id: collectionSelectionId(strip.id), label: "New strip" });
  return changedStrip(live, strip.id);
}

async function editStrip(live: Board, args: Args) {
  const strip = findStrip(live, text(args, "strip"));
  checkStrip(live, strip, args);
  const store = text(args, "store") as StoreName | undefined;
  const presetId = text(args, "size");
  const slices = number(args, "slices");
  const slice = number(args, "slice");
  if (slice !== undefined && slice > (slices ?? strip.sliceCount)) {
    throw new Error(`${strip.name} has ${slices ?? strip.sliceCount} slices`);
  }
  if (store || presetId) checkSize(store ?? strip.store, presetId ?? strip.presetId);
  const change = {
    name: text(args, "name"),
    store,
    presetId,
    sliceCount: slices,
    x: number(args, "x"),
    y: number(args, "y"),
    background: stripBackground(
      live.read(),
      { ...strip, sliceCount: slices ?? strip.sliceCount },
      args,
    ),
  };
  const patch = Object.fromEntries(
    Object.entries(change).filter(([, value]) => value !== undefined),
  );
  if (Object.keys(patch).length === 0) throw new Error("Nothing to change");
  const id = collectionSelectionId(strip.id);
  await live.show({ id, label: "Editing strip" });
  await live.edits.patchBoard({ collectionId: strip.id, ...patch });
  return changedStrip(live, strip.id);
}

async function copyStrip(live: Board, args: Args) {
  const strip = findStrip(live, text(args, "strip"));
  const snapshot = await live.edits.cloneCollection({
    collectionId: strip.id,
    store: text(args, "store") as StoreName | undefined,
    format: text(args, "format") as "tablet" | "chromebook" | undefined,
  });
  const copy = snapshot === null ? undefined : boardCollections(snapshot.board).at(-1);
  if (copy === undefined) throw new Error("The board closed before the strip was copied");
  await live.show({
    id: collectionSelectionId(copy.id),
    label: "New strip",
  });
  return changedStrip(live, copy.id);
}

async function deleteStrip(live: Board, args: Args) {
  const strip = findStrip(live, text(args, "strip"));
  if (boardCollections(live.read().board).length <= 1) {
    throw new Error("The last strip cannot be deleted");
  }
  checkStrip(live, strip, args);
  const id = collectionSelectionId(strip.id);
  await live.show({ id, label: "Deleting strip" });
  await live.edits.removeCollection({ collectionId: strip.id });
  return { deleted: strip.id };
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const body = await response.text();
  if (!response.ok) {
    let message = body.trim();
    try {
      message = (JSON.parse(body) as { error?: string }).error ?? message;
    } catch {
      // Plain text already.
    }
    throw new Error(message || `Could not read the picture (${response.status})`);
  }
  return JSON.parse(body) as T;
}

async function readPicture(projectId: string, args: Args) {
  const assetId = text(args, "assetId");
  if (assetId !== undefined) {
    const base = `/api/projects/${projectId}/assets`;
    const { assets } = await getJson<{ assets: { id: string; name: string; mime: string }[] }>(
      base,
    );
    const asset = assets.find((item) => item.id === assetId);
    if (asset === undefined) throw new Error(`No asset ${assetId} in the project library`);
    const { base64 } = await getJson<{ base64: string }>(
      `${base}/${encodeURIComponent(assetId)}/blob`,
    );
    return { name: asset.name, mime: asset.mime, data: `data:${asset.mime};base64,${base64}` };
  }
  const path = text(args, "path");
  if (path === undefined) throw new Error("Pass assetId, or root and path");
  const query = new URLSearchParams({ root: text(args, "root") ?? "project", path });
  const file = await getJson<{ name: string; mime: string; dataURL: string }>(
    `/api/files/read?${query}`,
  );
  return { name: file.name, mime: file.mime, data: file.dataURL };
}

async function addImage(live: Board, args: Args) {
  const picture = await readPicture(live.projectId, args);
  if (!picture.mime.startsWith("image/")) throw new Error(`${picture.name} is not a picture`);
  const same = live.read().assets.find((asset) => asset.data === picture.data);
  if (same !== undefined) return { image: same.id, name: same.name };
  const result = await live.edits.addAsset(picture);
  if (result === null) throw new Error("The board closed before the picture was added");
  return { image: result.assetId, name: picture.name };
}

async function deleteLayer(live: Board, args: Args) {
  const node = findLayer(live.read(), text(args, "ref")!);
  checkLayer(live, node, args);
  await live.show({ id: node.id, label: "Deleting", to: { opacity: 0 } });
  await live.edits.removeNode({ id: node.id });
  return { deleted: node.id };
}

async function duplicateLayer(live: Board, args: Args) {
  const node = findLayer(live.read(), text(args, "ref")!);
  const snapshot = await live.edits.cloneSelectedNode({ id: node.id });
  const copy = snapshot?.nodes.find((item) => item.id === snapshot.nodeId);
  if (copy === undefined) throw new Error("The board closed before the layer was copied");
  await live.show({ id: copy.id, label: "Copying" });
  return changedLayer(live, copy.id);
}

const EDITS: Record<string, { step: string; run: (live: Board, args: Args) => Promise<unknown> }> =
  {
    studio_add_layer: { step: "Adding a layer", run: addLayer },
    studio_edit_layer: { step: "Editing a layer", run: editLayer },
    studio_delete_layer: { step: "Deleting a layer", run: deleteLayer },
    studio_duplicate_layer: { step: "Copying a layer", run: duplicateLayer },
    studio_order_layers: { step: "Restacking layers", run: orderLayers },
    studio_add_strip: { step: "Adding a strip", run: addStrip },
    studio_edit_strip: { step: "Editing a strip", run: editStrip },
    studio_copy_strip: { step: "Copying a strip", run: copyStrip },
    studio_delete_strip: { step: "Deleting a strip", run: deleteStrip },
    studio_add_image: { step: "Adding a picture", run: addImage },
  };

const PICTURE_SIDE = 1200;

interface Slices {
  strip: string;
  start: number;
  count: number;
}

async function draw(live: StudioLiveBoard, { strip: id, start, count }: Slices) {
  const view = live.read();
  const strip = findCollection(view.board, id);
  const picture = await pictureOfSlices(
    { ...view, events: [] },
    { collectionId: id, start, count, maxSide: PICTURE_SIDE },
  );
  const [head = "", data = ""] = picture.dataUrl.split(",");
  return {
    // The live server sends this on as an image instead of text.
    picture: { mime: head.slice("data:".length, head.indexOf(";")), data },
    strip: strip.id,
    slices: count === 1 ? `${start + 1}` : `${start + 1}-${start + count}`,
    /** Multiply a distance in the picture by this to get board pixels. */
    pixelsPerPicturePixel:
      Math.round(((collectionFrame(strip).width * count) / picture.width) * 100) / 100,
  };
}

/** The slices a layer reaches into. */
function slicesOf(view: View, node: StudioNode): Slices {
  const strip = findCollection(view.board, node.collectionId);
  const width = collectionFrame(strip).width;
  const inside = (slice: number) => Math.min(strip.sliceCount - 1, Math.max(0, slice));
  const start = inside(Math.floor(node.x / width));
  const end = inside(Math.ceil((node.x + node.width) / width) - 1);
  return { strip: strip.id, start, count: Math.max(1, end - start + 1) };
}

function requestedSlices(live: StudioLiveBoard, args: Args): Slices {
  const view = live.read();
  const wanted = text(args, "ref");
  const ref = wanted === undefined ? null : parseStudioRef(wanted);
  if (wanted !== undefined && ref?.kind !== "strip") return slicesOf(view, findLayer(view, wanted));
  const strip = findStrip(live, wanted ?? text(args, "strip"));
  const slice = number(args, "slice");
  if (slice !== undefined && slice > strip.sliceCount) {
    throw new Error(`${strip.name} has ${strip.sliceCount} slices`);
  }
  if (slice !== undefined) return { strip: strip.id, start: slice - 1, count: 1 };
  if (ref?.slices) return { strip: strip.id, ...ref.slices };
  return { strip: strip.id, start: 0, count: strip.sliceCount };
}

async function takePicture(args: Args) {
  const live = await readBoard(requestedProject(args));
  return draw(live, requestedSlices(live, args));
}

async function exportBoard(args: Args) {
  const projectId = requestedProject(args);
  const live = await readBoard(projectId);
  const wanted = text(args, "strip");
  const files = await exportSnapshotSlices(
    { ...live.read(), events: [] },
    wanted === undefined ? undefined : findStrip(live, wanted).id,
  );
  const folder = await saveProjectExports(projectId, "studio", files, "Screenshots saved");
  if (folder === null) throw new Error("The files can only be saved from the desktop app");
  const problems = boardCollections(live.read().board)
    .filter((strip) => wanted === undefined || strip.id === findStrip(live, wanted).id)
    .flatMap((strip) => stripProblem(strip) ?? []);
  return {
    folder,
    files: files.map((file) => file.name),
    ...(problems.length > 0 && { problems }),
  };
}

interface Step {
  tool: string;
  args?: Args;
}
type StepResult = {
  layer?: ReturnType<typeof describeLayer> & StudioNode;
  strip?: ReturnType<typeof describeStrip>;
  image?: string;
  deleted?: string;
};

const TARGETS = ["ref", "refs", "strip", "image", "backgroundImage"];

/** Lets a step name what an earlier one made: "$2" is the result of step 2. */
function fillTargets(args: Args, results: StepResult[]): Args {
  const targetOf = (made: StepResult | undefined, key: string): string | undefined => {
    if (key === "strip") return made?.strip?.ref ?? made?.layer?.strip;
    if (key === "image" || key === "backgroundImage") return made?.image;
    return made?.layer?.ref;
  };
  const fill = (value: unknown, key: string): unknown => {
    if (Array.isArray(value)) return value.map((item) => fill(item, key));
    if (typeof value !== "string") return value;
    const step = /^\$(\d+)$/.exec(value)?.[1];
    if (step === undefined) return value;
    const target = targetOf(results[Number(step) - 1], key);
    if (target === undefined) throw new Error(`${value} is not an earlier step with a ${key}`);
    return target;
  };
  return Object.fromEntries(
    Object.entries(args).map(([key, value]) => [
      key,
      TARGETS.includes(key) ? fill(value, key) : value,
    ]),
  );
}

/** Enough to go on working with, without repeating every setting just sent. */
function shortResult({ layer, strip, ...rest }: StepResult) {
  return {
    ...(layer && {
      layer: {
        ref: layer.ref,
        version: layer.version,
        slice: layer.slice,
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
      },
    }),
    ...(strip && { strip: { ref: strip.ref, version: strip.version, slices: strip.slices } }),
    ...rest,
  };
}

/** The slices to show after a group: where its layers are, or else the whole strip it changed. */
function touchedSlices(live: Board, results: StepResult[]): Slices {
  const view = live.read();
  const layers = results.flatMap(({ layer }) => {
    const node = view.nodes.find((item) => item.id === layer?.id);
    return node ? [slicesOf(view, node)] : [];
  });
  const strips = results.flatMap(({ strip }): Slices[] => {
    const current = boardCollections(view.board).find((item) => item.id === strip?.id);
    return current ? [{ strip: current.id, start: 0, count: current.sliceCount }] : [];
  });
  const touched = layers.length > 0 ? layers : strips;
  const last = touched.at(-1);
  if (last === undefined) return requestedSlices(live, {});
  const same = touched.filter((item) => item.strip === last.strip);
  const start = Math.min(...same.map((item) => item.start));
  const end = Math.max(...same.map((item) => item.start + item.count));
  return { strip: last.strip, start, count: end - start };
}

async function runGroup(live: Board, args: Args) {
  const steps = args.steps as Step[];
  const results: StepResult[] = [];
  for (const [index, step] of steps.entries()) {
    const at = `Step ${index + 1} of ${steps.length}`;
    const edit = EDITS[step.tool];
    try {
      if (edit === undefined) throw new Error(`${step.tool} cannot be a step`);
      noteAgentStep(`${text(args, "label") ?? edit.step} (${index + 1}/${steps.length})`, false);
      results.push((await edit.run(live, fillTargets(step.args ?? {}, results))) as StepResult);
      noteAgentStep(edit.step, true);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`${at} (${step.tool}) failed: ${reason}`);
    }
  }
  const done = { steps: results.map(shortResult) };
  if (args.picture !== true) return done;
  try {
    return { ...done, ...(await draw(live, touchedSlices(live, results))) };
  } catch (cause) {
    // The edits are saved; only the picture is missing.
    return { ...done, pictureError: cause instanceof Error ? cause.message : String(cause) };
  }
}

async function run(tool: string, args: Args): Promise<unknown> {
  if (tool === "studio_look") {
    noteAgentStep("Looking at the board", false);
    return look(args);
  }
  if (tool === "studio_sizes") return listSizes();
  if (tool === "studio_picture") {
    noteAgentStep("Checking how it looks", false);
    return takePicture(args);
  }
  if (tool === "studio_export") {
    noteAgentStep("Exporting", false);
    return exportBoard(args);
  }
  if (tool === "studio_finish") {
    const summary = text(args, "summary")!;
    noteAgentDone(summary);
    notify({ title: "Agent finished", detail: summary });
    return { ok: true };
  }
  if (tool === "studio_group") {
    noteAgentStep(text(args, "label") ?? "Making several changes", false);
    const targets = (args.steps as Step[]).map((step) => step.args ?? {});
    const projects = new Set([args, ...targets].map((item) => projectOf(item)).filter(Boolean));
    if (projects.size > 1) throw new Error("All steps of a group must be on one board");
    const projectId = [...projects][0] ?? requestedProject(args);
    return onBoard(requestedProject({ projectId }), args.quiet === true, (live) =>
      runGroup(live, args),
    );
  }
  const edit = EDITS[tool];
  if (edit === undefined) throw new Error(`Unknown tool ${tool}`);
  noteAgentStep(edit.step, false);
  const result = await onBoard(requestedProject(args), args.quiet === true, (live) =>
    edit.run(live, args),
  );
  noteAgentStep(edit.step, true);
  return result;
}

let queue: Promise<unknown> = Promise.resolve();

/** One call at a time, so parallel calls play out one after another on the canvas. */
export function runLiveStudioTool(tool: string, args: Args): Promise<unknown> {
  const turn = queue.then(() => run(tool, args));
  queue = turn.catch(() => undefined);
  return turn;
}
