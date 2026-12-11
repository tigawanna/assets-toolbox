# AI Generate: bring-your-own-key asset generation

Status: plan only. Build Phase 1 when the existing tools show enough use to justify it.

## Goal

A user pastes their own API key once, describes an icon or asset, and gets an editable result
saved to the current project. Every tool can then use it: open it in Icon Compose, drop it into
a Screenshot Studio board, or use it as a Brand Assets source.

## Decisions

- **One central tool, not a prompt box inside each tool.** A new "AI Generate" tool owns
  prompting, history and settings. Results are saved as ordinary project assets, so no single
  tool owns them. Other tools get a small "Generate with AI" link that opens AI Generate with a
  return target ("generate, then open in Icon Compose").
- **The project asset store is the central space.** `AssetRecord` already has `Origin` and
  `Tags`. Generated assets are saved with `origin.tool = "ai-generate"` and tags for the prompt,
  model and provider, through the existing `POST /api/projects/{id}/assets`. No new storage.
- **The key and the network calls stay in Go.** The WebView never sees the key: it calls Go
  bindings, and Go calls the provider. This means no CORS, no key in `localStorage`, and a
  compromised page cannot read the key.
  - Store the key in the OS keychain (Secret Service, macOS Keychain, Windows Credential
    Manager, for example via `github.com/zalando/go-keyring`).
  - If no keychain is available, fall back to a 0600 file in the data folder.
  - Never put the key in `settings.json`: `/api/settings` serves that file to the page.
- **OpenRouter first.** One key covers Recraft (true SVG), Gemini image models and text models.
  A direct Google key for Nano Banana is a later, optional provider behind the same interface.
- **Every generated SVG goes through `parseSvg`** (DOMPurify plus the external-reference
  stripping), exactly like an imported file. Model output is untrusted input.

## Provider landscape (checked 2026-12-11)

| Route                                                            | Output                                                 | Fit for this app                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| OpenRouter `POST /api/v1/images` + Recraft V4/V4.1 vector models | SVG with layered, editable paths                       | Best: drops straight into Icon Compose. Roughly $0.05–0.08 per image (unverified). |
| Text model writes SVG markup (any chat model via OpenRouter)     | SVG text                                               | Cheapest, fully editable, rougher. Good fallback and for "edit this selection".    |
| Nano Banana 3 (Gemini, released 2026-12-08)                      | Transparent PNGs, layer decomposition into RGBA layers | Bitmap layers: needs image layers in Icon Compose or vectorising first. Later.     |
| Quiver AI text-to-SVG                                            | SVG                                                    | Worth a look; no first-class API checked yet.                                      |

Check these against each provider's docs before building:

- OpenRouter: `output_format: "svg"` only works on vectorization models; read the model's
  `supported_parameters` from the image models endpoint instead of hard-coding it.
- Nano Banana 3: third-party guides disagree on how to request transparency
  (`imageConfig.background` vs prompt-only). Use Google's own reference.

Sources:

- [OpenRouter image generation](https://openrouter.ai/docs/features/multimodal/image-generation)
- [Recraft V4.1 Vector on OpenRouter](https://openrouter.ai/models/recraft/recraft-v4.1-vector)
- [Recraft V4.1 Vector (Cloudflare)](https://developers.cloudflare.com/ai/models/recraft/recraftv4-1-vector/)
- [Google developer guide to Nano Banana 3](https://cloud.google.com/blog/topics/developers-practitioners/devs-guide-to-nano-banana-3)
- [Quiver text-to-SVG node](https://docs.comfy.org/de/built-in-nodes/QuiverTextToSVGNodeV2)

## Reuse from CraVfted

`~/Desktop/code/fullstack/cravfted/apps/web/src/lib/openrouter/` already solves the
OpenRouter-side UI. Port it, but move the network calls to Go:

- `ModelPicker.tsx`: searchable live model list. Filter to image or SVG output models here.
- `pingOpenRouter` in `api.ts`: cheap call to check a pasted key before saving it.
- `credits.ts`: show remaining credit next to the Generate button.
- `is-api-key-error.ts`, `chat-error.ts`: turn 401/402/429 into "key invalid", "out of credit"
  or "rate limited" messages.
- `AiSettingsForm.tsx` / `AiProviderModal.tsx`: layout for the key and model settings.

Differences: CraVfted is a web app and calls OpenRouter from the browser. Here the same calls go
through Go bindings. CraVfted is text-only; this plan adds the `/images` endpoint and SVG
handling.

## Phase 1: rough working draft

Aim: it works end to end, someone can try it, and the rough edges show.

Go (`apps/desktop`):

1. `ai.go` with a small `imageProvider` interface: `Generate(ctx, prompt, model, format)` returns
   bytes and a mime type. One implementation, `openRouterProvider`.
2. Key storage: `SetAIKey(provider, key)`, `HasAIKey(provider)`, `ClearAIKey(provider)`.
   Store in the keychain with the file fallback. There is no way to read the key back.
3. `TestAIKey(provider)` (the ping) and `ListImageModels()` (cached for an hour).
4. `GenerateAsset(projectID, prompt, model)`:
   - calls the provider;
   - for SVG, sanity-checks the root element and size (≤ 2 MB);
   - saves through the project asset store with `origin.tool = "ai-generate"` and tags
     `prompt:…`, `model:…`;
   - returns the `AssetRecord`.
5. Logging: record model, duration, byte size and error class. Never log the key, and only log
   the prompt at debug level.

Frontend (`apps/desktop/frontend`):

1. A catalog entry and route for **AI Generate**: a prompt box, a model select (default Recraft
   vector) and a Generate button.
2. A results grid made from this project's assets where `origin.tool === "ai-generate"`, with
   **Open in Icon Compose** and **Download** on each card.
3. A settings section: paste key → Test → Save, plus a **Remove key** button.
4. Icon Compose: a **Generate with AI** link in the Import rail section, which opens AI Generate
   with `?then=svg-compose`. After generating, it returns and imports the SVG through the normal
   `importSvg` path.

Tests: a fake provider for `GenerateAsset`, key-store round trip with the file fallback, and a
contract fixture for the binding payloads (same pattern as `contract_test.go`).

Out of scope for Phase 1: streaming progress, batch generation, cost estimates, editing with a
prompt, raster layers.

## Phase 2: polish (after real use)

- Variations (n=4) and "regenerate like this one" using `DerivedFrom`.
- Style presets matching the app's icon look (stroke weight, palette), sent as prompt prefixes or
  Recraft style ids.
- Credit and cost display before generating; friendly errors from the CraVfted helpers.
- **Edit selection with a prompt** in Icon Compose: send the selected group's SVG to a text model
  and replace the group with the result (undoable).
- Prompt history per project.

## Phase 3: raster and layered images

- Nano Banana 3 as a second provider, using a direct Google key or OpenRouter if it is listed.
- Image layers in Icon Compose (`<image>` with inline data URLs, which the sanitizer already
  allows), or vectorising PNG layers through a Recraft vectorize model before import.
- Use layer decomposition to split an existing raster logo into editable pieces.

## Open questions

- Should AI Generate need an active project, or save to a scratch project?
- Default model and a soft per-session spend cap?
- Would the MCP server expose `generate_asset`, so agents use the user's key? (Probably yes, but
  only behind an explicit setting.)
