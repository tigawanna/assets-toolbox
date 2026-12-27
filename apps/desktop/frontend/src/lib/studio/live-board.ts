import type { StudioLiveBoard } from "@tigawanna/screenshot-studio/ui";

/** The board on screen, if any. Studio sets it once loaded and clears it on leaving. */
let onScreen: StudioLiveBoard | null = null;
const waiting = new Set<() => void>();

export function setLiveBoard(board: StudioLiveBoard | null): void {
  onScreen = board;
  if (board !== null) for (const wake of waiting) wake();
}

export function getLiveBoard(): StudioLiveBoard | null {
  return onScreen;
}

/** The project's board once it is on screen, or null if it does not open in time. */
export function waitForLiveBoard(projectId: string, ms: number): Promise<StudioLiveBoard | null> {
  const ready = () => (onScreen?.projectId === projectId ? onScreen : null);
  const now = ready();
  if (now !== null) return Promise.resolve(now);
  return new Promise((resolve) => {
    const finish = (board: StudioLiveBoard | null) => {
      clearTimeout(timer);
      waiting.delete(check);
      resolve(board);
    };
    const check = () => {
      const board = ready();
      if (board !== null) finish(board);
    };
    const timer = setTimeout(() => finish(null), ms);
    waiting.add(check);
  });
}
