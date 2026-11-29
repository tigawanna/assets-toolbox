/**
 * Small app-wide notification bus. Exports happen in several independent
 * tools, so they all report saves through one event stream and one viewport.
 */

export interface SavedToast {
  id: number;
  kind: "saved";
  title: string;
  path: string;
}

const TOAST_EVENT = "assets-toolbox:toast";
let nextToastId = 1;

export function notifySaved(path: string, title = "Saved to project folder"): void {
  if (typeof window === "undefined") return;
  const toast: SavedToast = { id: nextToastId++, kind: "saved", title, path };
  window.dispatchEvent(new CustomEvent<SavedToast>(TOAST_EVENT, { detail: toast }));
}

export function subscribeToToasts(listener: (toast: SavedToast) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => listener((event as CustomEvent<SavedToast>).detail);
  window.addEventListener(TOAST_EVENT, handler);
  return () => window.removeEventListener(TOAST_EVENT, handler);
}
