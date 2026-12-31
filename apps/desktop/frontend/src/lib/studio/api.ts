import type { StudioFlush, StudioHostApi } from "@tigawanna/screenshot-studio/ui";

import { copyText } from "../dev-error-report";
import { completeDesktopFlush, onDesktopFlush, setDesktopModuleActive } from "../desktop";
import { saveProjectExports } from "../exports";
import { openExternal } from "../github";
import { pickProjectFiles } from "../project-files";
import { notify } from "../toast";
import * as browser from "./browser-fns";
import { subscribeToStudio } from "./live";

/** Desktop host port. IndexedDB and Wails lifecycle stay out of the UI package. */
export function createDesktopStudioApi(): StudioHostApi {
  return {
    boards: {
      listBoards: () => browser.listBoards(),
      createBoard: (input = {}) => browser.createBoard({ data: input }),
      cloneBoard: (input) => browser.cloneBoard({ data: input }),
      deleteBoard: (input) => browser.deleteBoard({ data: input }),
      focusBoard: (input) => browser.focusBoard({ data: input }),
      loadSettings: (input = {}) => browser.loadSettings({ data: input }),
    },
    document: {
      loadStudio: (projectId) => browser.loadStudio({ data: { projectId } }),
      patchBoard: (input) => browser.patchBoard({ data: input }),
      renameBoard: (input) => browser.renameBoard({ data: input }),
      replaceSnapshot: (input) => browser.putStudio({ data: input }),
    },
    nodesAssets: {
      addDevice: (input) => browser.addDevice({ data: input }),
      addDevicePair: (input) => browser.addDevicePair({ data: input }),
      addText: (input) => browser.addText({ data: input }),
      addShape: (input) => browser.addShape({ data: input }),
      addOverlay: (input) => browser.addOverlay({ data: input }),
      addLine: (input) => browser.addLine({ data: input }),
      patchNode: (input) => browser.patchNode({ data: input }),
      removeNode: (input) => browser.removeNode({ data: input }),
      addAsset: (input) => browser.addAsset({ data: input }),
      cloneSelectedNode: (input) => browser.cloneSelectedNode({ data: input }),
      reorderStack: (input) => browser.reorderStack({ data: input }),
    },
    stripsSlices: {
      applyStore: (input) => browser.applyStore({ data: input }),
      addCollections: (input) => browser.addCollections({ data: input }),
      cloneCollection: (input) => browser.cloneCollection({ data: input }),
      removeCollection: (input) => browser.removeCollection({ data: input }),
      cloneSlices: (input) => browser.cloneSlices({ data: input }),
      deleteSlices: (input) => browser.deleteSlices({ data: input }),
    },
    history: {
      undoEvent: (input) => browser.undoEvent({ data: input }),
      restoreHistory: (input) => browser.restoreHistory({ data: input }),
    },
    subscribe: (projectId, onChange) =>
      subscribeToStudio(
        projectId,
        (id) => browser.loadStudio({ data: { projectId: id } }),
        onChange,
      ),
    export: {
      saveFiles: (files, projectId) =>
        saveProjectExports(projectId, "studio", files, "Screenshots saved"),
    },
    copyText: async (text) => {
      if (!(await copyText(text))) throw new Error("Could not copy the ID");
      notify({ title: "ID copied", detail: text });
    },
    openUrl: openExternal,
    files: {
      pickImageFiles: () =>
        pickProjectFiles({
          title: "Import images from your project",
          accept: "images",
          multiple: true,
        }),
    },
    lifecycle: {
      register(flush: StudioFlush) {
        setDesktopModuleActive("studio", true);
        const unsubscribe = onDesktopFlush("studio", (requestId) => {
          void flush().then((succeeded) => completeDesktopFlush("studio", succeeded, requestId));
        });
        return () => {
          unsubscribe?.();
          setDesktopModuleActive("studio", false);
        };
      },
    },
  };
}

export const desktopStudioApi = createDesktopStudioApi();
