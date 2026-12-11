import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { sanitizeSvgMarkup } from "@tigawanna/svg-compose/ui";
import { ExternalLink, KeyRound, Shapes, Sparkles, Square, TriangleAlert } from "lucide-react";

import { PackageIcon } from "../components/PackageIcon";
import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { openExternal } from "../lib/github";
import { queueComposeImport } from "../lib/ai/handoff";
import { listSavedKeys, removeKey, saveKey, type SavedKeys } from "../lib/ai/keys";
import {
  AI_PROVIDERS,
  describeAiError,
  findModel,
  findProvider,
  generateWithProvider,
  type AiProviderId,
  type GeneratedFile,
} from "../lib/ai/providers";
import { useProjectAssets } from "../lib/projects/assets";
import { getProjectClient } from "../lib/projects/client";
import { useProject } from "../lib/projects/context";
import type { AssetRecord } from "../lib/projects/types";
import "./ai-generate.css";

const CHOICE_KEY = "assets-toolbox-ai-choice";
const MAX_PROMPT_TAG = 400;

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
  const [keysOpen, setKeysOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refreshKeys = useCallback(async () => {
    try {
      const saved = await listSavedKeys();
      setKeys(saved);
      setKeysError(null);
      if (!saved.gemini && !saved.openrouter) setKeysOpen(true);
    } catch {
      setKeysError("AI Generate needs the desktop app: keys are kept by its Go backend.");
    }
  }, []);

  useEffect(() => {
    void refreshKeys();
    return () => abortRef.current?.abort();
  }, [refreshKeys]);

  const availableProviders = AI_PROVIDERS.filter((provider) => keys?.[provider.id]);
  const provider =
    availableProviders.find((item) => item.id === choice.provider) ?? availableProviders[0];
  const modelId = provider ? (choice.models[provider.id] ?? provider.models[0]!.id) : "";
  const model = provider ? (findModel(provider.id, modelId) ?? provider.models[0]) : undefined;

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

  const run = useCallback(
    async (providerId: AiProviderId, runModel: string, text: string) => {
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
            signal: controller.signal,
          })
        ).map(cleanFile);
        if (!files.length) throw new Error("The model answered without an image. Try rewording.");
        const tags = [
          `provider:${providerId}`,
          `model:${runModel}`,
          `prompt:${trimmed.slice(0, MAX_PROMPT_TAG)}`,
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
    [navigate, projectId, reload, returnToCompose, running],
  );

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

  return (
    <>
      <ToolHeader
        icon={<PackageIcon name="sparkles" size={17} />}
        title="AI Generate"
        meta={
          returnToCompose ? "Result goes to Icon Compose" : "Gemini · OpenRouter · your own key"
        }
        actions={
          <ToolHeaderButton onClick={() => setKeysOpen((open) => !open)}>
            <KeyRound size={13} aria-hidden="true" />
            API keys
          </ToolHeaderButton>
        }
      />
      <div className="ai-page">
        {keysError ? <p className="ai-banner">{keysError}</p> : null}

        {keysOpen && keys ? (
          <KeysPanel keys={keys} onChanged={refreshKeys} onClose={() => setKeysOpen(false)} />
        ) : null}

        <section className="ai-card ai-form" aria-label="Generate">
          {provider && model ? (
            <>
              <div className="ai-row">
                <label className="ai-field">
                  <span>Provider</span>
                  <select
                    value={provider.id}
                    onChange={(event) =>
                      updateChoice({ ...choice, provider: event.target.value as AiProviderId })
                    }
                  >
                    {availableProviders.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ai-field ai-grow">
                  <span>Model</span>
                  <select
                    value={model.id}
                    onChange={(event) =>
                      updateChoice({
                        ...choice,
                        provider: provider.id,
                        models: { ...choice.models, [provider.id]: event.target.value },
                      })
                    }
                  >
                    {provider.models.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label} · {item.output === "svg" ? "SVG" : "PNG"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {model.note ? <p className="ai-hint">{model.note}</p> : null}
              {model.output === "png" ? (
                <p className="ai-warning">
                  <TriangleAlert size={14} aria-hidden="true" />
                  This model returns a PNG. For an icon you want to edit in Icon Compose, use Gemini
                  · Nano Banana 3, which returns layered SVG.
                </p>
              ) : null}
              <label className="ai-field">
                <span>Describe the icon or image</span>
                <textarea
                  rows={4}
                  value={prompt}
                  placeholder="A flat rocket icon, two colours, rounded shapes, transparent background"
                  onChange={(event) => setPrompt(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                      event.preventDefault();
                      void run(provider.id, model.id, prompt);
                    }
                  }}
                />
              </label>
              <div className="ai-actions">
                {running ? (
                  <button
                    type="button"
                    className="ai-button"
                    onClick={() => abortRef.current?.abort()}
                  >
                    <Square size={13} aria-hidden="true" />
                    Cancel
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ai-button ai-primary"
                  disabled={running || !prompt.trim()}
                  onClick={() => void run(provider.id, model.id, prompt)}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  {running ? "Generating…" : "Generate"}
                </button>
              </div>
              {error ? (
                <p className="ai-error" role="alert">
                  {error}
                </p>
              ) : null}
              {status ? <p className="ai-status">{status}</p> : null}
            </>
          ) : null}
          {keys && !provider ? (
            <p className="ai-empty">
              Add a Gemini or OpenRouter key to start. Keys are stored in your system keychain and
              never reach this page.
            </p>
          ) : null}
        </section>

        <section aria-label="Generated in this project">
          <h2 className="ai-heading">Generated in this project</h2>
          {generated.length ? (
            <ul className="ai-grid">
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
                  onReusePrompt={() => setPrompt(tagValue(asset, "prompt") ?? "")}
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
          ) : (
            <p className="ai-empty">Nothing yet. Results are saved to this project's assets.</p>
          )}
        </section>
      </div>
    </>
  );
}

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
  otherProvider: (typeof AI_PROVIDERS)[number] | undefined;
  busy: boolean;
  onOpen: () => void;
  onReusePrompt: () => void;
  onRetry: (provider: (typeof AI_PROVIDERS)[number]) => void;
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

  return (
    <li className="ai-card ai-result">
      <div className="ai-thumb">{src ? <img src={src} alt={asset.name} /> : null}</div>
      <p className="ai-result-prompt" title={tagValue(asset, "prompt")}>
        {tagValue(asset, "prompt") ?? asset.name}
      </p>
      <p className="ai-result-meta">
        {isSvg ? "SVG" : "PNG"} · {[providerLabel, modelLabel].filter(Boolean).join(" · ")}
      </p>
      <div className="ai-result-actions">
        {isSvg ? (
          <button type="button" className="ai-button" onClick={onOpen}>
            <Shapes size={13} aria-hidden="true" />
            Open in Icon Compose
          </button>
        ) : null}
        <button type="button" className="ai-button" onClick={onReusePrompt}>
          Reuse prompt
        </button>
        {otherProvider && tagValue(asset, "prompt") ? (
          <button
            type="button"
            className="ai-button"
            disabled={busy}
            onClick={() => onRetry(otherProvider)}
          >
            Retry with {otherProvider.label}
          </button>
        ) : null}
      </div>
    </li>
  );
}

function KeysPanel({
  keys,
  onChanged,
  onClose,
}: {
  keys: SavedKeys;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  return (
    <section className="ai-card ai-keys" aria-label="API keys">
      <div className="ai-keys-head">
        <h2 className="ai-heading">API keys</h2>
        <button type="button" className="ai-button" onClick={onClose}>
          Done
        </button>
      </div>
      <p className="ai-hint">
        Keys are checked with the provider, then stored in your system keychain. This page can only
        see whether a key is saved. With both saved, switch providers to compare results.
      </p>
      {AI_PROVIDERS.map((provider) => (
        <KeyRow
          key={provider.id}
          provider={provider}
          saved={keys[provider.id]}
          onChanged={onChanged}
        />
      ))}
    </section>
  );
}

function KeyRow({
  provider,
  saved,
  onChanged,
}: {
  provider: (typeof AI_PROVIDERS)[number];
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
    <div className="ai-key-row">
      <div className="ai-key-label">
        <strong>{provider.label}</strong>
        <span className={saved ? "ai-key-saved" : "ai-key-missing"}>
          {saved ? "Saved" : "Not set"}
        </span>
      </div>
      <input
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={saved ? "Paste a new key to replace it" : provider.keyHint}
        aria-label={`${provider.label} API key`}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <button
        type="button"
        className="ai-button ai-primary"
        disabled={busy || !value.trim()}
        onClick={() => void act(() => saveKey(provider.id, value), "Key checked and saved.")}
      >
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
      <button type="button" className="ai-link" onClick={() => openExternal(provider.keyUrl)}>
        Get a key
        <ExternalLink size={12} aria-hidden="true" />
      </button>
      {message ? <p className="ai-key-message">{message}</p> : null}
    </div>
  );
}
