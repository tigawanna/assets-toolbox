import { useCallback, useEffect, useMemo } from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { App as SvgComposeApp } from "@tigawanna/svg-compose/ui";

import { setDesktopModuleActive, type DesktopFlush } from "../lib/desktop";
import { takeComposeImports } from "../lib/ai/handoff";
import { useFlushRegistry } from "../lib/flush";
import { isProjectId } from "../lib/projects/types";
import { svgComposeCapabilities } from "../lib/svg-compose-capabilities";

export function SvgComposeRoute() {
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const projectId =
    "projectId" in params && typeof params.projectId === "string" && isProjectId(params.projectId)
      ? params.projectId
      : undefined;
  const { register } = useFlushRegistry(projectId);
  const onReady = useCallback(
    (flush: DesktopFlush | null) => register("workspace", flush),
    [register],
  );

  const goHome = useCallback(() => {
    void navigate({ to: "/" });
  }, [navigate]);

  // "Generate with AI" leaves for AI Generate, which hands the SVG back.
  const capabilities = useMemo(
    () =>
      projectId
        ? {
            ...svgComposeCapabilities,
            ai: {
              open: () =>
                void navigate({
                  to: "/projects/$projectId/$tool",
                  params: { projectId, tool: "ai" },
                  search: { returnTo: "compose" },
                }),
              takePendingImports: takeComposeImports,
            },
          }
        : svgComposeCapabilities,
    [navigate, projectId],
  );

  useEffect(() => {
    setDesktopModuleActive("workspace", true);
    return () => setDesktopModuleActive("workspace", false);
  }, []);

  return (
    <div className="editor-page">
      <SvgComposeApp
        embedded
        projectId={projectId}
        capabilities={capabilities}
        onReady={onReady}
        onHome={goHome}
      />
    </div>
  );
}
