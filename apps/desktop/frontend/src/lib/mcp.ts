type WailsRuntime = {
  EventsOn: (event: string, callback: (...data: unknown[]) => void) => () => void;
  EventsEmit: (event: string, ...data: unknown[]) => void;
};

type BridgeArgs = Record<string, unknown>;

async function runBridgeTool(tool: string, args: BridgeArgs): Promise<unknown> {
  // Loaded on the first call: it pulls in the whole Studio package.
  const { runLiveStudioTool } = await import("./studio/live-tools");
  return runLiveStudioTool(tool, args);
}

/** Runs the live MCP server's studio_* tools on the board in this window. */
export function registerMcpBridge(): () => void {
  const runtime = (window as Window & { runtime?: WailsRuntime }).runtime;
  if (!runtime) return () => undefined;
  return runtime.EventsOn("mcp:request", (...data: unknown[]) => {
    const [id, tool, args] = data as [string, string, BridgeArgs];
    void runBridgeTool(tool, args ?? {})
      .then((result) => runtime.EventsEmit("mcp:response", id, result, null))
      .catch((cause: unknown) =>
        runtime.EventsEmit(
          "mcp:response",
          id,
          null,
          cause instanceof Error ? cause.message : String(cause),
        ),
      );
  });
}
