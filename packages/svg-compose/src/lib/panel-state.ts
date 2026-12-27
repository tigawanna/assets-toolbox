import { useCallback, useState } from "react";

const STORAGE_KEY = "svg-compose-panels";

function read(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return saved !== null && typeof saved === "object" ? { ...saved } : {};
  } catch {
    return {};
  }
}

/** Like useState for "is this sidebar open", and it opens the same way next time. */
export function usePanelOpen(
  id: string,
): [boolean, (next: boolean | ((open: boolean) => boolean)) => void] {
  const [open, setOpen] = useState(() => read()[id] !== false);
  const change = useCallback(
    (next: boolean | ((open: boolean) => boolean)) => {
      setOpen((current) => {
        const value = typeof next === "function" ? next(current) : next;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...read(), [id]: value }));
        } catch {
          // It still holds until the app closes.
        }
        return value;
      });
    },
    [id],
  );
  return [open, change];
}
