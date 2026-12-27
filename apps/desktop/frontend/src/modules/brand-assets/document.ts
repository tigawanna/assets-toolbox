import type { OgEditorDraft } from "../../components/og-editor/types";
import type { BrandGeneratedFile } from "./generated-set";

/** The "brand" document, shared by the Brand Assets and OG Images pages. */
export interface BrandDocumentData {
  plate: string;
  copySvg: boolean;
  ogEnabled: boolean;
  ogTitle: string;
  ogDescription: string;
  ogSiteLabel: string;
  ogWidth: number;
  ogHeight: number;
  manifestEnabled: boolean;
  name: string;
  shortName: string;
  themeColor: string;
  backgroundColor: string;
  startUrl: string;
  display: string;
  outDir: string;
  /** The social card design; null while it uses the automatic layout. */
  ogDraft: OgEditorDraft | null;
  /** The saved PNG of `ogDraft`. Empty until OG Images has rendered the current design. */
  ogAssetId: string;
  /** The `ogDraft.version` that PNG was drawn from. */
  ogAssetVersion?: string;
  sourceAssetId: string;
  /** Generated files kept on the board; each lives in the project library. */
  generated: BrandGeneratedFile[];
  initialized: boolean;
}

export const BRAND_DEFAULTS: BrandDocumentData = {
  plate: "#0f100f",
  copySvg: false,
  ogEnabled: true,
  ogTitle: "",
  ogDescription: "",
  ogSiteLabel: "",
  ogWidth: 1200,
  ogHeight: 630,
  manifestEnabled: true,
  name: "App",
  shortName: "",
  themeColor: "#0f100f",
  backgroundColor: "#0f100f",
  startUrl: "/",
  display: "standalone",
  outDir: "out",
  ogDraft: null,
  ogAssetId: "",
  sourceAssetId: "",
  generated: [],
  initialized: false,
};
