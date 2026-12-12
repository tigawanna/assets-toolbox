/**
 * Edit menu commands (Undo, Cut, Copy, Paste, Select all).
 *
 * Opening a menu moves focus into it, so the element the user was working in
 * is remembered and focused again before the command runs. Each command is
 * first offered to that element as its usual keyboard shortcut, so editors with
 * their own history or clipboard (Icon Compose, Screenshot Studio, the OG
 * editor) handle it themselves. If nothing claims the shortcut, the native
 * editing command runs instead, which covers ordinary text fields.
 */

export type EditCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll";

const SHORTCUTS: Record<EditCommand, { key: string; code: string; shift?: boolean }> = {
  undo: { key: "z", code: "KeyZ" },
  redo: { key: "Z", code: "KeyZ", shift: true },
  cut: { key: "x", code: "KeyX" },
  copy: { key: "c", code: "KeyC" },
  paste: { key: "v", code: "KeyV" },
  selectAll: { key: "a", code: "KeyA" },
};

let lastFocused: Element | null = null;

/** Remembers focus outside the app menus. Call once at startup. */
export function trackEditFocus(ignoreSelector: string): () => void {
  const onFocus = (event: FocusEvent) => {
    const target = event.target;
    if (target instanceof Element && !target.closest(ignoreSelector)) lastFocused = target;
  };
  document.addEventListener("focusin", onFocus, true);
  return () => document.removeEventListener("focusin", onFocus, true);
}

function restoreFocus(): Element {
  const target =
    lastFocused && lastFocused.isConnected
      ? lastFocused
      : (document.activeElement ?? document.body);
  if (target instanceof HTMLElement && document.activeElement !== target) {
    target.focus({ preventScroll: true });
  }
  return target;
}

async function readClipboardText(): Promise<string | null> {
  try {
    const { Clipboard } = await import("@wailsio/runtime");
    const text = await Clipboard.Text();
    if (typeof text === "string") return text;
  } catch {
    // Not running in the desktop host; try the web API.
  }
  try {
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

export function runEditCommand(command: EditCommand): void {
  const target = restoreFocus();
  const shortcut = SHORTCUTS[command];
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const event = new KeyboardEvent("keydown", {
    key: shortcut.key,
    code: shortcut.code,
    ctrlKey: !mac,
    metaKey: mac,
    shiftKey: Boolean(shortcut.shift),
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  // A handler that calls preventDefault() has done the work itself.
  if (!target.dispatchEvent(event)) return;

  if (command === "paste") {
    if (document.execCommand("paste")) return;
    void readClipboardText().then((text) => {
      if (text) document.execCommand("insertText", false, text);
    });
    return;
  }
  document.execCommand(command);
}
