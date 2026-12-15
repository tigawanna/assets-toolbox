import { Activity, useMemo, useRef, type ReactNode } from "react";
import {
  RouterContextProvider,
  useRouter,
  useRouterState,
  type AnyRouter,
} from "@tanstack/react-router";

import { tabKey } from "../../lib/tabs";

/**
 * Keeps the most recently used tabs mounted, each inside React's <Activity>.
 *
 * Only the visible tab runs: a hidden tab keeps its state (scroll, editor
 * selection, canvas) but React unmounts its effects, so it holds no
 * subscriptions, timers or listeners and does no background work. Tabs past
 * MAX_ALIVE are unmounted as before and start fresh when reopened.
 *
 * TanStack Router only renders the current location. A hidden tab would
 * otherwise re-render as whatever route is now current, so each tab reads the
 * router through a proxy whose stores stop updating while the tab is not the
 * one on screen (see freezeRouter).
 */
export const MAX_ALIVE = 5;

/**
 * The tab the router is showing. It follows the committed matches, not the
 * location: the location moves as soon as a navigation starts, while the old
 * route is still on screen, and the matches only switch when the new route
 * renders.
 */
export function shownTabKey(router: AnyRouter): string | null {
  return leafTabKey(router.stores.matches.get() as { pathname: string }[]);
}

function leafTabKey(matches: readonly { pathname: string }[]): string | null {
  const leaf = matches[matches.length - 1];
  return leaf ? tabKey(leaf.pathname) : null;
}

/** Updates the keep-alive list for `current`, evicting the least recently used. */
export function nextAlive(
  alive: readonly string[],
  lastUsed: Map<string, number>,
  current: string,
  openKeys: ReadonlySet<string>,
  tick: number,
  max = MAX_ALIVE,
): string[] {
  lastUsed.set(current, tick);
  // Keep the DOM order stable: moving a mounted pane would reload its iframes.
  let next = alive.filter((key) => key === current || openKeys.has(key));
  if (!next.includes(current)) next = [...next, current];
  while (next.length > max) {
    let oldest = next[0]!;
    for (const key of next) {
      if ((lastUsed.get(key) ?? 0) < (lastUsed.get(oldest) ?? 0)) oldest = key;
    }
    next = next.filter((key) => key !== oldest);
  }
  for (const key of lastUsed.keys()) if (!next.includes(key)) lastUsed.delete(key);
  return next;
}

export function KeepAliveTabs({
  children,
  openKeys,
}: {
  children: ReactNode;
  openKeys: ReadonlySet<string>;
}) {
  const current = useRouterState({ select: (state) => leafTabKey(state.matches) }) ?? "/";

  const aliveRef = useRef<string[]>([]);
  const lastUsedRef = useRef(new Map<string, number>());
  const tickRef = useRef(0);
  const previousRef = useRef<string | null>(null);
  if (previousRef.current !== current) {
    previousRef.current = current;
    tickRef.current += 1;
  }
  aliveRef.current = nextAlive(
    aliveRef.current,
    lastUsedRef.current,
    current,
    openKeys,
    tickRef.current,
  );

  return (
    <>
      {aliveRef.current.map((key) => (
        <Activity key={key} mode={key === current ? "visible" : "hidden"}>
          <TabRouter tabKey={key}>{children}</TabRouter>
        </Activity>
      ))}
    </>
  );
}

function TabRouter({ tabKey: key, children }: { tabKey: string; children: ReactNode }) {
  const router = useRouter();
  const scoped = useMemo(
    () => freezeRouter(router, () => shownTabKey(router) === key),
    [router, key],
  );
  return <RouterContextProvider router={scoped}>{children}</RouterContextProvider>;
}

type Readable = { get: () => unknown };

const UNSEEN = Symbol("unseen");

/** A store that reads through while `isLive()` and repeats its last value otherwise. */
function freezeStore<T extends Readable>(store: T, isLive: () => boolean): T {
  let last: unknown = UNSEEN;
  const get = () => {
    if (isLive() || last === UNSEEN) last = store.get();
    return last;
  };
  return new Proxy(store, {
    get(target, prop) {
      if (prop === "get") return get;
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/**
 * A view of `router` whose state stores freeze while `isLive()` is false.
 * Everything else (navigate, options, history) is the real router.
 */
export function freezeRouter(router: AnyRouter, isLive: () => boolean): AnyRouter {
  const stores = router.stores as unknown as Record<PropertyKey, unknown> & {
    getMatchStore: (routeId: string) => Readable;
    byRoute: Map<string, Readable>;
  };
  const frozen = new Map<PropertyKey, unknown>();
  const matchStores = new Map<string, Readable>();
  const matchStore = (routeId: string) => {
    let store = matchStores.get(routeId);
    if (!store) {
      store = freezeStore(stores.getMatchStore(routeId), isLive);
      matchStores.set(routeId, store);
    }
    return store;
  };
  const byRoute = new Proxy(stores.byRoute, {
    get(target, prop) {
      if (prop === "get")
        return (routeId: string) => (target.has(routeId) ? matchStore(routeId) : undefined);
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const storesView = new Proxy(stores, {
    get(target, prop) {
      if (prop === "getMatchStore") return matchStore;
      if (prop === "byRoute") return byRoute;
      if (frozen.has(prop)) return frozen.get(prop);
      const value = Reflect.get(target, prop, target);
      if (value && typeof value === "object" && typeof (value as Readable).get === "function") {
        const store = freezeStore(value as Readable, isLive);
        frozen.set(prop, store);
        return store;
      }
      if (typeof value === "function") {
        const bound = value.bind(target);
        frozen.set(prop, bound);
        return bound;
      }
      return value;
    },
  });
  // Methods are bound once so their identity is stable across renders.
  const bound = new Map<PropertyKey, unknown>();
  return new Proxy(router, {
    get(target, prop) {
      if (prop === "stores") return storesView;
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      if (!bound.has(prop)) bound.set(prop, value.bind(target));
      return bound.get(prop);
    },
  });
}
