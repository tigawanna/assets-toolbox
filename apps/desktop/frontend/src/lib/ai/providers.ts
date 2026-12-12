import {
  generateImage,
  type ImageGenerationResult,
  type ImagePart,
  type MediaInputMetadata,
  type TextPart,
} from "@tanstack/ai";
import { createGeminiImage } from "@tanstack/ai-gemini";
import { createOpenRouterImage } from "@tanstack/ai-openrouter";

/**
 * AI Generate's providers. The page builds TanStack AI adapters here, but never
 * holds a key: each adapter talks to the Go proxy at /api/ai/proxy/<provider>,
 * which swaps the placeholder below for the key saved in the OS keychain.
 */
export type AiProviderId = "openrouter" | "gemini";

type OpenRouterModel = Parameters<typeof createOpenRouterImage>[0];
type GeminiModel = Parameters<typeof createGeminiImage>[0];

export interface AiModel {
  id: string;
  label: string;
  /** What the model hands back; shown next to the model so users can choose. */
  output: "svg" | "png";
  note?: string;
}

export interface AiProvider {
  id: AiProviderId;
  label: string;
  keyHint: string;
  keyUrl: string;
  models: readonly AiModel[];
}

const geminiModels = [
  {
    id: "gemini-nano-banana-3",
    label: "Nano Banana 3",
    output: "svg",
    note: "Layered, editable SVG plus a PNG preview. Paid-tier Gemini key.",
  },
  { id: "gemini-nano-banana-2.1", label: "Nano Banana 2.1", output: "png" },
  { id: "gemini-3-pro-image", label: "Gemini 3 Pro Image", output: "png" },
  { id: "gemini-3.1-flash-lite-image", label: "Gemini 3.1 Flash Lite Image", output: "png" },
] as const satisfies readonly (AiModel & { id: GeminiModel })[];

const openRouterModels = [
  { id: "google/gemini-nano-banana-2.1", label: "Nano Banana 2.1 (Google)", output: "png" },
  { id: "google/gemini-3-pro-image", label: "Gemini 3 Pro Image (Google)", output: "png" },
  { id: "google/gemini-3.1-flash-lite-image", label: "Gemini 3.1 Flash Lite Image", output: "png" },
  { id: "openai/gpt-5.4-image-2", label: "GPT-5.4 Image 2 (OpenAI)", output: "png" },
  { id: "openai/gpt-5-image-mini", label: "GPT-5 Image Mini (OpenAI)", output: "png" },
] as const satisfies readonly (AiModel & { id: OpenRouterModel })[];

export const AI_PROVIDERS: readonly AiProvider[] = [
  {
    id: "gemini",
    label: "Gemini",
    keyHint: "Google AI Studio key (starts with AIza)",
    keyUrl: "https://aistudio.google.com/apikey",
    models: geminiModels,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    keyHint: "OpenRouter key (starts with sk-or-)",
    keyUrl: "https://openrouter.ai/settings/keys",
    models: openRouterModels,
  },
];

export function findProvider(id: string): AiProvider | undefined {
  return AI_PROVIDERS.find((provider) => provider.id === id);
}

export function findModel(provider: AiProviderId, modelId: string): AiModel | undefined {
  return findProvider(provider)?.models.find((model) => model.id === modelId);
}

/** The proxy replaces this; it only exists because the adapters require a key. */
const PLACEHOLDER_KEY = "saved-in-desktop-keychain";

function proxyBaseUrl(provider: AiProviderId): string {
  return new URL(`/api/ai/proxy/${provider}`, window.location.origin).toString();
}

export interface GeneratedFile {
  name: string;
  mime: "image/svg+xml" | "image/png" | "image/jpeg" | "image/webp";
  base64: string;
}

/** A reference image sent with the prompt to guide the result. */
export interface ReferenceImage {
  mime: string;
  base64: string;
}

export interface GenerateRequest {
  provider: AiProviderId;
  model: string;
  prompt: string;
  /** Optional guidance images. Oversized ones are compressed by the Go proxy. */
  images?: readonly ReferenceImage[];
  signal?: AbortSignal;
}

/** Images first, then the instruction: the order Gemini's docs recommend. */
export function buildPrompt(prompt: string, images: readonly ReferenceImage[] = []) {
  if (!images.length) return prompt;
  const parts: Array<ImagePart<MediaInputMetadata> | TextPart> = images.map((image) => ({
    type: "image",
    source: { type: "data", value: image.base64, mimeType: image.mime },
    metadata: { role: "reference" },
  }));
  parts.push({ type: "text", content: prompt });
  return parts;
}

export async function generateWithProvider(request: GenerateRequest): Promise<GeneratedFile[]> {
  const result = await runAdapter(request);
  return pickFiles(result, request.prompt);
}

async function runAdapter({
  provider,
  model,
  prompt,
  images,
  signal,
}: GenerateRequest): Promise<ImageGenerationResult> {
  const baseURL = proxyBaseUrl(provider);
  const common = {
    // Every Gemini and OpenRouter image model accepts image parts.
    prompt: buildPrompt(prompt, images),
    numberOfImages: 1,
    abortSignal: signal,
    threadId: crypto.randomUUID(),
  };
  if (provider === "gemini") {
    const adapter = createGeminiImage(model as GeminiModel, PLACEHOLDER_KEY, { baseURL });
    if (findModel("gemini", model)?.output === "svg") {
      return generateImage({
        ...common,
        adapter,
        modelOptions: { imageConfig: { task: "svg_layering" } },
      });
    }
    return generateImage({ ...common, adapter });
  }
  const adapter = createOpenRouterImage(model as OpenRouterModel, PLACEHOLDER_KEY, {
    baseURL,
    xTitle: "Assets Toolbox",
  });
  return generateImage({ ...common, adapter });
}

/**
 * Turn a result into files. Prefer the SVG when a model returns one (it also
 * returns a PNG preview, which is dropped). Content types are sniffed because
 * the OpenRouter adapter does not report them.
 */
export function pickFiles(result: ImageGenerationResult, prompt: string): GeneratedFile[] {
  const base = fileBaseName(prompt);
  const files: GeneratedFile[] = [];
  for (const image of result.images) {
    const base64 = image.b64Json ?? dataUrlBase64(image.url);
    if (!base64) continue;
    const mime = sniffMime(base64, image.contentType);
    if (!mime) continue;
    files.push({ name: `${base}.${EXTENSIONS[mime]}`, mime, base64 });
  }
  const svg = files.filter((file) => file.mime === "image/svg+xml");
  const chosen = svg.length ? svg : files;
  return chosen.map((file, index) =>
    index === 0 ? file : { ...file, name: file.name.replace(/(\.\w+)$/, `-${index + 1}$1`) },
  );
}

const EXTENSIONS: Record<GeneratedFile["mime"], string> = {
  "image/svg+xml": "svg",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function dataUrlBase64(url: string | undefined): string | undefined {
  const match = url?.match(/^data:[^;,]+;base64,(.+)$/);
  return match?.[1];
}

export function sniffMime(base64: string, declared?: string): GeneratedFile["mime"] | null {
  if (declared && declared in EXTENSIONS) return declared as GeneratedFile["mime"];
  let head: string;
  try {
    head = atob(base64.slice(0, 64));
  } catch {
    return null;
  }
  if (head.startsWith("\x89PNG")) return "image/png";
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "image/webp";
  if (/^\s*(<\?xml|<svg|<!--)/i.test(head)) return "image/svg+xml";
  return null;
}

function fileBaseName(prompt: string): string {
  const slug = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug || "ai-asset";
}

/** Turn provider and proxy errors into a sentence a user can act on. */
export function describeAiError(error: unknown): string {
  const record = (error ?? {}) as { statusCode?: number; status?: number; message?: string };
  const status = record.statusCode ?? record.status;
  const message = error instanceof Error ? error.message : String(record.message ?? error);
  if (status === 401 || /no api key saved/i.test(message)) {
    return "This provider's key is missing or was rejected. Check it in the keys panel.";
  }
  if (status === 402 || /credit|insufficient|billing/i.test(message)) {
    return "The provider says this account is out of credit, or this model needs a paid plan.";
  }
  if (status === 429 || /rate limit|quota/i.test(message)) {
    return "Rate limited by the provider. Wait a moment and try again.";
  }
  if (/aborted|abort/i.test(message)) return "Generation cancelled.";
  return message || "Generation failed.";
}
