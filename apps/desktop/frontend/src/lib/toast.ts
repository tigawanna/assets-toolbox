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

/** A short message, with one thing the user can do about it when there is one. */
export interface NoticeToast {
  id: number;
  kind: "notice";
  title: string;
  detail: string;
  action?: { label: string; run: () => void };
}

export type Toast = SavedToast | NoticeToast;

const TOAST_EVENT = "assets-toolbox:toast";
let nextToastId = 1;

export function notifySaved(path: string, title = "Saved to project folder"): void {
  if (typeof window === "undefined") return;
  const toast: SavedToast = { id: nextToastId++, kind: "saved", title, path };
  window.dispatchEvent(new CustomEvent<SavedToast>(TOAST_EVENT, { detail: toast }));
}

export function notify(notice: Pick<NoticeToast, "title" | "detail" | "action">): void {
  if (typeof window === "undefined") return;
  const toast: NoticeToast = { id: nextToastId++, kind: "notice", ...notice };
  window.dispatchEvent(new CustomEvent<Toast>(TOAST_EVENT, { detail: toast }));
}

export function subscribeToToasts(listener: (toast: Toast) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => listener((event as CustomEvent<Toast>).detail);
  window.addEventListener(TOAST_EVENT, handler);
  return () => window.removeEventListener(TOAST_EVENT, handler);
}
