import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useDesktopFlush } from "../flush";
import { DocumentConflictError, getProjectClient } from "./client";
import { mergeOutsideEdit, sameData, subscribeToDocument } from "./live-document";
import type { ProjectId, ProjectSummary, ToolId } from "./types";

interface ProjectScope {
  projectId: ProjectId;
  project: ProjectSummary | null;
  refresh: () => Promise<void>;
}

const ProjectContext = createContext<ProjectScope | null>(null);

export function ProjectProvider({
  projectId,
  children,
}: {
  projectId: ProjectId;
  children: ReactNode;
}) {
  const [project, setProject] = useState<ProjectSummary | null>(null);

  const refresh = useCallback(async () => {
    const projects = await getProjectClient().listProjects();
    setProject(projects.find((item) => item.id === projectId) ?? null);
  }, [projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <ProjectContext.Provider value={{ projectId, project, refresh }}>
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject(): ProjectScope {
  const scope = useContext(ProjectContext);
  if (!scope) throw new Error("ProjectProvider is missing");
  return scope;
}

/** Merge saved document state over defaults, ignoring missing/undefined fields. */
export function mergeDocumentDefaults<T extends object>(
  defaults: T,
  ...sources: Array<Partial<T> | undefined>
): T {
  const merged: Record<string, unknown> = { ...(defaults as Record<string, unknown>) };
  for (const source of sources) {
    if (!source) continue;
    for (const [key, value] of Object.entries(source)) {
      if (value !== undefined) merged[key] = value;
    }
  }
  return merged as T;
}

const SAVE_DELAY_MS = 600;
const MAX_MERGES = 5;

/**
 * Loads and autosaves one tool document inside the active project, and follows
 * changes made outside the page.
 *
 * `revision` grows each time the data is replaced from storage: on load, and
 * when an agent edits the document. Pages that copy the data into their own
 * state copy it again when `revision` changes. Edits still unsaved at that
 * moment are kept, field by field.
 *
 * `page` is only needed by a page that edits another tool's document.
 */
export function useProjectDocument<T>(tool: ToolId, fallback: T, page: ToolId = tool) {
  const { projectId } = useProject();
  const [data, setData] = useState<T>(fallback);
  const [ready, setReady] = useState(false);
  const [revision, setRevision] = useState(0);
  const latest = useRef<T>(fallback);
  /** What storage holds, as far as this page knows: the base for merges. */
  const stored = useRef<{ data: T; updatedAt: string }>({ data: fallback, updatedAt: "" });
  const loaded = useRef(false);
  const dirty = useRef(false);
  const timer = useRef<number | null>(null);
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;

  /** Take a version from storage. Returns false if this page already had it. */
  const takeStored = useCallback((next: T, updatedAt: string): boolean => {
    const merged = dirty.current
      ? mergeOutsideEdit(stored.current.data, latest.current, next)
      : next;
    stored.current = { data: next, updatedAt };
    if (sameData(merged, next)) dirty.current = false;
    if (sameData(merged, latest.current)) return false;
    latest.current = merged;
    setData(merged);
    return true;
  }, []);

  const saveNow = useCallback((): Promise<boolean> => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const run = async (): Promise<boolean> => {
      for (let attempt = 0; attempt < MAX_MERGES; attempt += 1) {
        if (!dirty.current || !loaded.current) return true;
        const value = latest.current;
        try {
          const record = await getProjectClient().saveDocument(projectId, tool, value, {
            page,
            base: stored.current.updatedAt || undefined,
          });
          stored.current = { data: value, updatedAt: record?.updatedAt ?? "" };
          // Typing went on during the save: its own timer saves the rest.
          if (latest.current === value) dirty.current = false;
          return true;
        } catch (cause) {
          if (!(cause instanceof DocumentConflictError)) return false;
          try {
            const newer = await getProjectClient().getDocument<T>(projectId, tool);
            if (!newer) return false;
            if (takeStored(newer.data, newer.updatedAt)) setRevision((count) => count + 1);
          } catch {
            return false;
          }
        }
      }
      return false;
    };
    // One save at a time, so each one builds on the version before it.
    saving.current = saving.current.then(run, run);
    return saving.current;
  }, [page, projectId, takeStored, tool]);

  useEffect(() => {
    let active = true;
    let stopWatching = () => {};
    loaded.current = false;
    setReady(false);
    const start = (value: T, updatedAt: string) => {
      if (!active) return;
      if (dirty.current) {
        // The save made when this page was last hidden did not go through.
        takeStored(value, updatedAt);
      } else {
        latest.current = value;
        stored.current = { data: value, updatedAt };
        setData(value);
      }
      loaded.current = true;
      setRevision((count) => count + 1);
      setReady(true);
      stopWatching = subscribeToDocument(projectId, page, () => {
        void saving.current
          .then(() => getProjectClient().getDocument<T>(projectId, tool))
          .then((document) => {
            if (!active || !document || document.updatedAt === stored.current.updatedAt) return;
            if (takeStored(document.data, document.updatedAt)) setRevision((count) => count + 1);
          })
          .catch(() => {
            // The next change, or the next save, brings the page up to date.
          });
      });
    };
    // A page that was just hidden may still be saving what it had.
    void saving.current
      .then(() => getProjectClient().getDocument<T>(projectId, tool))
      .then((document) => start(document?.data ?? fallbackRef.current, document?.updatedAt ?? ""))
      // An unknown version, so saving over a document that could not be read is
      // refused and merged instead.
      .catch(() => start(fallbackRef.current, "unread"));
    return () => {
      active = false;
      stopWatching();
      if (dirty.current) void saveNow();
    };
  }, [page, projectId, saveNow, takeStored, tool]);

  useDesktopFlush("projects", saveNow, projectId);

  useEffect(() => {
    const flushOnHide = () => {
      void saveNow();
    };
    window.addEventListener("pagehide", flushOnHide);
    return () => window.removeEventListener("pagehide", flushOnHide);
  }, [saveNow]);

  const update = useCallback(
    (next: T | ((previous: T) => T)) => {
      const previous = latest.current;
      const value = typeof next === "function" ? (next as (current: T) => T)(previous) : next;
      if (sameData(previous, value)) return;
      latest.current = value;
      dirty.current = true;
      setData(value);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void saveNow(), SAVE_DELAY_MS);
    },
    [saveNow],
  );

  return { data, update, saveNow, ready, revision };
}
