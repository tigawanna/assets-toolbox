import type { InspectReport } from "../../../src/types";

/** Host-owned network operations used by the shared inspector screen. */
export interface InspectorCapabilities {
  inspect: (url: string, signal: AbortSignal) => Promise<InspectReport>;
  assetUrl: (url: string) => string;
}
