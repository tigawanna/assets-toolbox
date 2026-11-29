type WailsRuntime = {
  EventsOn: (event: string, callback: (...data: unknown[]) => void) => () => void;
  EventsEmit: (event: string, ...data: unknown[]) => void;
};

type BridgeArgs = Record<string, unknown>;

async function runBridgeTool(tool: string): Promise<unknown> {
  // Studio state and templates are Go-backed now; this bridge remains as the
  // extension point for future WebView-owned tools.
  throw new Error(`Frontend bridge does not implement ${tool}`);
}

/** Lets native MCP call tools whose state lives in the WebView. */
export function registerMcpBridge(): () => void {
  const runtime = (window as Window & { runtime?: WailsRuntime }).runtime;
  if (!runtime) return () => undefined;
  return runtime.EventsOn("mcp:request", (...data: unknown[]) => {
    const [id, tool] = data as [string, string, BridgeArgs];
    void runBridgeTool(tool)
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
