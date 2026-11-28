import { createContext, useContext, type ElementType, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

export interface StudioPortalContextValue {
  embedded: boolean;
  container?: Element | null;
}

const StudioPortalContext = createContext<StudioPortalContextValue>({ embedded: false });

export function StudioPortalProvider({
  embedded,
  container,
  children,
}: StudioPortalContextValue & { children: ReactNode }) {
  return (
    <StudioPortalContext.Provider value={{ embedded, container }}>
      {children}
    </StudioPortalContext.Provider>
  );
}

export function useStudioPortal(): StudioPortalContextValue {
  return useContext(StudioPortalContext);
}

export function studioPortalClass(_embedded: boolean, className?: string): string {
  return cn("screenshot-studio-portal", className);
}

/** Body-mounted previews stay inside the Studio token/theme boundary. */
export function StudioPortal({ children }: { children: ReactNode }) {
  const { container, embedded } = useStudioPortal();
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className={studioPortalClass(embedded)}
      data-studio-theme={embedded ? "host" : "standalone"}
    >
      {children}
    </div>,
    container ?? document.body,
  );
}

export function StudioPortalContainer({
  children,
  as: Component = "div",
  className,
}: {
  children: ReactNode;
  as?: ElementType;
  className?: string;
}) {
  const { embedded } = useStudioPortal();
  return (
    <Component
      className={studioPortalClass(embedded, className)}
      data-studio-theme={embedded ? "host" : "standalone"}
    >
      {children}
    </Component>
  );
}
