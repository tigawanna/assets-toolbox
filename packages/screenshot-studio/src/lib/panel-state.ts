import { useCallback, useSyncExternalStore } from "react";

/**
 * Which sidebars and sections the user closed, so they stay closed the next
 * time a board opens. Shared by every open board, and per device.
 */
const STORAGE_KEY = "screenshot-studio-panels";

let states: Record<string, boolean> | null = null;
const listeners = new Set<() => void>();

function read(): Record<string, boolean> {
  if (states !== null) return states;
  states = {};
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (saved !== null && typeof saved === "object") {
      for (const [id, open] of Object.entries(saved)) {
        if (typeof open === "boolean") states[id] = open;
      }
    }
  } catch {
    // Unreadable or blocked storage: start from the defaults.
  }
  return states;
}

function write(id: string, open: boolean): void {
  states = { ...read(), [id]: open };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(states));
  } catch {
    // It still holds until the app closes.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Like useState for "is this panel open", remembered under `id`. */
export function usePanelOpen(
  id: string,
  defaultOpen = true,
): [boolean, (next: boolean | ((open: boolean) => boolean)) => void] {
  const current = () => read()[id] ?? defaultOpen;
  const open = useSyncExternalStore(subscribe, current, () => defaultOpen);
  const setOpen = useCallback(
    (next: boolean | ((open: boolean) => boolean)) => {
      write(id, typeof next === "function" ? next(read()[id] ?? defaultOpen) : next);
    },
    [id, defaultOpen],
  );
  return [open, setOpen];
}

/** Test helper: read storage again, as a fresh start of the app would. */
export function forgetPanelStates(): void {
  states = null;
}
