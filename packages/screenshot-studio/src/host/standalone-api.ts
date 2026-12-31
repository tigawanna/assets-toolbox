import * as fns from "@/server/fns";
import type { StudioHostApi } from "@/ui/capabilities";
import type { StudioSnapshot } from "@/lib/studio";

import { pickWebFiles } from "./file-picker";

/** TanStack Start adapter. Server functions and SSE never enter the UI graph. */
export function createStandaloneStudioApi(): StudioHostApi {
  return {
    boards: {
      listBoards: () => fns.listBoards(),
      createBoard: (input = {}) => fns.createBoard({ data: input }),
      cloneBoard: (input) => fns.cloneBoard({ data: input }),
      deleteBoard: (input) => fns.deleteBoard({ data: input }),
      focusBoard: (input) => fns.focusBoard({ data: input }),
      loadSettings: (input = {}) => fns.loadSettings({ data: input }),
    },
    document: {
      loadStudio: (projectId) => fns.loadStudio({ data: { projectId } }),
      patchBoard: (input) => fns.patchBoard({ data: input }),
      renameBoard: async (input) => {
        if (input.collectionId !== undefined && input.collectionId !== "") {
          return fns.patchBoard({
            data: {
              projectId: input.projectId,
              collectionId: input.collectionId,
              name: input.name,
            },
          });
        }
        await fns.renameBoard({ data: { projectId: input.projectId, name: input.name } });
        return fns.loadStudio({ data: { projectId: input.projectId } });
      },
    },
    nodesAssets: {
      addDevice: (input) => fns.addDevice({ data: input }),
      addDevicePair: (input) => fns.addDevicePair({ data: input }),
      addText: (input) => fns.addText({ data: input }),
      addShape: (input) => fns.addShape({ data: input }),
      addOverlay: (input) => fns.addOverlay({ data: input }),
      addLine: (input) => fns.addLine({ data: input }),
      patchNode: (input) => fns.patchNode({ data: input }),
      removeNode: (input) => fns.removeNode({ data: input }),
      addAsset: (input) => fns.addAsset({ data: input }),
      cloneSelectedNode: (input) => fns.cloneSelectedNode({ data: input }),
      reorderStack: (input) => fns.reorderStack({ data: input }),
    },
    stripsSlices: {
      applyStore: (input) => fns.applyStore({ data: input }),
      addCollections: (input) => fns.addCollections({ data: input }),
      cloneCollection: (input) => fns.cloneCollection({ data: input }),
      removeCollection: (input) => fns.removeCollection({ data: input }),
      cloneSlices: (input) => fns.cloneSlices({ data: input }),
      deleteSlices: (input) => fns.deleteSlices({ data: input }),
    },
    history: {
      undoEvent: (input) => fns.undoEvent({ data: input }),
      restoreHistory: (input) => fns.restoreHistory({ data: input }),
    },
    files: {
      pickImageFiles: () => pickWebFiles({ accept: "images" }),
    },
    subscribe(projectId, onChange) {
      const source = new EventSource(`/api/live?projectId=${encodeURIComponent(projectId)}`);
      let requestedSeq = -1;
      let closed = false;
      source.onmessage = (event) => {
        let payload: { type?: string; seq?: number } = {};
        try {
          payload = JSON.parse(event.data) as { type?: string; seq?: number };
        } catch {
          return;
        }
        if (payload.type !== "change" || typeof payload.seq !== "number") return;
        if (payload.seq <= requestedSeq) return;
        requestedSeq = payload.seq;
        void fns
          .loadStudio({ data: { projectId } })
          .then((snapshot: StudioSnapshot) => {
            if (!closed) return onChange(snapshot);
          })
          .catch(() => {
            if (requestedSeq === payload.seq) requestedSeq = -1;
          });
      };
      return () => {
        closed = true;
        source.close();
      };
    },
  };
}

export const standaloneStudioApi = createStandaloneStudioApi();
