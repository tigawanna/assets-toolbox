import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import type { StudioSnapshot } from "@tigawanna/screenshot-studio/core";

import { ProjectProvider } from "../lib/projects/context";
import { getProjectClient, setActiveProjectId } from "../lib/projects/client";
import { isProjectId, isToolId, type ToolId } from "../lib/projects/types";
import { saveStudioTemplate } from "../lib/studio-templates";
import { setLiveBoard } from "../lib/studio/live-board";
import { DesktopStudioProvider } from "../lib/studio/runtime";
import { StudioTemplates } from "../components/StudioTemplates";
import { ToolTourHost } from "../components/ToolTourHost";
import { useFlushRegistry } from "../lib/flush";
import { ErrorPage } from "../pages/ErrorPage";

const CabraSoundRoute = lazy(() =>
  import("./CabraSoundRoute").then((module) => ({ default: module.CabraSoundRoute })),
);
const BrandAssetsRoute = lazy(() =>
  import("./BrandAssetsRoute").then((module) => ({ default: module.BrandAssetsRoute })),
);
const OgImagesRoute = lazy(() =>
  import("./OgImagesRoute").then((module) => ({ default: module.OgImagesRoute })),
);
const ExpoAssetsRoute = lazy(() =>
  import("./ExpoAssetsRoute").then((module) => ({ default: module.ExpoAssetsRoute })),
);
const SocialInspectRoute = lazy(() =>
  import("./SocialInspectRoute").then((module) => ({ default: module.SocialInspectRoute })),
);
const SvgComposeRoute = lazy(() =>
  import("./SvgComposeRoute").then((module) => ({ default: module.SvgComposeRoute })),
);
const AiGenerateRoute = lazy(() =>
  import("./AiGenerateRoute").then((module) => ({ default: module.AiGenerateRoute })),
);
const WebStoreRoute = lazy(() =>
  import("./WebStoreRoute").then((module) => ({ default: module.WebStoreRoute })),
);
const Studio = lazy(() =>
  import("@tigawanna/screenshot-studio/ui").then((module) => ({
    default: module.Studio,
  })),
);

export function ProjectToolRoutePage() {
  const { projectId, tool } = useParams({ from: "/projects/$projectId/$tool" });

  useEffect(() => {
    if (!isProjectId(projectId)) return;
    setActiveProjectId(projectId);
    void getProjectClient()
      .openProject(projectId)
      .catch(() => {
        // Active-project bookkeeping must never block the tool route.
      });
  }, [projectId]);

  if (!isProjectId(projectId)) {
    return <ErrorPage message="That project could not be found." />;
  }
  if (!isToolId(tool)) {
    return <ErrorPage message="That tool is not part of a project." />;
  }

  return (
    <ProjectProvider key={projectId} projectId={projectId}>
      <Suspense fallback={null}>
        <ProjectTool tool={tool} projectId={projectId} />
      </Suspense>
    </ProjectProvider>
  );
}

function ProjectTool({ tool, projectId }: { tool: ToolId; projectId: `p_${string}` }) {
  switch (tool) {
    case "brand":
      return (
        <ToolTourHost slug="brand">
          <BrandAssetsRoute />
        </ToolTourHost>
      );
    case "og":
      return (
        <ToolTourHost slug="og">
          <OgImagesRoute />
        </ToolTourHost>
      );
    case "expo":
      return (
        <ToolTourHost slug="expo">
          <ExpoAssetsRoute />
        </ToolTourHost>
      );
    case "compose":
      return (
        <ToolTourHost slug="compose">
          <SvgComposeRoute />
        </ToolTourHost>
      );
    case "sound":
      return (
        <ToolTourHost slug="sound">
          <CabraSoundRoute />
        </ToolTourHost>
      );
    case "inspect":
      return (
        <ToolTourHost slug="inspect">
          <SocialInspectRoute />
        </ToolTourHost>
      );
    case "studio":
      return <ProjectStudio projectId={projectId} />;
    case "web-store":
      return (
        <ToolTourHost slug="web-store">
          <WebStoreRoute />
        </ToolTourHost>
      );
    case "ai":
      return <AiGenerateRoute />;
    default:
      return <ErrorPage message="Unknown project tool." />;
  }
}

function ProjectStudio({ projectId }: { projectId: `p_${string}` }) {
  const navigate = useNavigate();
  const { register } = useFlushRegistry();
  const [templateReloadKey, setTemplateReloadKey] = useState(0);

  const onReady = useCallback(
    (flush: (() => Promise<boolean>) | null) => register("studio", flush, projectId),
    [projectId, register],
  );
  const onHome = useCallback(() => {
    void navigate({ to: "/projects/$projectId", params: { projectId } });
  }, [navigate, projectId]);

  const onSaveTemplate = useCallback(
    (name: string, snapshot: StudioSnapshot) =>
      saveStudioTemplate(projectId, name, snapshot).then(() => undefined),
    [projectId],
  );

  return (
    <ToolTourHost slug="studio">
      <div className="editor-page">
        <DesktopStudioProvider projectId={projectId}>
          <Studio
            projectId={projectId}
            embedded
            onReady={onReady}
            onLive={setLiveBoard}
            onHome={onHome}
            onSaveTemplate={onSaveTemplate}
            reloadKey={templateReloadKey}
            templatesPanel={
              <StudioTemplates
                projectId={projectId}
                panel
                onApplied={() => setTemplateReloadKey((key) => key + 1)}
              />
            }
          />
        </DesktopStudioProvider>
      </div>
    </ToolTourHost>
  );
}
