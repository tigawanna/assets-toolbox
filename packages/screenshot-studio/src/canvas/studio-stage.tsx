import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Konva from "konva";
import { LocateFixed } from "lucide-react";
import { Group, Layer, Line, Rect, Stage, Text, Transformer } from "react-konva";

import { animate } from "@/canvas/animate";
import { BoardContent } from "@/canvas/board-content";
import { Button } from "@/components/ui/button";
import { StudioContextMenuContent, type StudioMenuActions } from "@/components/studio-context-menu";
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";
import { parseBandSelection, parseSliceSelection } from "@/lib/bands";
import { sizeLabel } from "@/lib/presets";
import { storeLabel } from "@/lib/store-rules";
import {
  boardBounds,
  applyCollectionHandleDrag,
  boardCollections,
  COLLECTION_HANDLE,
  fitCamera,
  collectionAsBoard,
  collectionFill,
  collectionFrame,
  collectionOrigin,
  collectionSelectionId,
  findCollectionForBand,
  nodesInCollection,
  parseCollectionSelection,
  panCamera,
  revealCamera,
  zoomCamera,
  type Camera,
} from "@/lib/scenes";
import {
  DEFAULT_BOARD_ID,
  deviceAspectLocked,
  deviceFrameRatio,
  type AssetRow,
  type BoardRow,
  type LineLink,
  type LinePoint,
  type LinePointEdit,
  type StudioNode,
} from "@/lib/studio";
import type { AgentEdit } from "@/ui/mutations";

/** Panning or zooming yourself stops the camera from following an agent this long. */
const OWN_CAMERA_MS = 6000;
const AGENT_MARK_MS = 1800;
const AGENT_COLOR = "#ffb86b";

interface StudioStageProps extends StudioMenuActions {
  board: BoardRow;
  nodes: StudioNode[];
  assets: AssetRow[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
  onMoveCollection: (id: string, x: number, y: number) => void;
  onTransform: (
    id: string,
    next: { x: number; y: number; width: number; height: number; rotation: number },
  ) => void;
  subscribeFitCamera: (callback: () => void) => () => void;
  subscribeShowEdit: (callback: (edit: AgentEdit) => Promise<void>) => () => void;
}

function konvaSelectionId(target: Konva.Node): string | null {
  let current: Konva.Node | null = target;
  while (current !== null) {
    const kind = current.getClassName();
    if (kind === "Stage") return null;
    if (kind === "Transformer") return null;
    const id = current.id();
    if (id !== "") return id;
    current = current.getParent();
  }
  return null;
}

export function StudioStage({
  board,
  nodes,
  assets,
  selectedId,
  onSelect,
  onMove,
  onMoveCollection,
  onTransform,
  duplicateHint,
  onDuplicateNode,
  onRemoveNode,
  onDuplicateSlice,
  onDeleteSlice,
  onDuplicateCollection,
  onRemoveCollection,
  onPatchNode,
  onBringToFront,
  onSendToBack,
  onCopyRef,
  subscribeFitCamera,
  subscribeShowEdit,
}: StudioStageProps) {
  const wrapper = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const menuTriggerRef = useRef<HTMLSpanElement>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const [size, setSize] = useState({ width: 900, height: 600 });
  const [measured, setMeasured] = useState(false);
  const [camera, setCamera] = useState<Camera>({ zoom: 0.28, pan: { x: 40, y: 40 } });
  const { zoom, pan } = camera;
  const [fitted, setFitted] = useState(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string | null } | null>(null);
  const collections = boardCollections(board);
  const fallbackId = collections[0]?.id ?? "col-main";
  const bounds = boardBounds(board);
  const viewRef = useRef({ bounds, size, camera });
  viewRef.current = { bounds, size, camera };
  const movedCameraAt = useRef(-OWN_CAMERA_MS);
  const agentMarkRef = useRef<Konva.Group>(null);
  const panning = spaceDown;
  const selectedBandId = parseBandSelection(selectedId);
  const selectedSlice = parseSliceSelection(selectedId);
  const selectedNode =
    selectedId === null ? undefined : nodes.find((node) => node.id === selectedId);
  const selectedCollectionId = (() => {
    const fromCollection = parseCollectionSelection(selectedId);
    if (fromCollection !== null) return fromCollection;
    if (selectedSlice !== null) {
      return selectedSlice.collectionId === "" ? fallbackId : selectedSlice.collectionId;
    }
    if (selectedBandId !== null) {
      const match = findCollectionForBand(board, selectedBandId);
      if (match !== undefined) return match.id;
    }
    return selectedNode?.collectionId ?? null;
  })();
  const boardSelected = selectedId === board.id || selectedId === DEFAULT_BOARD_ID;
  const keepDeviceRatio = selectedNode?.type === "device" && deviceAspectLocked(selectedNode);

  useEffect(() => {
    const element = wrapper.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
    });
    observer.observe(element);
    setSize({ width: element.clientWidth, height: element.clientHeight });
    setMeasured(true);
    return () => observer.disconnect();
  }, []);

  function applyFit(): void {
    const view = viewRef.current;
    if (view.size.width < 80 || view.size.height < 80) return;
    setCamera(fitCamera(view.bounds, view.size));
  }

  useEffect(() => {
    if (fitted || !measured || size.height < 80) return;
    applyFit();
    setFitted(true);
  }, [fitted, measured, size.height, size.width]);

  useEffect(() => subscribeFitCamera(() => applyFit()), [subscribeFitCamera]);

  // Watching an agent: bring its target into view, mark it, and glide it to its
  // new place. The edit is saved with the same values afterwards, so nothing jumps.
  useEffect(() => {
    let turn = 0;
    let closed = false;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;

    async function findTarget(id: string): Promise<Konva.Node | undefined> {
      // A layer added a moment ago may still be on its way to the canvas.
      for (let attempt = 0; attempt < 10 && !closed; attempt += 1) {
        const found = stageRef.current?.findOne((node: Konva.Node) => node.id() === id);
        if (found !== undefined) return found;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      return undefined;
    }

    function boxOf(target: Konva.Node) {
      const layer = target.getLayer();
      return target.getClientRect({ relativeTo: layer ?? undefined, skipShadow: true });
    }

    function mark(target: Konva.Node, label: string): void {
      const group = agentMarkRef.current;
      if (group === null) return;
      const scale = 1 / viewRef.current.camera.zoom;
      const box = boxOf(target);
      const pad = 6 * scale;
      group.visible(true);
      group.position({ x: box.x - pad, y: box.y - pad });
      group
        .findOne<Konva.Rect>(".agent-outline")
        ?.size({ width: box.width + pad * 2, height: box.height + pad * 2 });
      const text = group.findOne<Konva.Text>(".agent-text");
      text?.text(`Agent · ${label}`);
      const tag = group.findOne<Konva.Group>(".agent-tag");
      tag?.scale({ x: scale, y: scale });
      tag?.y(-24 * scale);
      group.findOne<Konva.Rect>(".agent-tag-back")?.width((text?.width() ?? 0) + 12);
      group.moveToTop();
      group.getLayer()?.batchDraw();
    }

    const unsubscribe = subscribeShowEdit(async (edit) => {
      turn += 1;
      const mine = turn;
      clearTimeout(hideTimer);
      const target = await findTarget(edit.id);
      if (closed || target === undefined) return;

      const from = viewRef.current.camera;
      const current = boxOf(target);
      // Include the place it is going, so the camera does not chase it.
      const dx = edit.to?.x === undefined ? 0 : edit.to.x - target.x();
      const dy = edit.to?.y === undefined ? 0 : edit.to.y - target.y();
      const path = {
        x: Math.min(current.x, current.x + dx),
        y: Math.min(current.y, current.y + dy),
        width: current.width + Math.abs(dx),
        height: current.height + Math.abs(dy),
      };
      const to = revealCamera(from, path, viewRef.current.size);
      const ownCamera = performance.now() - movedCameraAt.current < OWN_CAMERA_MS;
      if (to !== from && !ownCamera) {
        const started = performance.now();
        await animate(320, (t) => {
          if (closed || movedCameraAt.current > started) return;
          setCamera({
            zoom: from.zoom + (to.zoom - from.zoom) * t,
            pan: {
              x: from.pan.x + (to.pan.x - from.pan.x) * t,
              y: from.pan.y + (to.pan.y - from.pan.y) * t,
            },
          });
        });
      }
      if (closed) return;

      mark(target, edit.label);
      if (edit.to !== undefined && !target.isDragging()) {
        const start = {
          x: target.x(),
          y: target.y(),
          rotation: target.rotation(),
          opacity: target.opacity(),
        };
        const end = { ...start, ...edit.to };
        await animate(360, (t) => {
          if (closed || target.isDragging()) return;
          target.setAttrs({
            x: start.x + (end.x - start.x) * t,
            y: start.y + (end.y - start.y) * t,
            rotation: start.rotation + (end.rotation - start.rotation) * t,
            opacity: start.opacity + (end.opacity - start.opacity) * t,
          });
          mark(target, edit.label);
        });
      }
      if (mine !== turn) return;
      hideTimer = setTimeout(() => {
        agentMarkRef.current?.visible(false);
        agentMarkRef.current?.getLayer()?.batchDraw();
      }, AGENT_MARK_MS);
    });
    return () => {
      closed = true;
      clearTimeout(hideTimer);
      unsubscribe();
    };
  }, [subscribeShowEdit]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (event.key === "0" && !event.altKey) {
        event.preventDefault();
        applyFit();
        return;
      }
      if (event.code !== "Space") return;
      event.preventDefault();
      setSpaceDown(true);
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpaceDown(false);
    };
    const clear = () => {
      setSpaceDown(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, []);

  useEffect(() => {
    const transformer = transformerRef.current;
    const stage = stageRef.current;
    if (transformer === null || stage === null) return;
    if (
      selectedId === null ||
      boardSelected ||
      selectedNode?.type === "line" ||
      parseBandSelection(selectedId) !== null ||
      parseSliceSelection(selectedId) !== null ||
      parseCollectionSelection(selectedId) !== null
    ) {
      transformer.nodes([]);
      transformer.getLayer()?.batchDraw();
      return;
    }
    const node = stage.findOne(`#${selectedId}`);
    transformer.nodes(node === undefined ? [] : [node]);
    transformer.getLayer()?.batchDraw();
  }, [boardSelected, selectedId, nodes]);

  function onWheel(event: Konva.KonvaEventObject<WheelEvent>): void {
    event.evt.preventDefault();
    movedCameraAt.current = performance.now();
    const native = event.evt;
    if (native.ctrlKey || native.metaKey) {
      const stage = stageRef.current;
      if (stage === null) return;
      const pointer = stage.getPointerPosition();
      if (pointer === null) return;
      // Several events can arrive before the next render, so build on the latest camera.
      setCamera((current) => zoomCamera(current, pointer, native.deltaY));
      return;
    }
    setCamera((current) => panCamera(current, native));
  }

  function onContextMenu(event: Konva.KonvaEventObject<PointerEvent>) {
    event.evt.preventDefault();
    const hit = konvaSelectionId(event.target) ?? selectedId;
    onSelect(hit);
    const native = event.evt;
    const stage = event.target.getStage();
    const pointer = stage?.getPointerPosition();
    const rect = stage?.container().getBoundingClientRect();
    const fromPointer =
      pointer === undefined || pointer === null || rect === undefined
        ? { x: native.clientX, y: native.clientY }
        : { x: rect.left + pointer.x, y: rect.top + pointer.y };
    setMenu({
      x: native.clientX > 0 ? native.clientX : fromPointer.x,
      y: native.clientY > 0 ? native.clientY : fromPointer.y,
      id: hit,
    });
  }

  useLayoutEffect(() => {
    if (menu === null) return;
    menuTriggerRef.current?.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: menu.x,
        clientY: menu.y,
      }),
    );
  }, [menu]);

  function handleLineEdit(id: string, edit: LinePointEdit): void {
    const node = nodes.find((candidate) => candidate.id === id);
    if (node === undefined || node.type !== "line") return;
    const points = [...node.points];
    let index = edit.index;
    if (edit.type === "insert") {
      points.splice(edit.index + 1, 0, edit.point);
      index = edit.index + 1;
    } else if (edit.type === "remove") {
      if (points.length <= 2) return;
      points.splice(edit.index, 1);
      index = Math.min(edit.index, points.length - 1);
    } else {
      points[edit.index] = edit.point;
    }

    let snapped = points[index] ?? { x: 0, y: 0 };
    let link: LineLink | undefined;
    if (edit.type !== "remove") {
      const here = { x: node.x + snapped.x, y: node.y + snapped.y };
      let closest = 18;
      for (const other of nodes) {
        if (other.id === id || other.type !== "line") continue;
        for (let pointIndex = 0; pointIndex < other.points.length; pointIndex += 1) {
          const point = other.points[pointIndex]!;
          const distance = Math.hypot(other.x + point.x - here.x, other.y + point.y - here.y);
          if (distance < closest) {
            closest = distance;
            snapped = {
              x: Math.round(other.x + point.x - node.x),
              y: Math.round(other.y + point.y - node.y),
            };
            link = { point: index, nodeId: other.id, nodePoint: pointIndex };
          }
        }
      }
      points[index] = snapped;
    }

    const links = (node.links ?? []).filter((candidate) => candidate.point !== index);
    if (link !== undefined) links.push(link);
    onPatchNode(id, { points, links }, "Edit line");

    if (edit.type === "remove") return;
    const absolute = { x: node.x + snapped.x, y: node.y + snapped.y };
    const updates = new Map<string, LinePoint[]>();
    const queue = (targetId: string, pointIndex: number, point: LinePoint) => {
      const target = nodes.find((candidate) => candidate.id === targetId);
      if (target === undefined || target.type !== "line" || pointIndex >= target.points.length)
        return;
      const next = updates.get(targetId) ?? [...target.points];
      next[pointIndex] = { x: Math.round(point.x - target.x), y: Math.round(point.y - target.y) };
      updates.set(targetId, next);
    };
    for (const candidate of links) {
      if (candidate.point === index) queue(candidate.nodeId, candidate.nodePoint, absolute);
    }
    for (const other of nodes) {
      if (other.type !== "line" || other.links === undefined) continue;
      for (const candidate of other.links) {
        if (candidate.nodeId === id && candidate.nodePoint === index) {
          queue(other.id, candidate.point, absolute);
        }
      }
    }
    for (const [targetId, nextPoints] of updates) {
      onPatchNode(targetId, { points: nextPoints }, "Edit linked line");
    }
  }

  const menuActions = {
    duplicateHint,
    onDuplicateNode,
    onRemoveNode,
    onDuplicateSlice,
    onDeleteSlice,
    onDuplicateCollection,
    onRemoveCollection,
    onPatchNode,
    onBringToFront,
    onSendToBack,
    onCopyRef,
  };

  return (
    <div
      ref={wrapper}
      className="relative h-full min-h-0 w-full overflow-hidden"
      data-testid="canvas"
      onContextMenu={(event) => event.preventDefault()}
    >
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        scaleX={zoom}
        scaleY={zoom}
        x={pan.x}
        y={pan.y}
        draggable={panning}
        onWheel={onWheel}
        onContextMenu={onContextMenu}
        onDragEnd={(event) => {
          if (event.target === stageRef.current) {
            const dropped = { x: event.target.x(), y: event.target.y() };
            movedCameraAt.current = performance.now();
            setCamera((current) => ({ ...current, pan: dropped }));
            return;
          }
          const id = event.target.id();
          if (
            id === "" ||
            id === board.id ||
            id.startsWith("collection:") ||
            id.startsWith("slice:")
          )
            return;
          onMove(id, event.target.x(), event.target.y());
        }}
        onMouseDown={(event) => {
          if (event.target === event.target.getStage()) onSelect(null);
        }}
      >
        <Layer>
          {collections.map((collection) => {
            const origin = collectionOrigin(board, collection.id);
            const size = collectionFrame(collection);
            const width = size.width * collection.sliceCount;
            const height = size.height;
            const fill = collectionFill(collection);
            const collectionSelected =
              selectedCollectionId === collection.id ||
              selectedId === collectionSelectionId(collection.id);
            const sliceHit =
              selectedSlice !== null &&
              (selectedSlice.collectionId === collection.id ||
                (selectedSlice.collectionId === "" && collection.id === fallbackId))
                ? selectedSlice.index
                : null;
            const selectedBand =
              selectedBandId === null
                ? undefined
                : fill.bands.find((band) => band.id === selectedBandId);
            let selectedSpan: { start: number; count: number } | null = null;
            if (selectedBand !== undefined) {
              selectedSpan = { start: selectedBand.start, count: selectedBand.count };
            } else if (sliceHit !== null) {
              selectedSpan = { start: sliceHit, count: 1 };
            }
            const handleWidth = Math.min(width, 2800);
            return (
              <Group key={collection.id} x={origin.x} y={origin.y}>
                <Rect
                  id={collectionSelectionId(collection.id)}
                  name="collection-handle"
                  x={0}
                  y={-COLLECTION_HANDLE}
                  width={handleWidth}
                  height={COLLECTION_HANDLE - 16}
                  fill={collectionSelected ? "#1c271d" : "#141a16"}
                  stroke={collectionSelected ? "#8bd450" : "#3d4a40"}
                  strokeWidth={2}
                  strokeScaleEnabled={false}
                  cornerRadius={18}
                  draggable={!panning}
                  dragDistance={4}
                  onMouseDown={(event) => {
                    event.cancelBubble = true;
                    onSelect(collectionSelectionId(collection.id));
                  }}
                  onMouseEnter={(event) => {
                    const stage = event.target.getStage();
                    if (stage !== null && !panning) stage.container().style.cursor = "grab";
                  }}
                  onMouseLeave={(event) => {
                    const stage = event.target.getStage();
                    if (stage !== null)
                      stage.container().style.cursor = panning ? "grab" : "default";
                  }}
                  onDragStart={(event) => {
                    event.cancelBubble = true;
                    const stage = event.target.getStage();
                    if (stage !== null) stage.container().style.cursor = "grabbing";
                  }}
                  onDragMove={(event) => {
                    event.cancelBubble = true;
                    const handle = event.target;
                    const group = handle.getParent();
                    if (group === null) return;
                    const next = applyCollectionHandleDrag(
                      { x: group.x(), y: group.y() },
                      { x: handle.x(), y: handle.y() },
                    );
                    group.position(next.group);
                    handle.position(next.handle);
                  }}
                  onDragEnd={(event) => {
                    event.cancelBubble = true;
                    const handle = event.target;
                    const group = handle.getParent();
                    if (group === null) return;
                    const next = applyCollectionHandleDrag(
                      { x: group.x(), y: group.y() },
                      { x: handle.x(), y: handle.y() },
                    );
                    group.position(next.group);
                    handle.position(next.handle);
                    onMoveCollection(collection.id, next.group.x, next.group.y);
                    const stage = handle.getStage();
                    if (stage !== null) stage.container().style.cursor = "grab";
                  }}
                />
                {Array.from({ length: 3 }, (_, index) => (
                  <Rect
                    key={`grip-${index}`}
                    x={36 + index * 18}
                    y={-COLLECTION_HANDLE + 42}
                    width={8}
                    height={28}
                    fill="#8bd450"
                    opacity={0.55}
                    cornerRadius={4}
                    listening={false}
                  />
                ))}
                <Text
                  x={100}
                  y={-COLLECTION_HANDLE + 28}
                  width={Math.max(0, handleWidth - 120)}
                  wrap="none"
                  ellipsis
                  text={`${collection.name} · ${storeLabel(collection.store)} · ${sizeLabel(size)}`}
                  fontSize={48}
                  fontStyle="bold"
                  fill="#d6ead0"
                  listening={false}
                />
                <BoardContent
                  board={collectionAsBoard(board, collection)}
                  nodes={nodesInCollection(nodes, collection.id, fallbackId)}
                  assets={assets}
                  panning={panning}
                  collectionId={collection.id}
                  onSelect={onSelect}
                  selectedId={selectedId}
                  onLineEdit={handleLineEdit}
                />
                <Rect
                  x={0}
                  y={0}
                  width={width}
                  height={height}
                  stroke={collectionSelected || boardSelected ? "#8bd450" : "#4a5a4c"}
                  strokeWidth={collectionSelected || boardSelected ? 4 : 2}
                  strokeScaleEnabled={false}
                  listening={false}
                />
                {selectedSpan === null ? null : (
                  <Rect
                    x={selectedSpan.start * size.width}
                    y={0}
                    width={selectedSpan.count * size.width}
                    height={height}
                    stroke="#8bd450"
                    strokeWidth={4}
                    strokeScaleEnabled={false}
                    listening={false}
                  />
                )}
                {Array.from({ length: collection.sliceCount + 1 }, (_, index) => (
                  <Group key={index} listening={false}>
                    <Line
                      points={[index * size.width, 0, index * size.width, height]}
                      stroke="#ffb86b"
                      strokeWidth={1.5}
                      strokeScaleEnabled={false}
                      dash={[8, 6]}
                      opacity={index === 0 || index === collection.sliceCount ? 0.4 : 1}
                    />
                    {index < collection.sliceCount ? (
                      <Text
                        x={index * size.width + 28}
                        y={28}
                        text={`${index + 1}`}
                        fontSize={72}
                        fontStyle="bold"
                        fill="#ffb86b"
                        opacity={
                          selectedSpan !== null &&
                          index >= selectedSpan.start &&
                          index < selectedSpan.start + selectedSpan.count
                            ? 1
                            : 0.55
                        }
                      />
                    ) : null}
                  </Group>
                ))}
              </Group>
            );
          })}
          <Group ref={agentMarkRef} visible={false} listening={false}>
            <Rect
              name="agent-outline"
              stroke={AGENT_COLOR}
              strokeWidth={2.5}
              strokeScaleEnabled={false}
              cornerRadius={6}
            />
            <Group name="agent-tag">
              <Rect name="agent-tag-back" height={20} fill={AGENT_COLOR} cornerRadius={4} />
              <Text
                name="agent-text"
                x={6}
                y={4}
                fontSize={12}
                fontStyle="bold"
                fontFamily="Inter, ui-sans-serif, system-ui, sans-serif"
                fill="#1b140c"
              />
            </Group>
          </Group>
          <Transformer
            ref={transformerRef}
            rotateEnabled
            keepRatio={keepDeviceRatio}
            enabledAnchors={
              keepDeviceRatio
                ? ["top-left", "top-right", "bottom-left", "bottom-right"]
                : [
                    "top-left",
                    "top-center",
                    "top-right",
                    "middle-right",
                    "bottom-right",
                    "bottom-center",
                    "bottom-left",
                    "middle-left",
                  ]
            }
            boundBoxFunc={(oldBox, newBox) =>
              newBox.width < 24 || newBox.height < 24 ? oldBox : newBox
            }
            onTransformEnd={() => {
              const stage = stageRef.current;
              if (stage === null || selectedId === null || boardSelected) return;
              const target = stage.findOne(`#${selectedId}`);
              if (target === undefined) return;
              const scaleX = target.scaleX();
              const scaleY = target.scaleY();
              target.scale({ x: 1, y: 1 });
              let width = Math.max(24, target.width() * scaleX);
              let height = Math.max(24, target.height() * scaleY);
              if (keepDeviceRatio && selectedNode?.type === "device") {
                const ratio = deviceFrameRatio(selectedNode.model);
                height = Math.max(24, height);
                width = Math.max(24, Math.round(height * ratio));
              }
              onTransform(selectedId, {
                x: target.x(),
                y: target.y(),
                width,
                height,
                rotation: target.rotation(),
              });
            }}
          />
        </Layer>
      </Stage>
      <ContextMenu
        modal={false}
        onOpenChange={(open) => {
          if (!open) setMenu(null);
        }}
      >
        <ContextMenuTrigger asChild>
          <span
            ref={menuTriggerRef}
            aria-hidden
            className="fixed size-px"
            style={{ left: menu?.x ?? -1000, top: menu?.y ?? -1000 }}
          />
        </ContextMenuTrigger>
        <StudioContextMenuContent
          targetId={menu?.id ?? null}
          board={board}
          nodes={nodes}
          {...menuActions}
        />
      </ContextMenu>
      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="secondary"
          size="xs"
          data-testid="recenter-canvas"
          className="pointer-events-auto bg-background/70 text-foreground hover:bg-background/85"
          title="Fit every scene strip in the view (0)"
          onClick={() => applyFit()}
        >
          <LocateFixed />
          Recenter
        </Button>
        <p className="rounded-md bg-background/50 px-2 py-1 text-xs text-foreground">
          {collections.length} collection{collections.length === 1 ? "" : "s"} ·{" "}
          {Math.round(zoom * 100)}% · Drag the strip title · 0 recenters
        </p>
      </div>
    </div>
  );
}
