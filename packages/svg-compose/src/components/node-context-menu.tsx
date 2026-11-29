import { useEffect, type CSSProperties } from "react";

import { CopyIcon, TrashIcon } from "./icons";

export type NodeContextMenuProps = {
  x: number;
  y: number;
  label: string;
  locked: boolean;
  hidden: boolean;
  onClose: () => void;
  onDuplicate: () => void;
  onToggleLock: () => void;
  onToggleVisibility: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onDelete: () => void;
};

/** Canvas context menu for a document item, styled like the Layers menu. */
export function NodeContextMenu({
  x,
  y,
  label,
  locked,
  hidden,
  onClose,
  onDuplicate,
  onToggleLock,
  onToggleVisibility,
  onBringToFront,
  onSendToBack,
  onDelete,
}: NodeContextMenuProps) {
  useEffect(() => {
    const closeOnClick = () => onClose();
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("click", closeOnClick);
    window.addEventListener("keydown", closeOnKey);
    return () => {
      window.removeEventListener("click", closeOnClick);
      window.removeEventListener("keydown", closeOnKey);
    };
  }, [onClose]);

  const run = (action: () => void) => () => {
    action();
    onClose();
  };

  // Keep the whole menu inside the window, including near the bottom edge.
  const left = Math.max(8, Math.min(x, window.innerWidth - 216));
  const top = Math.max(8, Math.min(y, window.innerHeight - 256));
  const position = { "--menu-x": `${left}px`, "--menu-y": `${top}px` } as CSSProperties;

  return (
    <div
      className="node-context-menu"
      style={position}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="node-context-title" title={label}>
        {label}
      </div>
      <button disabled={locked} onClick={run(onDuplicate)}>
        <CopyIcon />
        Duplicate
        <kbd>⌘D</kbd>
      </button>
      <button onClick={run(onToggleLock)}>{locked ? "Unlock" : "Lock"}</button>
      <button disabled={locked} onClick={run(onToggleVisibility)}>
        {hidden ? "Show" : "Hide"}
      </button>
      <button disabled={locked} onClick={run(onBringToFront)}>
        Bring to front
      </button>
      <button disabled={locked} onClick={run(onSendToBack)}>
        Send to back
      </button>
      <div className="node-context-separator" />
      <button className="node-context-danger" disabled={locked} onClick={run(onDelete)}>
        <TrashIcon />
        Delete
      </button>
    </div>
  );
}
