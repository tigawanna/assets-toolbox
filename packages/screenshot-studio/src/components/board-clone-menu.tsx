import { Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { CloneFormat } from "@/lib/store-rules";
import type { StoreName } from "@/lib/studio";

const FORMAT_ITEMS: { format: CloneFormat; title: string; detail: string }[] = [
  {
    format: "tablet",
    title: "Clone for tablet",
    detail: "Play 7-inch and 10-inch size, tablet frames",
  },
  {
    format: "chromebook",
    title: "Clone for Chromebook",
    detail: "Play desktop size, laptop frames",
  },
];

export function BoardCloneMenu({
  disabled,
  align = "right",
  onDuplicate,
  onCloneStore,
  onCloneFormat,
}: {
  disabled?: boolean;
  align?: "left" | "right";
  onDuplicate: () => void;
  onCloneStore: (store: StoreName) => void;
  /** Large-screen copies for Google Play. Left out where the whole board is cloned. */
  onCloneFormat?: (format: CloneFormat) => void;
}) {
  const [open, setOpen] = useState(false);

  function run(work: () => void) {
    setOpen(false);
    work();
  }

  return (
    // In a portal, because the studio toolbar scrolls sideways and would cut the menu off.
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          disabled={disabled}
          aria-haspopup="menu"
          data-testid="clone-board"
          title="Duplicate this strip, or clone it for another store or screen size"
        >
          <Copy />
          Clone
        </Button>
      </PopoverTrigger>
      <PopoverContent role="menu" align={align === "left" ? "start" : "end"} className="w-60 p-1">
        <button
          type="button"
          role="menuitem"
          className="flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent"
          onClick={() => run(onDuplicate)}
        >
          Duplicate
          <span className="text-xs text-muted-foreground">Same size, stacked under this strip</span>
        </button>
        <button
          type="button"
          role="menuitem"
          data-testid="clone-apple"
          className="flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent"
          onClick={() => run(() => onCloneStore("app-store"))}
        >
          Clone for Apple
          <span className="text-xs text-muted-foreground">
            App Store 6.9" frames and iPhone / iPad
          </span>
        </button>
        <button
          type="button"
          role="menuitem"
          data-testid="clone-android"
          className="flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent"
          onClick={() => run(() => onCloneStore("play"))}
        >
          Clone for Android
          <span className="text-xs text-muted-foreground">
            Play listing size and Android frames
          </span>
        </button>
        {onCloneFormat === undefined
          ? null
          : FORMAT_ITEMS.map((item) => (
              <button
                key={item.format}
                type="button"
                role="menuitem"
                data-testid={`clone-${item.format}`}
                className="flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent"
                onClick={() => run(() => onCloneFormat(item.format))}
              >
                {item.title}
                <span className="text-xs text-muted-foreground">{item.detail}</span>
              </button>
            ))}
      </PopoverContent>
    </Popover>
  );
}
