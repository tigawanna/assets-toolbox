/** Keyboard helpers shared by the composer's hotkey handling. */

const TEXT_INPUT_TYPES = new Set(["text", "number", "search", "email", "url", "tel", "password"]);

/** Fields where keys type characters; sliders, pickers and buttons are not. */
export function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(target.type);
}

/**
 * Ctrl/⌘+Z undoes; Ctrl/⌘+Shift+Z and Ctrl/⌘+Y redo. Falls back to the
 * physical key so non-Latin keyboard layouts still get undo.
 */
export function historyIntent(event: KeyboardEvent): "undo" | "redo" | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.length === 1 && /[a-z]/i.test(event.key) ? event.key.toLowerCase() : "";
  const z = key ? key === "z" : event.code === "KeyZ";
  const y = key ? key === "y" : event.code === "KeyY";
  if (z) return event.shiftKey ? "redo" : "undo";
  if (y && !event.shiftKey) return "redo";
  return null;
}
