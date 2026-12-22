import { useEffect, useId, useRef, type JSX } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import "./preview-gallery.css";
import "./text-preview.css";

export interface TextPreviewDialogProps {
  title: string;
  text: string;
  /** True when the file was larger than the viewer shows. */
  truncated?: boolean;
  onClose: () => void;
}

/** A plain, read-only viewer for text files: no highlighting or rendering. */
export function TextPreviewDialog(props: TextPreviewDialogProps): JSX.Element {
  const { title, text, truncated, onClose } = props;
  const headingId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const closeHandlerRef = useRef(onClose);
  closeHandlerRef.current = onClose;

  useEffect(() => {
    closeButtonRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeHandlerRef.current();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, []);

  return createPortal(
    <div
      className="preview-gallery-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="preview-gallery-dialog text-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
      >
        <header className="preview-gallery-header">
          <div className="preview-gallery-heading">
            <div className="preview-gallery-heading-top">
              <span className="preview-gallery-eyebrow">Preview</span>
              {truncated ? (
                <span className="preview-gallery-count">Showing the first 512 KB</span>
              ) : null}
            </div>
            <strong id={headingId} className="preview-gallery-title">
              {title}
            </strong>
          </div>
          <div className="preview-gallery-actions">
            <button
              ref={closeButtonRef}
              type="button"
              className="preview-gallery-icon-button"
              aria-label="Close preview"
              title="Close (Esc)"
              onClick={onClose}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </header>
        <pre className="text-preview-body" tabIndex={0}>
          {text}
        </pre>
      </div>
    </div>,
    document.body,
  );
}
