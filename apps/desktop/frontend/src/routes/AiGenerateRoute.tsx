import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { sanitizeSvgMarkup } from "@tigawanna/svg-compose/ui";
import {
  ArrowUp,
  Check,
  ChevronDown,
  ExternalLink,
  ImagePlus,
  KeyRound,
  LoaderCircle,
  RotateCcw,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Square,
  TriangleAlert,
  X,
} from "lucide-react";
import { Dialog } from "radix-ui";

import { PackageIcon } from "../components/PackageIcon";
import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { openExternal } from "../lib/github";
import { pickProjectFiles } from "../lib/project-files";
import { queueComposeImport } from "../lib/ai/handoff";
import { listSavedKeys, removeKey, saveKey, type SavedKeys } from "../lib/ai/keys";
import {
  AI_PROVIDERS,
  describeAiError,
  findModel,
  findProvider,
  generateWithProvider,
  type AiModel,
  type AiProvider,
  type AiProviderId,
  type GeneratedFile,
  type ReferenceImage,
} from "../lib/ai/providers";
import { useProjectAssets } from "../lib/projects/assets";
import { getProjectClient } from "../lib/projects/client";
import { useProject } from "../lib/projects/context";
import type { AssetRecord } from "../lib/projects/types";
import "./ai-generate.css";

const CHOICE_KEY = "assets-toolbox-ai-choice";
const MAX_PROMPT_TAG = 400;
const MAX_INPUT_HEIGHT = 220;
const MAX_REFERENCES = 6;
/** Per file. The Go proxy compresses whatever is over the provider's 20 MB cap. */
const MAX_REFERENCE_BYTES = 40 * 1024 * 1024;
/** What every provider reads natively; anything else is rasterized to PNG first. */
const NATIVE_REFERENCE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const RASTER_SIDE = 1024;

/** Rotated through the empty composer, and offered as one-click starters. */
const STARTERS = [
  "A flat rocket icon, two colours, rounded shapes, transparent background",
  "Minimal leaf logo mark, single stroke weight, deep green",
  "Isometric toolbox app icon, warm terracotta palette, soft shadows",
  "Friendly ghost mascot sticker, thick outline, pastel fill",
];

interface Reference extends ReferenceImage {
  id: string;
  name: string;
  /** Object URL for the thumbnail; revoked when the reference is dropped. */
  url: string;
}

interface Choice {
  provider: AiProviderId;
  models: Partial<Record<AiProviderId, string>>;
}

function loadChoice(): Choice {
  try {
    const saved = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? "null") as Choice | null;
    if (saved && findProvider(saved.provider))
      return { provider: saved.provider, models: saved.models ?? {} };
  } catch {
    // Fall through to the default.
  }
  return { provider: "gemini", models: {} };
}

function tagValue(asset: AssetRecord, name: string): string | undefined {
  const prefix = `${name}:`;
  return asset.tags.find((tag) => tag.startsWith(prefix))?.slice(prefix.length);
}

function base64ToFile(file: GeneratedFile): File {
  const binary = atob(file.base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new File([bytes], file.name, { type: file.mime });
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToUtf8(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new TextDecoder().decode(bytes);
}

function readBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? (reader.result.split(",", 2)[1] ?? "") : "");
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file"));
    reader.readAsDataURL(blob);
  });
}

/** Draw SVG, GIF, AVIF, ICO and the like onto a canvas so every provider can read them. */
async function rasterize(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    let width = image.naturalWidth || RASTER_SIDE;
    let height = image.naturalHeight || RASTER_SIDE;
    // Vector art has no real pixel size: draw it large enough to read.
    const scale = file.type === "image/svg+xml" ? RASTER_SIDE / Math.max(width, height) : 1;
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")?.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not convert the image"))),
        "image/png",
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function toReference(file: File): Promise<Reference> {
  const blob = NATIVE_REFERENCE_TYPES.has(file.type) ? file : await rasterize(file);
  return {
    id: crypto.randomUUID(),
    name: file.name,
    mime: blob.type || "image/png",
    base64: await readBase64(blob),
    url: URL.createObjectURL(blob),
  };
}

/** Model SVG is untrusted: store only what an Icon Compose import would keep. */
function cleanFile(file: GeneratedFile): GeneratedFile {
  if (file.mime !== "image/svg+xml") return file;
  return { ...file, base64: utf8ToBase64(sanitizeSvgMarkup(base64ToUtf8(file.base64))) };
}

export function AiGenerateRoute() {
  const navigate = useNavigate();
  const { projectId } = useProject();
  const { returnTo } = useSearch({ strict: false }) as { returnTo?: string };
  const returnToCompose = returnTo === "compose";
  const { assets, preview, reload } = useProjectAssets();

  const [keys, setKeys] = useState<SavedKeys | null>(null);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice>(loadChoice);
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [references, setReferences] = useState<Reference[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const refreshKeys = useCallback(async () => {
    try {
      const saved = await listSavedKeys();
      setKeys(saved);
      setKeysError(null);
      return saved;
    } catch {
      setKeysError("AI Generate needs the desktop app: keys are kept by its Go backend.");
      return null;
    }
  }, []);

  const referencesRef = useRef(references);
  referencesRef.current = references;
  useEffect(
    () => () => {
      for (const reference of referencesRef.current) URL.revokeObjectURL(reference.url);
    },
    [],
  );

  const addReferences = useCallback(async (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (!images.length) return;
    const tooBig = images.filter((file) => file.size > MAX_REFERENCE_BYTES);
    const room = MAX_REFERENCES - referencesRef.current.length;
    const accepted = images.filter((file) => file.size <= MAX_REFERENCE_BYTES).slice(0, room);
    const notes: string[] = [];
    if (tooBig.length)
      notes.push(`${tooBig.map((file) => file.name).join(", ")} is over 40 MB and was skipped.`);
    if (images.length - tooBig.length > accepted.length)
      notes.push(`Up to ${MAX_REFERENCES} reference images per prompt.`);
    try {
      const added = await Promise.all(accepted.map(toReference));
      setReferences((current) => [...current, ...added].slice(0, MAX_REFERENCES));
    } catch (cause) {
      notes.push(cause instanceof Error ? cause.message : "Could not read that image.");
    }
    if (notes.length) setError(notes.join(" "));
  }, []);

  const removeReference = useCallback((id: string) => {
    setReferences((current) => {
      const gone = current.find((reference) => reference.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return current.filter((reference) => reference.id !== id);
    });
  }, []);

  const clearReferences = useCallback(() => {
    setReferences((current) => {
      for (const reference of current) URL.revokeObjectURL(reference.url);
      return [];
    });
  }, []);

  useEffect(() => {
    void refreshKeys().then((saved) => {
      if (saved && !saved.gemini && !saved.openrouter) setSettingsOpen(true);
    });
    return () => abortRef.current?.abort();
  }, [refreshKeys]);

  const availableProviders = AI_PROVIDERS.filter((provider) => keys?.[provider.id]);
  const provider =
    availableProviders.find((item) => item.id === choice.provider) ?? availableProviders[0];
  const modelId = provider ? (choice.models[provider.id] ?? provider.models[0]!.id) : "";
  const model = provider ? (findModel(provider.id, modelId) ?? provider.models[0]) : undefined;
  const ready = Boolean(provider && model);

  const updateChoice = useCallback((next: Choice) => {
    setChoice(next);
    try {
      localStorage.setItem(CHOICE_KEY, JSON.stringify(next));
    } catch {
      // Remembering the choice is a convenience only.
    }
  }, []);

  const generated = useMemo(
    () =>
      assets
        .filter((asset) => asset.origin?.tool === "ai")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [assets],
  );

  const focusInput = useCallback(() => {
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }, []);

  const run = useCallback(
    async (
      providerId: AiProviderId,
      runModel: string,
      text: string,
      images: readonly ReferenceImage[] = [],
    ) => {
      const trimmed = text.trim();
      if (!trimmed || running) return;
      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      setError(null);
      setStatus(null);
      try {
        const files = (
          await generateWithProvider({
            provider: providerId,
            model: runModel,
            prompt: trimmed,
            images: images.map(({ mime, base64 }) => ({ mime, base64 })),
            signal: controller.signal,
          })
        ).map(cleanFile);
        if (!files.length) throw new Error("The model answered without an image. Try rewording.");
        const tags = [
          `provider:${providerId}`,
          `model:${runModel}`,
          `prompt:${trimmed.slice(0, MAX_PROMPT_TAG)}`,
          ...(images.length ? [`references:${images.length}`] : []),
        ];
        for (const file of files) {
          await getProjectClient().addAsset(projectId, {
            name: file.name,
            mime: file.mime,
            base64: file.base64,
            kind: "generated",
            origin: { tool: "ai" },
            tags,
          });
        }
        await reload();
        setPrompt("");
        clearReferences();
        const svgs = files.filter((file) => file.mime === "image/svg+xml");
        if (returnToCompose && svgs.length) {
          queueComposeImport(projectId, svgs.map(base64ToFile));
          void navigate({
            to: "/projects/$projectId/$tool",
            params: { projectId, tool: "compose" },
          });
          return;
        }
        setStatus(
          returnToCompose
            ? "Saved as a PNG. Icon Compose only imports SVG, so pick an SVG model to send it there."
            : `Saved ${files.length === 1 ? files[0]!.name : `${files.length} files`} to this project.`,
        );
      } catch (cause) {
        setError(describeAiError(cause));
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setRunning(false);
      }
    },
    [clearReferences, navigate, projectId, reload, returnToCompose, running],
  );

  const submit = useCallback(() => {
    if (provider && model) void run(provider.id, model.id, prompt, references);
  }, [model, prompt, provider, references, run]);

  const openInCompose = useCallback(
    async (asset: AssetRecord) => {
      const base64 = await getProjectClient().getAssetBlob(projectId, asset.id);
      queueComposeImport(projectId, [
        base64ToFile({ name: asset.name, mime: "image/svg+xml", base64 }),
      ]);
      void navigate({ to: "/projects/$projectId/$tool", params: { projectId, tool: "compose" } });
    },
    [navigate, projectId],
  );

  const showFeed = generated.length > 0 || running;

  return (
    <>
      <ToolHeader
        icon={<PackageIcon name="sparkles" size={17} />}
        title="AI Generate"
        meta={
          returnToCompose ? "Result goes to Icon Compose" : "Gemini · OpenRouter · your own key"
        }
        actions={
          <ToolHeaderButton onClick={() => setSettingsOpen(true)}>
            <SlidersHorizontal size={13} aria-hidden="true" />
            Model &amp; keys
          </ToolHeaderButton>
        }
      />
      <div className="ai-page">
        {keysError ? (
          <p className="ai-banner">
            <TriangleAlert size={14} aria-hidden="true" />
            {keysError}
          </p>
        ) : null}

        {showFeed ? (
          <section className="ai-feed" aria-label="Generated in this project">
            <header className="ai-feed-head">
              <h2>Generated in this project</h2>
              <span>{generated.length}</span>
            </header>
            <ul className="ai-grid">
              {running ? (
                <PendingCard prompt={prompt} model={model} references={references} />
              ) : null}
              {generated.map((asset) => (
                <ResultCard
                  key={asset.id}
                  asset={asset}
                  preview={preview}
                  otherProvider={availableProviders.find(
                    (item) => item.id !== tagValue(asset, "provider"),
                  )}
                  busy={running}
                  onOpen={() => void openInCompose(asset)}
                  onReusePrompt={() => {
                    setPrompt(tagValue(asset, "prompt") ?? "");
                    focusInput();
                  }}
                  onRetry={(other) => {
                    const text = tagValue(asset, "prompt") ?? "";
                    const otherModel = choice.models[other.id] ?? other.models[0]!.id;
                    updateChoice({ ...choice, provider: other.id });
                    setPrompt(text);
                    void run(other.id, otherModel, text);
                  }}
                />
              ))}
            </ul>
          </section>
        ) : (
          <EmptyHero
            ready={ready}
            onPick={(text) => {
              setPrompt(text);
              focusInput();
            }}
            onSetup={() => setSettingsOpen(true)}
          />
        )}

        <div className="ai-dock">
          {error ? (
            <p className="ai-notice ai-notice-error" role="alert">
              <TriangleAlert size={14} aria-hidden="true" />
              <span>{error}</span>
              <button type="button" aria-label="Dismiss" onClick={() => setError(null)}>
                <X size={13} />
              </button>
            </p>
          ) : null}
          {status && !error ? (
            <p className="ai-notice" role="status">
              <Check size={14} aria-hidden="true" />
              <span>{status}</span>
              <button type="button" aria-label="Dismiss" onClick={() => setStatus(null)}>
                <X size={13} />
              </button>
            </p>
          ) : null}
          <Composer
            inputRef={inputRef}
            value={prompt}
            onChange={setPrompt}
            onSubmit={submit}
            onStop={() => abortRef.current?.abort()}
            onOpenSettings={() => setSettingsOpen(true)}
            ready={ready}
            running={running}
            provider={provider}
            model={model}
            references={references}
            onAddFiles={(files) => void addReferences(files)}
            onPickReferences={() => {
              void pickProjectFiles({
                title: "Add reference images",
                accept: "images",
                multiple: true,
              }).then((files) => {
                if (files) void addReferences(files);
                focusInput();
              });
            }}
            onRemoveReference={removeReference}
          />
        </div>
      </div>

      <SettingsDrawer
        open={settingsOpen}
        onOpenChange={(open) => {
          setSettingsOpen(open);
          if (!open) focusInput();
        }}
        keys={keys}
        onKeysChanged={async () => {
          await refreshKeys();
        }}
        availableProviders={availableProviders}
        provider={provider}
        model={model}
        onPickProvider={(id) => updateChoice({ ...choice, provider: id })}
        onPickModel={(providerId, id) =>
          updateChoice({
            ...choice,
            provider: providerId,
            models: { ...choice.models, [providerId]: id },
          })
        }
      />
    </>
  );
}

/* -------------------------------------------------------------------------------------------------
 * Composer
 * ----------------------------------------------------------------------------------------------- */

function Composer({
  inputRef,
  value,
  onChange,
  onSubmit,
  onStop,
  onOpenSettings,
  ready,
  running,
  provider,
  model,
  references,
  onAddFiles,
  onPickReferences,
  onRemoveReference,
}: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  onOpenSettings: () => void;
  ready: boolean;
  running: boolean;
  provider: AiProvider | undefined;
  model: AiModel | undefined;
  references: Reference[];
  onAddFiles: (files: File[]) => void;
  onPickReferences: () => void;
  onRemoveReference: (id: string) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const canAttach = ready && !running && references.length < MAX_REFERENCES;

  // Grow with the text, up to a cap, then scroll.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, MAX_INPUT_HEIGHT)}px`;
  }, [inputRef, value]);

  const canSend = ready && !running && value.trim().length > 0;

  return (
    <form
      className="ai-composer"
      data-running={running || undefined}
      data-dragging={dragging || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSubmit();
      }}
      onDragOver={(event) => {
        if (!canAttach || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        if (!canAttach) return;
        event.preventDefault();
        setDragging(false);
        onAddFiles(Array.from(event.dataTransfer.files));
      }}
    >
      {references.length ? (
        <ul className="ai-refs" aria-label="Reference images">
          {references.map((reference) => (
            <li key={reference.id} className="ai-ref" title={reference.name}>
              <img src={reference.url} alt={reference.name} />
              {running ? null : (
                <button
                  type="button"
                  aria-label={`Remove ${reference.name}`}
                  onClick={() => onRemoveReference(reference.id)}
                >
                  <X size={11} />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {dragging ? (
        <div className="ai-drop-hint" aria-hidden="true">
          <ImagePlus size={18} />
          Drop images to guide the result
        </div>
      ) : null}
      <div className="ai-composer-input">
        <textarea
          ref={inputRef}
          rows={1}
          value={value}
          disabled={!ready}
          aria-label="Describe the icon or image"
          onChange={(event) => onChange(event.target.value)}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData.files).filter((file) =>
              file.type.startsWith("image/"),
            );
            if (!files.length || !canAttach) return;
            event.preventDefault();
            onAddFiles(files);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (canSend) onSubmit();
            }
          }}
        />
        {!value && ready && !references.length ? <RotatingPlaceholder texts={STARTERS} /> : null}
        {!value && ready && references.length ? (
          <span className="ai-placeholder" aria-hidden="true">
            Describe what to make, using {references.length === 1 ? "this image" : "these images"}{" "}
            as a guide…
          </span>
        ) : null}
        {!value && !ready ? (
          <span className="ai-placeholder" aria-hidden="true">
            Add a Gemini or OpenRouter key to start generating…
          </span>
        ) : null}
      </div>
      <div className="ai-composer-bar">
        <div className="ai-composer-tools">
          <button
            type="button"
            className="ai-attach"
            disabled={!canAttach}
            onClick={onPickReferences}
            aria-label="Add reference images"
            title={`Add reference images (up to ${MAX_REFERENCES}). You can also paste or drop them.`}
          >
            <ImagePlus size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ai-model-chip"
            onClick={onOpenSettings}
            title="Choose a model and manage API keys"
          >
            {provider && model ? (
              <>
                <SlidersHorizontal size={13} aria-hidden="true" />
                <span className="ai-model-chip-provider">{provider.label}</span>
                <span className="ai-model-chip-model">{model.label}</span>
                <OutputBadge output={model.output} />
              </>
            ) : (
              <>
                <KeyRound size={13} aria-hidden="true" />
                <span className="ai-model-chip-model">Add an API key</span>
              </>
            )}
            <ChevronDown size={12} aria-hidden="true" className="ai-model-chip-caret" />
          </button>
        </div>
        <div className="ai-composer-actions">
          {ready && !running ? (
            <span className="ai-kbd-hint" aria-hidden="true">
              <kbd>Enter</kbd> to generate · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line
            </span>
          ) : null}
          {running ? (
            <button type="button" className="ai-stop" onClick={onStop}>
              <Square size={11} aria-hidden="true" />
              Stop
            </button>
          ) : null}
          <button
            type="submit"
            className="ai-send"
            disabled={!canSend}
            aria-label={running ? "Generating" : "Generate"}
          >
            {running ? (
              <LoaderCircle size={16} className="ai-spin" aria-hidden="true" />
            ) : (
              <ArrowUp size={16} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </form>
  );
}

function RotatingPlaceholder({ texts, interval = 4200 }: { texts: string[]; interval?: number }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (texts.length <= 1) return;
    const id = setInterval(() => setIndex((prev) => (prev + 1) % texts.length), interval);
    return () => clearInterval(id);
  }, [texts.length, interval]);
  return (
    <span className="ai-placeholder" aria-hidden="true">
      <span key={index} className="ai-placeholder-text">
        {texts[index]}
      </span>
    </span>
  );
}

function OutputBadge({ output }: { output: AiModel["output"] }) {
  return (
    <span className="ai-badge" data-output={output}>
      {output === "svg" ? "SVG" : "PNG"}
    </span>
  );
}

/* -------------------------------------------------------------------------------------------------
 * Empty state
 * ----------------------------------------------------------------------------------------------- */

function EmptyHero({
  ready,
  onPick,
  onSetup,
}: {
  ready: boolean;
  onPick: (text: string) => void;
  onSetup: () => void;
}) {
  return (
    <section className="ai-hero" aria-label="Start generating">
      <div className="ai-hero-mark" aria-hidden="true">
        <Sparkles size={22} />
      </div>
      <h2>What should we make?</h2>
      <p>
        Describe an icon, logo or illustration. Every result is saved to this project's assets, and
        SVG results open straight in Icon Compose.
      </p>
      {ready ? (
        <div className="ai-starters">
          {STARTERS.map((text) => (
            <button key={text} type="button" onClick={() => onPick(text)}>
              {text}
            </button>
          ))}
        </div>
      ) : (
        <button type="button" className="ai-hero-setup" onClick={onSetup}>
          <KeyRound size={14} aria-hidden="true" />
          Add an API key
        </button>
      )}
    </section>
  );
}

function PendingCard({
  prompt,
  model,
  references,
}: {
  prompt: string;
  model: AiModel | undefined;
  references: Reference[];
}) {
  return (
    <li className="ai-result ai-result-pending" aria-busy="true">
      <div className="ai-thumb ai-shimmer">
        <Sparkles size={20} aria-hidden="true" />
      </div>
      <div className="ai-result-body">
        <p className="ai-result-prompt">{prompt.trim() || "Generating…"}</p>
        <p className="ai-result-meta">
          Generating with {model?.label ?? "the model"}
          {references.length
            ? ` from ${references.length} reference${references.length === 1 ? "" : "s"}`
            : ""}
          …
        </p>
      </div>
    </li>
  );
}

/* -------------------------------------------------------------------------------------------------
 * Results
 * ----------------------------------------------------------------------------------------------- */

function ResultCard({
  asset,
  preview,
  otherProvider,
  busy,
  onOpen,
  onReusePrompt,
  onRetry,
}: {
  asset: AssetRecord;
  preview: (asset: AssetRecord) => Promise<string>;
  otherProvider: AiProvider | undefined;
  busy: boolean;
  onOpen: () => void;
  onReusePrompt: () => void;
  onRetry: (provider: AiProvider) => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void preview(asset)
      .then((url) => active && setSrc(url))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [asset, preview]);

  const providerLabel = findProvider(tagValue(asset, "provider") ?? "")?.label;
  const modelLabel =
    findModel(tagValue(asset, "provider") as AiProviderId, tagValue(asset, "model") ?? "")?.label ??
    tagValue(asset, "model");
  const isSvg = asset.mime === "image/svg+xml";
  const promptText = tagValue(asset, "prompt");
  const referenceCount = Number(tagValue(asset, "references") ?? 0);

  return (
    <li className="ai-result">
      <div className="ai-thumb">
        {src ? <img src={src} alt={asset.name} /> : null}
        <OutputBadge output={isSvg ? "svg" : "png"} />
      </div>
      <div className="ai-result-body">
        <p className="ai-result-prompt" title={promptText}>
          {promptText ?? asset.name}
        </p>
        <p className="ai-result-meta">
          {[
            providerLabel,
            modelLabel,
            referenceCount
              ? `${referenceCount} reference${referenceCount === 1 ? "" : "s"}`
              : undefined,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div className="ai-result-actions">
        {isSvg ? (
          <button type="button" className="ai-ghost ai-ghost-accent" onClick={onOpen}>
            <Shapes size={13} aria-hidden="true" />
            Icon Compose
          </button>
        ) : null}
        {promptText ? (
          <button type="button" className="ai-ghost" onClick={onReusePrompt}>
            <RotateCcw size={13} aria-hidden="true" />
            Reuse
          </button>
        ) : null}
        {otherProvider && promptText ? (
          <button
            type="button"
            className="ai-ghost"
            disabled={busy}
            onClick={() => onRetry(otherProvider)}
          >
            Try {otherProvider.label}
          </button>
        ) : null}
      </div>
    </li>
  );
}

/* -------------------------------------------------------------------------------------------------
 * Settings drawer
 * ----------------------------------------------------------------------------------------------- */

function SettingsDrawer({
  open,
  onOpenChange,
  keys,
  onKeysChanged,
  availableProviders,
  provider,
  model,
  onPickProvider,
  onPickModel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  keys: SavedKeys | null;
  onKeysChanged: () => Promise<void>;
  availableProviders: AiProvider[];
  provider: AiProvider | undefined;
  model: AiModel | undefined;
  onPickProvider: (id: AiProviderId) => void;
  onPickModel: (provider: AiProviderId, model: string) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="ai-drawer-overlay" />
        <Dialog.Content className="ai-drawer">
          <header className="ai-drawer-head">
            <div>
              <Dialog.Title>Model &amp; keys</Dialog.Title>
              <Dialog.Description>
                Pick what generates your images. Your choice is remembered.
              </Dialog.Description>
            </div>
            <Dialog.Close className="ai-icon-button" aria-label="Close">
              <X size={16} />
            </Dialog.Close>
          </header>

          <div className="ai-drawer-body">
            {provider && model ? (
              <>
                <section className="ai-drawer-section">
                  <h3>Provider</h3>
                  <div className="ai-segmented" role="radiogroup" aria-label="Provider">
                    {AI_PROVIDERS.map((item) => {
                      const available = availableProviders.some((p) => p.id === item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={item.id === provider.id}
                          disabled={!available}
                          title={available ? undefined : "Add a key below to use this provider"}
                          onClick={() => onPickProvider(item.id)}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="ai-drawer-section">
                  <h3>Model</h3>
                  <div className="ai-models" role="radiogroup" aria-label="Model">
                    {provider.models.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={item.id === model.id}
                        className="ai-model-option"
                        onClick={() => onPickModel(provider.id, item.id)}
                      >
                        <span className="ai-model-radio" aria-hidden="true" />
                        <span className="ai-model-copy">
                          <strong>{item.label}</strong>
                          {item.note ? <span>{item.note}</span> : null}
                        </span>
                        <OutputBadge output={item.output} />
                      </button>
                    ))}
                  </div>
                  {model.output === "png" ? (
                    <p className="ai-notice ai-notice-warn">
                      <TriangleAlert size={14} aria-hidden="true" />
                      <span>
                        This model returns a PNG. For an icon you can edit in Icon Compose, use
                        Gemini · Nano Banana 3, which returns layered SVG.
                      </span>
                    </p>
                  ) : null}
                </section>
              </>
            ) : null}

            <section className="ai-drawer-section">
              <h3>API keys</h3>
              <p className="ai-hint">
                Keys are checked with the provider, then stored in your system keychain. This page
                only sees whether a key is saved.
              </p>
              {keys ? (
                <div className="ai-keys">
                  {AI_PROVIDERS.map((item) => (
                    <KeyRow
                      key={item.id}
                      provider={item}
                      saved={keys[item.id]}
                      onChanged={onKeysChanged}
                    />
                  ))}
                </div>
              ) : (
                <p className="ai-hint">Keys are unavailable outside the desktop app.</p>
              )}
            </section>
          </div>

          <footer className="ai-drawer-foot">
            <Dialog.Close className="ai-button ai-primary">Done</Dialog.Close>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function KeyRow({
  provider,
  saved,
  onChanged,
}: {
  provider: AiProvider;
  saved: boolean;
  onChanged: () => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const act = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setValue("");
      setMessage(done);
      await onChanged();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ai-key">
      <div className="ai-key-head">
        <strong>{provider.label}</strong>
        <span className="ai-key-state" data-saved={saved || undefined}>
          {saved ? "Saved" : "Not set"}
        </span>
        <button type="button" className="ai-link" onClick={() => openExternal(provider.keyUrl)}>
          Get a key
          <ExternalLink size={12} aria-hidden="true" />
        </button>
      </div>
      <form
        className="ai-key-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) void act(() => saveKey(provider.id, value), "Key checked and saved.");
        }}
      >
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={saved ? "Paste a new key to replace it" : provider.keyHint}
          aria-label={`${provider.label} API key`}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <button type="submit" className="ai-button ai-primary" disabled={busy || !value.trim()}>
          {busy ? "Checking…" : "Save"}
        </button>
        {saved ? (
          <button
            type="button"
            className="ai-button"
            disabled={busy}
            onClick={() => void act(() => removeKey(provider.id), "Key removed.")}
          >
            Remove
          </button>
        ) : null}
      </form>
      {message ? <p className="ai-key-message">{message}</p> : null}
    </div>
  );
}
