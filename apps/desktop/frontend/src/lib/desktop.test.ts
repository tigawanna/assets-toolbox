import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  bridgeDesktopFlush,
  completeDesktopFlush,
  onDesktopFlush,
  setDesktopModuleActive,
} from "./desktop";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("desktop flush events", () => {
  it("echoes request IDs and reports durable write results", () => {
    const EventsOn = vi.fn(() => () => {});
    const EventsEmit = vi.fn();
    vi.stubGlobal("runtime", { EventsOn, EventsEmit });

    const callback = vi.fn();
    const unsubscribe = onDesktopFlush("studio", callback);
    expect(EventsOn).toHaveBeenCalledWith("studio:flush", callback);

    completeDesktopFlush("studio", false, 42);
    expect(EventsEmit).toHaveBeenCalledWith("studio:flushed", false, 42);

    setDesktopModuleActive("studio", true);
    expect(EventsEmit).toHaveBeenCalledWith("studio:active");
    unsubscribe?.();
  });

  it("acks the close-time flush request so the window is allowed to close", async () => {
    const listeners = new Map<string, (...data: unknown[]) => void>();
    const EventsOn = vi.fn((event: string, callback: (...data: unknown[]) => void) => {
      listeners.set(event, callback);
      return () => listeners.delete(event);
    });
    const EventsEmit = vi.fn();
    vi.stubGlobal("runtime", { EventsOn, EventsEmit });

    const unsubscribe = bridgeDesktopFlush("mcp", async () => true);
    listeners.get("mcp:flush")?.(42);
    await vi.waitFor(() => {
      expect(EventsEmit).toHaveBeenCalledWith("mcp:flushed", true, 42);
    });

    EventsEmit.mockClear();
    unsubscribe?.();
    listeners.get("mcp:flush")?.(43);
    expect(EventsEmit).not.toHaveBeenCalled();
  });

  it("reports a failed flush when the handler rejects", async () => {
    const listeners = new Map<string, (...data: unknown[]) => void>();
    const EventsEmit = vi.fn();
    vi.stubGlobal("runtime", {
      EventsOn: vi.fn((event: string, callback: (...data: unknown[]) => void) => {
        listeners.set(event, callback);
        return () => listeners.delete(event);
      }),
      EventsEmit,
    });

    bridgeDesktopFlush("mcp", async () => {
      throw new Error("save failed");
    });
    listeners.get("mcp:flush")?.(7);
    await vi.waitFor(() => {
      expect(EventsEmit).toHaveBeenCalledWith("mcp:flushed", false, 7);
    });
  });
});
