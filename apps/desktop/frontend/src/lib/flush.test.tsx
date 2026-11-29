import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { DesktopFlushProvider, flushKey, useFlushRegistry } from "./flush";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("desktop flush keys", () => {
  it("namespaces project modules without changing legacy module keys", () => {
    expect(flushKey("workspace", "p_a1b2c3d4e5f6")).toBe("workspace:p_a1b2c3d4e5f6");
    expect(flushKey("studio", "p_b2c3d4e5f6a7")).toBe("studio:p_b2c3d4e5f6a7");
    expect(flushKey("workspace")).toBe("workspace");
  });

  it("keeps two projects' pending saves and unregisters only the requested one", async () => {
    let registry: ReturnType<typeof useFlushRegistry> | null = null;
    function Capture() {
      registry = useFlushRegistry();
      return null;
    }

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(createElement(DesktopFlushProvider, null, createElement(Capture)));
      });

      const outgoing = vi.fn(async () => true);
      const incoming = vi.fn(async () => true);
      await act(async () => {
        registry!.register("workspace", outgoing, "p_a1b2c3d4e5f6");
        registry!.register("workspace", incoming, "p_b2c3d4e5f6a7");
      });

      expect(await registry!.flushAll()).toBe(true);
      expect(outgoing).toHaveBeenCalledTimes(1);
      expect(incoming).toHaveBeenCalledTimes(1);

      await act(async () => {
        registry!.register("workspace", null, "p_a1b2c3d4e5f6");
      });
      expect(await registry!.flushAll()).toBe(true);
      expect(outgoing).toHaveBeenCalledTimes(1);
      expect(incoming).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it("binds a project id in useFlushRegistry", async () => {
    let registry: ReturnType<typeof useFlushRegistry> | null = null;
    let scopedRegister: ReturnType<typeof useFlushRegistry>["register"] | null = null;
    function Capture() {
      registry = useFlushRegistry();
      return null;
    }
    function Scoped() {
      scopedRegister = useFlushRegistry("p_a1b2c3d4e5f6").register;
      return null;
    }

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(
          createElement(DesktopFlushProvider, null, createElement(Capture), createElement(Scoped)),
        );
      });

      const flush = vi.fn(async () => true);
      await act(async () => scopedRegister?.("workspace", flush));
      expect(await registry!.flushAll()).toBe(true);
      expect(flush).toHaveBeenCalledTimes(1);

      await act(async () => scopedRegister?.("workspace", null));
      expect(await registry!.flushAll()).toBe(true);
      expect(flush).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
