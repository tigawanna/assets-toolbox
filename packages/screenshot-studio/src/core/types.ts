import type { StoreName } from "@/lib/studio";

export interface ProjectSummary {
  id: string;
  name: string;
  store: StoreName;
  updatedAt: string;
  presetLabel: string;
  sliceCount: number;
  eventCount: number;
  nodeCount: number;
}

export interface StudioSettings {
  dataRoot: string;
  projectsDir: string;
  dataRootEnv: string;
  dataRootOverridden: boolean;
  origin: string;
  mcpUrl: string;
  mcpConfig: { mcpServers: { "screenshot-studio": { url: string } } };
  boardFile: string | undefined;
}
