import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { ProjectHome } from "@/components/project-home";
import { standaloneStudioApi } from "@/host/standalone-api";
import { StudioCapabilitiesProvider } from "@/ui/capabilities";

export const Route = createFileRoute("/")({
  component: ProjectHomeRoute,
});

function ProjectHomeRoute() {
  const navigate = useNavigate();
  return (
    <StudioCapabilitiesProvider api={standaloneStudioApi}>
      <ProjectHome
        onOpenBoard={(projectId) => navigate({ to: "/board/$projectId", params: { projectId } })}
      />
    </StudioCapabilitiesProvider>
  );
}
