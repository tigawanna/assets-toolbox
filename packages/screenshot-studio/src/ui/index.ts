export type { ProjectSummary, StudioSettings } from "@/core/types";
export { ProjectHome, type ProjectHomeProps } from "@/components/project-home";
export { Studio, type StudioLiveBoard, type StudioProps } from "@/components/studio";
export {
  StudioSlicePreview,
  type StudioPreviewItem,
  type StudioSlicePreviewProps,
} from "@/ui/slice-preview";
export {
  StudioCapabilitiesProvider,
  useStudioCapabilities,
  type StudioFlush,
  type StudioExportFile,
  type StudioHostApi,
  type StudioLifecycle,
} from "@/ui/capabilities";
export {
  createStudioCollections,
  type StudioCollections,
  type StudioCollectionQueue,
} from "@/ui/collections";
export {
  createStudioMutations,
  createStudioRuntime,
  type AgentEdit,
  type CreateStudioMutationsOptions,
  type StudioEdits,
  type StudioMutations,
} from "@/ui/mutations";
export { exportSnapshotSlices, pictureOfSlices, type StripPicture } from "@/canvas/export-slices";
export { StudioPortalProvider, type StudioPortalContextValue } from "@/ui/portal";
export { StudioRuntimeProvider, useStudioRuntime, type StudioRuntimeValue } from "@/ui/provider";

export type {
  AddAssetInput,
  AddCollectionsInput,
  AddDeviceInput,
  AddDevicePairInput,
  AddLineInput,
  AddOverlayInput,
  AddShapeInput,
  AddTextInput,
  ApplyStoreInput,
  CloneBoardInput,
  CloneCollectionInput,
  CloneSelectedNodeInput,
  CreateBoardInput,
  DeleteBoardInput,
  FocusBoardInput,
  LoadSettingsInput,
  PatchBoardInput,
  PatchNodeInput,
  RemoveCollectionInput,
  RemoveNodeInput,
  RenameBoardInput,
  ReorderStackInput,
  ReplaceSnapshotInput,
  RestoreHistoryInput,
  SliceRangeInput,
} from "@/ui/capabilities";
