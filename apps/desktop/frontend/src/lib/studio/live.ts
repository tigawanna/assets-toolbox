import type { StudioSnapshot } from "@tigawanna/screenshot-studio/core";

import { onStudioChanged, setStudioWatched } from "../desktop";

const RETRY_MS = 1000;
const MAX_RETRIES = 5;

/**
 * Keep an open board in step with writes from outside it, such as an agent
 * using the MCP server. Go watches the board's database and sends
 * "studio:changed"; each event reloads the snapshot and hands it to the board.
 */
export function subscribeToStudio(
  projectId: string,
  load: (projectId: string) => Promise<StudioSnapshot>,
  onChange: (snapshot: StudioSnapshot) => void | Promise<void>,
): () => void {
  let closed = false;
  let loading = false;
  let changedAgain = false;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  async function refresh(): Promise<void> {
    // One load at a time: a burst of writes ends in one load of the last state.
    if (loading) {
      changedAgain = true;
      return;
    }
    loading = true;
    clearTimeout(retryTimer);
    try {
      do {
        changedAgain = false;
        const snapshot = await load(projectId);
        if (closed) return;
        await onChange(snapshot);
      } while (changedAgain && !closed);
      retries = 0;
    } catch {
      // The database can be busy for a moment. Try again rather than leave the
      // board out of date until the next change.
      if (!closed && retries < MAX_RETRIES) {
        retries += 1;
        retryTimer = setTimeout(() => void refresh(), RETRY_MS);
      }
    } finally {
      loading = false;
    }
  }

  const stopListening = onStudioChanged((change) => {
    if ((change as { projectId?: string } | undefined)?.projectId !== projectId) return;
    retries = 0;
    void refresh();
  });
  if (stopListening === undefined) return () => {}; // browser preview
  setStudioWatched(projectId, true);

  return () => {
    if (closed) return;
    closed = true;
    clearTimeout(retryTimer);
    stopListening();
    setStudioWatched(projectId, false);
  };
}
