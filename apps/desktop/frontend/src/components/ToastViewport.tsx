import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Eye, FolderOpen, X } from "lucide-react";

import { subscribeToToasts, type NoticeToast, type SavedToast, type Toast } from "../lib/toast";
import { OpenProjectFolder } from "../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/app/app";
import "./toast.css";

const TOAST_DURATION = 8000;

export function ToastViewport() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [failedOpen, setFailedOpen] = useState<number[]>([]);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
    setFailedOpen((current) => current.filter((item) => item !== id));
  }, []);

  useEffect(() => {
    return subscribeToToasts((toast) => {
      setToasts((current) => {
        // A repeated notice replaces the one before it instead of stacking up.
        const others = current.filter(
          (item) => item.kind !== "notice" || item.title !== toast.title,
        );
        return [...others.slice(-2), toast];
      });
      timers.current.set(
        toast.id,
        window.setTimeout(() => dismiss(toast.id), TOAST_DURATION),
      );
    });
  }, [dismiss]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const openFolder = useCallback(async (toast: SavedToast) => {
    try {
      await OpenProjectFolder(toast.path);
    } catch {
      setFailedOpen((current) => [...current, toast.id]);
    }
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="toast-viewport" aria-label="Notifications">
      {toasts.map((toast) => (
        <div className="toast" key={toast.id} role="status" aria-live="polite">
          <span className="toast-icon" aria-hidden="true">
            {toast.kind === "notice" ? <Eye /> : <Check />}
          </span>
          <div className="toast-content">
            <strong className="toast-title">{toast.title}</strong>
            {toast.kind === "notice" ? (
              <span className="toast-detail">{toast.detail}</span>
            ) : (
              <span className="toast-path" title={toast.path}>
                {toast.path}
              </span>
            )}
            {failedOpen.includes(toast.id) ? (
              <span className="toast-error">Could not open this folder.</span>
            ) : null}
          </div>
          {toast.kind === "notice" ? (
            <NoticeAction toast={toast} onDone={() => dismiss(toast.id)} />
          ) : (
            <button
              type="button"
              className="toast-action"
              onClick={() => void openFolder(toast)}
              aria-label={`Open folder ${toast.path}`}
            >
              <FolderOpen aria-hidden="true" />
              <span>Open folder</span>
            </button>
          )}
          <button
            type="button"
            className="toast-dismiss"
            onClick={() => dismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            <X aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

function NoticeAction({ toast, onDone }: { toast: NoticeToast; onDone: () => void }) {
  const { action } = toast;
  if (action === undefined) return null;
  return (
    <button
      type="button"
      className="toast-action"
      onClick={() => {
        action.run();
        onDone();
      }}
    >
      {action.label}
    </button>
  );
}
