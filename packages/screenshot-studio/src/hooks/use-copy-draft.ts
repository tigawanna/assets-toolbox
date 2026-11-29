import { useCallback, useEffect, useRef, useState } from "react";

import type { StudioNode } from "@/lib/studio";

export const COPY_COMMIT_DELAY = 160;

export type CopyPatchHandler = (
  id: string,
  patch: Record<string, unknown>,
  label: string,
  kind?: "edit" | "transform",
) => void;

/**
 * Node text is persisted through an async event log. Keep the textarea's value
 * local while the user is typing so a late snapshot merge cannot restore text
 * they just deleted, and coalesce keystrokes into one commit so typing does not
 * rewrite the whole project on every key.
 */
export function useCopyDraft(node: StudioNode | null, onPatch: CopyPatchHandler) {
  const externalText = node?.type === "text" ? node.text : "";
  const [draft, setDraft] = useState(externalText);
  const draftRef = useRef(externalText);
  const nodeIdRef = useRef(node?.id ?? null);
  const lastSentRef = useRef(externalText);
  const userOwnsRef = useRef(false);
  const focusedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const id = nodeIdRef.current;
    if (id === null || draftRef.current === lastSentRef.current) return;
    lastSentRef.current = draftRef.current;
    onPatchRef.current(id, { text: draftRef.current }, "Edit copy");
  }, []);

  // Switching nodes commits the draft that belonged to the previous node.
  useEffect(() => {
    const id = node?.type === "text" ? node.id : null;
    if (id === nodeIdRef.current) return;
    flush();
    nodeIdRef.current = id;
    userOwnsRef.current = false;
    focusedRef.current = false;
    const next = node?.type === "text" ? node.text : "";
    draftRef.current = next;
    lastSentRef.current = next;
    setDraft(next);
  }, [flush, node?.id, node?.type, node?.type === "text" ? node.text : ""]);

  useEffect(() => {
    if (node?.type !== "text") return;
    if (userOwnsRef.current) {
      // Only release the draft once the live projection catches up with it.
      if (!focusedRef.current && node.text === draftRef.current) userOwnsRef.current = false;
      return;
    }
    if (node.text === draftRef.current) return;
    draftRef.current = node.text;
    lastSentRef.current = node.text;
    setDraft(node.text);
  }, [node?.type, node?.type === "text" ? node.text : ""]);

  useEffect(() => () => flush(), [flush]);

  const onChange = useCallback(
    (value: string) => {
      userOwnsRef.current = true;
      draftRef.current = value;
      setDraft(value);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, COPY_COMMIT_DELAY);
    },
    [flush],
  );

  const onFocus = useCallback(() => {
    focusedRef.current = true;
  }, []);

  const onBlur = useCallback(() => {
    focusedRef.current = false;
    flush();
  }, [flush]);

  return { draft, onChange, onFocus, onBlur };
}
