import { ChevronDown, ChevronRight, ExternalLink, Plus } from "lucide-react";
import { useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  countLabel,
  sizeLabel,
  STORE_LISTINGS,
  type PresetChoice,
  type StoreListing,
  type StoreName,
} from "@/lib/presets";
import type { NewStrip } from "@/lib/strips";

const REQUEST_URL = `https://github.com/tigawanna/assets-toolbox/issues/new?${new URLSearchParams({
  title: "Store preset: ",
  body: [
    "Store: ",
    "Device or image: ",
    "Size in pixels: ",
    "How many images it takes: ",
    "Link to the store's own rules: ",
  ].join("\n"),
  labels: "enhancement",
}).toString()}`;

type OpenUrl = (url: string) => void;

const ROW =
  "flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-xs text-foreground outline-none hover:bg-accent focus-visible:bg-accent";
const POPOVER = "no-scrollbar max-h-96 w-72 overflow-y-auto p-1";

const keyOf = (preset: PresetChoice) => `${preset.store}:${preset.id}`;

function PresetText({ preset }: { preset: PresetChoice }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate">{preset.label}</span>
        <span className="shrink-0 text-muted-foreground tabular-nums">{sizeLabel(preset)}</span>
      </span>
      <span className="block truncate text-xs text-muted-foreground">
        {countLabel(preset)}
        {preset.hint === undefined ? "" : ` · ${preset.hint}`}
      </span>
    </span>
  );
}

/** One store, closed until asked for, with its less common sizes a step further in. */
function StoreSection({
  listing,
  open,
  onToggle,
  note,
  moreOpen = false,
  children,
  actions,
}: {
  listing: StoreListing;
  open: boolean;
  onToggle: () => void;
  note: string;
  /** Starts with the less common sizes showing. */
  moreOpen?: boolean;
  children: (preset: PresetChoice) => ReactNode;
  actions?: (shown: PresetChoice[]) => ReactNode;
}) {
  const [more, setMore] = useState(moreOpen);
  const bodyId = useId();
  const extras = listing.presets.filter((preset) => preset.extra === true);
  const shown = more ? listing.presets : listing.presets.filter((preset) => preset.extra !== true);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section>
      <button
        type="button"
        className={`${ROW} py-1.5 text-sm`}
        aria-expanded={open}
        aria-controls={bodyId}
        data-testid={`store-${listing.id}`}
        onClick={onToggle}
      >
        <Chevron className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="flex-1">{listing.label}</span>
        <span className="text-xs text-muted-foreground">{note}</span>
      </button>
      {open ? (
        <div id={bodyId} className="mb-1 ml-3.5 border-l border-border pl-1.5">
          {actions?.(shown)}
          {shown.map((preset) => children(preset))}
          {extras.length === 0 ? null : (
            <button
              type="button"
              className={`${ROW} text-muted-foreground`}
              aria-expanded={more}
              data-testid={`more-${listing.id}`}
              onClick={() => setMore((current) => !current)}
            >
              {more ? "Fewer sizes" : `${extras.length} more sizes`}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}

function RequestLink({ onOpenUrl }: { onOpenUrl: OpenUrl }) {
  return (
    <a
      href={REQUEST_URL}
      target="_blank"
      rel="noreferrer"
      className={`${ROW} text-muted-foreground hover:text-foreground`}
      data-testid="request-preset"
      onClick={(event) => {
        event.preventDefault();
        onOpenUrl(REQUEST_URL);
      }}
    >
      <span className="flex-1">Store or size missing? Ask for it on GitHub</span>
      <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

/** Picks any number of store sizes and adds an empty strip for each. */
export function AddStripsMenu({
  disabled,
  onAdd,
  onOpenUrl,
}: {
  disabled?: boolean;
  onAdd: (strips: NewStrip[]) => void;
  onOpenUrl: OpenUrl;
}) {
  const [open, setOpen] = useState(false);
  const [store, setStore] = useState<StoreName | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = STORE_LISTINGS.flatMap((listing) => listing.presets).filter((preset) =>
    picked.has(keyOf(preset)),
  );

  function changeOpen(next: boolean) {
    setOpen(next);
    if (next) return;
    setPicked(new Set());
    setStore(null);
  }

  function pick(presets: PresetChoice[], on: boolean) {
    setPicked((current) => {
      const next = new Set(current);
      for (const preset of presets) {
        if (on) next.add(keyOf(preset));
        else next.delete(keyOf(preset));
      }
      return next;
    });
  }

  function add() {
    if (chosen.length === 0) return;
    onAdd(chosen.map((preset) => ({ store: preset.store, presetId: preset.id })));
    changeOpen(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    add();
  }

  function onKeyDown(event: KeyboardEvent) {
    // Not every browser submits a form on Enter in a checkbox.
    const target = event.target;
    if (event.key !== "Enter" || !(target instanceof HTMLInputElement)) return;
    event.preventDefault();
    add();
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="xs"
          disabled={disabled}
          data-testid="add-strips"
          title="Add strips in the exact sizes a store asks for"
        >
          <Plus />
          Add strips
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Add strips" className={POPOVER}>
        <form onSubmit={submit} onKeyDown={onKeyDown}>
          {STORE_LISTINGS.map((listing) => {
            const count = listing.presets.filter((preset) => picked.has(keyOf(preset))).length;
            return (
              <StoreSection
                key={listing.id}
                listing={listing}
                open={store === listing.id}
                onToggle={() => setStore(store === listing.id ? null : listing.id)}
                note={count === 0 ? `${listing.presets.length} sizes` : `${count} picked`}
                actions={(shown) => {
                  const all = shown.every((preset) => picked.has(keyOf(preset)));
                  return (
                    <label className={`${ROW} cursor-pointer text-muted-foreground`}>
                      <input
                        type="checkbox"
                        className="size-3.5 shrink-0 accent-primary"
                        checked={all}
                        onChange={() => pick(shown, !all)}
                      />
                      Select all
                    </label>
                  );
                }}
              >
                {(preset) => (
                  <label key={preset.id} className={`${ROW} cursor-pointer`}>
                    <input
                      type="checkbox"
                      className="size-3.5 shrink-0 accent-primary"
                      data-testid={`preset-${preset.id}`}
                      checked={picked.has(keyOf(preset))}
                      onChange={(event) => pick([preset], event.target.checked)}
                    />
                    <PresetText preset={preset} />
                  </label>
                )}
              </StoreSection>
            );
          })}
          <div className="sticky -bottom-1 mt-1 grid gap-1 border-t border-border bg-popover pt-1 pb-1">
            <RequestLink onOpenUrl={onOpenUrl} />
            <Button type="submit" size="sm" disabled={chosen.length === 0}>
              {chosen.length < 2 ? "Add strip" : `Add ${chosen.length} strips`}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** Shows the size of the selected strip and changes it. */
export function StripSizeMenu({
  current,
  onPick,
  onOpenUrl,
}: {
  current: PresetChoice;
  onPick: (preset: PresetChoice) => void;
  onOpenUrl: OpenUrl;
}) {
  const [open, setOpen] = useState(false);
  const [store, setStore] = useState<StoreName | null>(current.store);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setStore(current.store);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="xs"
          className="font-normal"
          data-testid="strip-size"
          aria-label={`Strip size: ${current.label}, ${sizeLabel(current)}`}
          title={`${sizeLabel(current)}. Change the size of this strip`}
        >
          {current.label}
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Strip size" className={POPOVER}>
        {STORE_LISTINGS.map((listing) => (
          <StoreSection
            key={listing.id}
            listing={listing}
            open={store === listing.id}
            onToggle={() => setStore(store === listing.id ? null : listing.id)}
            note={`${listing.presets.length} sizes`}
            moreOpen={listing.id === current.store && current.extra === true}
          >
            {(preset) => {
              const active = keyOf(preset) === keyOf(current);
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`${ROW} ${active ? "bg-accent" : ""}`}
                  aria-pressed={active}
                  data-testid={`size-${preset.id}`}
                  onClick={() => {
                    setOpen(false);
                    if (!active) onPick(preset);
                  }}
                >
                  <PresetText preset={preset} />
                </button>
              );
            }}
          </StoreSection>
        ))}
        <div className="mt-1 border-t border-border pt-1">
          <RequestLink onOpenUrl={onOpenUrl} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
