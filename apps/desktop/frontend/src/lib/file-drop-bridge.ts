/**
 * Native file drops → HTML drop events.
 *
 * With `EnableFileDrop`, Wails' GTK layer consumes OS file drops (which also
 * stops WebKit navigating to the dropped file) and reports them as paths. The
 * Go host reads the image files and emits `files:dropped`; this bridge turns
 * that payload back into a bubbling `drop` event on the element under the
 * cursor, so every existing `onDrop` handler keeps working unchanged.
 */
import { Events } from "@wailsio/runtime";

import { type PickedFile, toFiles } from "./project-files";
import { wailsBridgeReady } from "./v3-bridge";

export const FILES_DROPPED_EVENT = "files:dropped";

/** Shape of the Go `files:dropped` payload (readDroppedFiles in files.go). */
export type DropPayload = { x: number; y: number; files: PickedFile[]; skipped: string[] };

/** Unwrap a Wails event's data into a drop payload and decoded files. */
export function readDropEvent(data: unknown): (DropPayload & { decoded: File[] }) | null {
  const payload = (Array.isArray(data) ? data[0] : data) as DropPayload | undefined;
  if (!payload || !Array.isArray(payload.files)) return null;
  return { ...payload, skipped: payload.skipped ?? [], decoded: toFiles(payload.files) };
}

function makeTransfer(files: File[]): DataTransfer {
  try {
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    if (transfer.files.length === files.length) return transfer;
  } catch {
    // Older WebKit builds lack a constructible DataTransfer.
  }
  return {
    dropEffect: "copy",
    effectAllowed: "all",
    files: files as unknown as FileList,
    items: [] as unknown as DataTransferItemList,
    types: ["Files"],
    getData: () => "",
    setData: () => undefined,
    clearData: () => undefined,
    setDragImage: () => undefined,
  } as DataTransfer;
}

/** Re-dispatch dropped files as a DOM drop event at (x, y). Exported for tests. */
export function dispatchDroppedFiles(files: File[], x: number, y: number): void {
  const target = document.elementFromPoint(x, y) ?? document.body;
  // A plain Event, not a DragEvent: WebKit does not let scripts attach a
  // dataTransfer to a constructed DragEvent. React reads nativeEvent.dataTransfer.
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    dataTransfer: { value: makeTransfer(files) },
    clientX: { value: x },
    clientY: { value: y },
  });
  target.dispatchEvent(event);
}

/**
 * On Windows, WebView2 delivers the real DOM drop to the page and the runtime
 * forwards paths separately, so replaying would import every file twice.
 * Only GTK (Linux) and WKWebView (macOS) swallow the DOM event.
 */
function domReceivesNativeDrops(): boolean {
  const chrome = (window as Window & { chrome?: { webview?: Record<string, unknown> } }).chrome;
  return typeof chrome?.webview?.postMessageWithAdditionalObjects === "function";
}

export function installFileDropBridge() {
  // Wails only reports drops that land inside a [data-file-drop-target];
  // marking <body> makes the whole window eligible.
  document.body.setAttribute("data-file-drop-target", "");
  void wailsBridgeReady.then((isDesktop) => {
    if (!isDesktop || domReceivesNativeDrops()) return;
    Events.On(FILES_DROPPED_EVENT, (event) => {
      const drop = readDropEvent(event.data);
      if (!drop) return;
      if (drop.decoded.length) dispatchDroppedFiles(drop.decoded, drop.x, drop.y);
      if (drop.skipped.length) {
        console.warn("Skipped dropped files (only images up to 10 MB, 20 per drop):", drop.skipped);
      }
    });
  });
}
