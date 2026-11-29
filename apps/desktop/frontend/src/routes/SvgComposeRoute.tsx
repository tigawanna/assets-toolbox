import { useCallback, useEffect } from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { App as SvgComposeApp } from "@tigawanna/svg-compose/ui";

import { setDesktopModuleActive, type DesktopFlush } from "../lib/desktop";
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

  useEffect(() => {
    setDesktopModuleActive("workspace", true);
    return () => setDesktopModuleActive("workspace", false);
  }, []);

  return (
    <div className="editor-page">
      <SvgComposeApp
        embedded
        projectId={projectId}
        capabilities={svgComposeCapabilities}
        onReady={onReady}
        onHome={goHome}
      />
    </div>
  );
}
