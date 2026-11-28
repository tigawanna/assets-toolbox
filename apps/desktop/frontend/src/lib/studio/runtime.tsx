import { useId, useMemo, type ReactNode } from "react";
import {
  createStudioCollections,
  createStudioMutations,
  StudioCapabilitiesProvider,
  StudioRuntimeProvider,
} from "@tigawanna/screenshot-studio/ui";

import { desktopStudioApi } from "./api";

/** One isolated collection/mutation runtime per mounted desktop Studio. */
export function DesktopStudioProvider({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const instanceId = useId();
  const runtime = useMemo(() => {
    const collections = createStudioCollections(`desktop:${projectId}:${instanceId}`);
    return {
      collections,
      mutations: createStudioMutations({ projectId, collections, api: desktopStudioApi }),
    };
  }, [instanceId, projectId]);

  return (
    <StudioCapabilitiesProvider api={desktopStudioApi}>
      <StudioRuntimeProvider value={runtime}>{children}</StudioRuntimeProvider>
    </StudioCapabilitiesProvider>
  );
}
