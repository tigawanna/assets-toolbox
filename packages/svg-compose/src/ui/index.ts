export { default as App } from "../App";
export type { AppProps } from "../App";
export type { SvgComposeCapabilities, SvgComposeFlush } from "../lib/capabilities";
export {
  isWorkspaceDocument,
  loadWorkspaceFromLocal,
  localWorkspaceKey,
  saveWorkspaceToLocal,
} from "../lib/workspace";
export type { WorkspaceDocument, WorkspaceInput } from "../lib/workspace";
export { sanitizeSvgMarkup } from "../doc/import";
