import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import type { DesktopFlush, DesktopModule } from "./desktop";

interface FlushRegistry {
  register: (module: DesktopModule, flush: DesktopFlush | null, projectId?: string) => void;
  flushAll: () => Promise<boolean>;
}

const FlushContext = createContext<FlushRegistry | null>(null);

/** Project-scoped registrations cannot be overwritten by another project's mount. */
export const flushKey = (module: DesktopModule, projectId?: string) =>
  projectId ? `${module}:${projectId}` : module;

export function DesktopFlushProvider({ children }: { children: ReactNode }) {
  const modules = useRef(new Map<string, DesktopFlush>());

  const register = useCallback(
    (module: DesktopModule, flush: DesktopFlush | null, projectId?: string) => {
      const key = flushKey(module, projectId);
      if (flush) modules.current.set(key, flush);
      else modules.current.delete(key);
    },
    [],
  );

  const flushAll = useCallback(async () => {
    const results = await Promise.all(
      [...modules.current.values()].map(async (flush) => {
        try {
          return await flush();
        } catch {
          return false;
        }
      }),
    );
    return results.every(Boolean);
  }, []);

  const value = useMemo(() => ({ register, flushAll }), [flushAll, register]);
  return <FlushContext.Provider value={value}>{children}</FlushContext.Provider>;
}

export function useDesktopFlush(
  module: DesktopModule,
  flush: DesktopFlush | null,
  projectId?: string,
) {
  const { register } = useFlushRegistry(projectId);
  useEffect(() => {
    register(module, flush);
    return () => register(module, null);
  }, [flush, module, register]);
}

export function useFlushRegistry(projectId?: string): FlushRegistry {
  const registry = useContext(FlushContext);
  const scoped = useMemo(() => {
    if (!registry || !projectId) return registry;
    return {
      register: (module: DesktopModule, flush: DesktopFlush | null) =>
        registry.register(module, flush, projectId),
      flushAll: registry.flushAll,
    };
  }, [projectId, registry]);
  if (!scoped) throw new Error("DesktopFlushProvider is missing");
  return scoped;
}
