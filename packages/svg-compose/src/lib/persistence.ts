// Compatibility entry point for existing package tests/consumers. The public UI
// entry imports the neutral helpers directly and never reaches the host bridges.
export { loadWorkspaceFromServer, saveWorkspaceToServer } from "../host/legacy-bridges";
export {
  documentKey,
  isWorkspaceDocument,
  loadWorkspaceFromLocal,
  newestWorkspace,
  saveWorkspaceToLocal,
} from "./workspace";
export type { WorkspaceDocument, WorkspaceInput } from "./workspace";
