import { useCallback } from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { ProjectHome, Studio } from "@tigawanna/screenshot-studio/ui";

import { DesktopStudioProvider } from "../lib/studio/runtime";
import type { DesktopFlush } from "../lib/desktop";
import { useFlushRegistry } from "../lib/flush";

export function ScreenshotStudioHomeRoute() {
  const navigate = useNavigate();
  const openBoard = useCallback(
    (projectId: string) =>
      navigate({
        to: "/packages/screenshot-studio/board/$projectId",
        params: { projectId },
      }),
    [navigate],
  );

  return (
    <div className="editor-page">
      <DesktopStudioProvider projectId="">
        <ProjectHome onOpenBoard={openBoard} />
      </DesktopStudioProvider>
    </div>
  );
}

export function ScreenshotStudioBoardRoutePage() {
  const { projectId } = useParams({
    from: "/packages/screenshot-studio/board/$projectId",
  });
  return <ScreenshotStudioBoardRoute projectId={projectId} />;
}

export function ScreenshotStudioBoardRoute({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const { register } = useFlushRegistry();
  const onReady = useCallback(
    (flush: DesktopFlush | null) => register("studio", flush, projectId),
    [projectId, register],
  );
  const goHome = useCallback(() => {
    void navigate({ to: "/packages/screenshot-studio" });
  }, [navigate]);

  return (
    <div className="editor-page">
      <DesktopStudioProvider projectId={projectId}>
        <Studio projectId={projectId} embedded onReady={onReady} onHome={goHome} />
      </DesktopStudioProvider>
    </div>
  );
}
