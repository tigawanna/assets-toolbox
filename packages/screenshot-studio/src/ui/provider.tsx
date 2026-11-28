import { createContext, useContext, type ReactNode } from "react";

import type { StudioCollections } from "@/ui/collections";
import type { StudioMutations } from "@/ui/mutations";

export interface StudioRuntimeValue {
  collections: StudioCollections;
  mutations: StudioMutations;
}

const StudioRuntimeContext = createContext<StudioRuntimeValue | null>(null);

export function StudioRuntimeProvider({
  value,
  children,
}: {
  value: StudioRuntimeValue;
  children: ReactNode;
}) {
  return <StudioRuntimeContext.Provider value={value}>{children}</StudioRuntimeContext.Provider>;
}

export function useStudioRuntime(): StudioRuntimeValue {
  const runtime = useContext(StudioRuntimeContext);
  if (runtime === null) throw new Error("StudioRuntimeProvider is required");
  return runtime;
}
