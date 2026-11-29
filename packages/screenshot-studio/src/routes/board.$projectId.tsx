import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useId, useMemo } from "react";

import { Studio } from "@/components/studio";
import { standaloneStudioApi } from "@/host/standalone-api";
import { StudioCapabilitiesProvider } from "@/ui/capabilities";
import { createStudioCollections } from "@/ui/collections";
import { createStudioMutations } from "@/ui/mutations";
import { StudioRuntimeProvider } from "@/ui/provider";

export const Route = createFileRoute("/board/$projectId")({
  component: BoardPage,
  ssr: false,
});

function BoardPage() {
  const { projectId } = Route.useParams();
  const navigate = useNavigate();
  const instanceId = useId();
  const runtime = useMemo(() => {
    const collections = createStudioCollections(`standalone:${projectId}:${instanceId}`);
    const mutations = createStudioMutations({
      projectId,
      collections,
      api: standaloneStudioApi,
    });
    return { collections, mutations };
  }, [instanceId, projectId]);

  return (
    <StudioCapabilitiesProvider api={standaloneStudioApi}>
      <StudioRuntimeProvider value={runtime}>
        <Studio projectId={projectId} onHome={() => void navigate({ to: "/" })} />
      </StudioRuntimeProvider>
    </StudioCapabilitiesProvider>
  );
}
