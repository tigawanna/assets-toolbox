type WailsEventCallback = (...data: unknown[]) => void;

type WailsRuntime = {
  EventsOn: (eventName: string, callback: WailsEventCallback) => () => void;
  EventsEmit: (eventName: string, ...data: unknown[]) => void;
};

export type DesktopModule = "workspace" | "studio" | "projects" | "mcp";
export type DesktopFlush = () => Promise<boolean>;

const desktopRuntime = (): WailsRuntime | undefined =>
  (window as Window & { runtime?: WailsRuntime }).runtime;

export function onDesktopFlush(
  module: DesktopModule,
  callback: WailsEventCallback,
): (() => void) | undefined {
  return desktopRuntime()?.EventsOn(`${module}:flush`, callback);
}

/** Go emits this after indexing a saved export into the project asset library. */
export function onAssetsChanged(callback: WailsEventCallback): (() => void) | undefined {
  return desktopRuntime()?.EventsOn("assets:changed", callback);
}

/** Go emits this when something other than the open board wrote to its database. */
export function onStudioChanged(callback: WailsEventCallback): (() => void) | undefined {
  return desktopRuntime()?.EventsOn("studio:changed", callback);
}

/** Start or stop "studio:changed" events for one open board. */
export function setStudioWatched(projectId: string, watched: boolean): void {
  desktopRuntime()?.EventsEmit(`studio:${watched ? "watch" : "unwatch"}`, projectId);
}

/** Go emits this when something other than an open tool page wrote its document. */
export function onDocumentChanged(callback: WailsEventCallback): (() => void) | undefined {
  return desktopRuntime()?.EventsOn("document:changed", callback);
}

/** Start or stop "document:changed" events for one open tool page. */
export function setDocumentWatched(projectId: string, page: string, watched: boolean): void {
  desktopRuntime()?.EventsEmit(`document:${watched ? "watch" : "unwatch"}`, `${projectId}/${page}`);
}

/** Go emits this when "Follow agent" is on and an agent is about to edit a page. */
export function onAgentEdit(callback: WailsEventCallback): (() => void) | undefined {
  return desktopRuntime()?.EventsOn("agent:edit", callback);
}

export function completeDesktopFlush(
  module: DesktopModule,
  succeeded = true,
  requestId?: unknown,
): void {
  desktopRuntime()?.EventsEmit(`${module}:flushed`, succeeded, requestId);
}

/**
 * Answer Go's close-time flush request for a module. Without this acknowledgement
 * `OnBeforeClose` vetoes the window close, times out, and the app stays open —
 * which makes the title bar X (and SIGTERM) appear to do nothing.
 */
export function bridgeDesktopFlush(
  module: DesktopModule,
  flush: DesktopFlush,
): (() => void) | undefined {
  return onDesktopFlush(module, (requestId) => {
    void Promise.resolve()
      .then(flush)
      .then(
        (succeeded) => completeDesktopFlush(module, succeeded, requestId),
        () => completeDesktopFlush(module, false, requestId),
      );
  });
}

export function setDesktopModuleActive(module: DesktopModule, active: boolean): void {
  desktopRuntime()?.EventsEmit(`${module}:${active ? "active" : "inactive"}`);
}
