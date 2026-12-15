// @vitest-environment jsdom
import { act, useEffect, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  type AnyRouter,
} from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { KeepAliveTabs, nextAlive } from "./KeepAliveTabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const live = new Set<string>();

/** A page with local state and an effect, so tests see both kept and paused. */
function Counter({ name }: { name: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    live.add(name);
    return () => {
      live.delete(name);
    };
  }, [name]);
  return (
    <button type="button" data-page={name} onClick={() => setCount((value) => value + 1)}>
      {name}:{count}
    </button>
  );
}

function buildRouter(openKeys: Set<string>): AnyRouter {
  const rootRoute = createRootRoute({
    shellComponent: ({ children }: { children: ReactNode }) => (
      <KeepAliveTabs openKeys={openKeys}>{children}</KeepAliveTabs>
    ),
  });
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/page/$id",
    component: function Page() {
      const { id } = pageRoute.useParams();
      return <Counter name={`page-${id}`} />;
    },
  });
  const otherRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/other",
    component: () => <Counter name="other" />,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([pageRoute, otherRoute]),
    history: createMemoryHistory({ initialEntries: ["/page/1"] }),
  });
}

describe("KeepAliveTabs", () => {
  let container: HTMLDivElement;
  let root: Root;
  let router: AnyRouter;
  const openKeys = new Set(["/page/1", "/page/2", "/other"]);

  beforeEach(async () => {
    live.clear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    router = buildRouter(openKeys);
    await act(async () => {
      await router.load();
      root.render(<RouterProvider router={router} />);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const page = (name: string) => container.querySelector<HTMLElement>(`[data-page="${name}"]`);
  const go = (to: string) =>
    act(async () => {
      await router.navigate({ href: to });
    });

  it("keeps a hidden tab's state and pauses its effects", async () => {
    await act(async () => page("page-1")!.click());
    await act(async () => page("page-1")!.click());
    expect(page("page-1")!.textContent).toBe("page-1:2");

    await go("/other");
    expect(page("other")!.textContent).toBe("other:0");
    expect(live.has("page-1")).toBe(false);
    expect(live.has("other")).toBe(true);
    // Still mounted, just hidden, and still showing its own route.
    expect(page("page-1")!.textContent).toBe("page-1:2");

    await go("/page/1");
    expect(page("page-1")!.textContent).toBe("page-1:2");
    expect(live.has("page-1")).toBe(true);
    expect(live.has("other")).toBe(false);
  });

  it("keeps two tabs of the same route apart", async () => {
    await act(async () => page("page-1")!.click());
    await go("/page/2");
    expect(page("page-2")!.textContent).toBe("page-2:0");
    // The hidden tab did not turn into the new route.
    expect(page("page-1")!.textContent).toBe("page-1:1");

    await act(async () => page("page-2")!.click());
    await act(async () => page("page-2")!.click());
    await go("/page/1");
    expect(page("page-1")!.textContent).toBe("page-1:1");
    expect(page("page-2")!.textContent).toBe("page-2:2");
  });
});

describe("nextAlive", () => {
  it("evicts the least recently used tab and keeps DOM order", () => {
    const used = new Map<string, number>();
    const open = new Set(["a", "b", "c", "d"]);
    let alive: string[] = [];
    alive = nextAlive(alive, used, "a", open, 1, 3);
    alive = nextAlive(alive, used, "b", open, 2, 3);
    alive = nextAlive(alive, used, "c", open, 3, 3);
    alive = nextAlive(alive, used, "a", open, 4, 3);
    alive = nextAlive(alive, used, "d", open, 5, 3);
    expect(alive).toEqual(["a", "c", "d"]);
  });

  it("drops closed tabs but never the shown one", () => {
    const used = new Map<string, number>();
    const alive = nextAlive(["a", "b"], used, "c", new Set(["a"]), 1);
    expect(alive).toEqual(["a", "c"]);
  });
});
