# AI Generate: bring-your-own-key asset generation

Status: Phase 1 built (2026-12-11), not yet tried with real keys. Code: `apps/desktop/ai.go`
(key store and proxy), `frontend/src/lib/ai/`, `frontend/src/routes/AiGenerateRoute.tsx`, and the
`ai` capability in Icon Compose.

Versions used: `@tanstack/ai` 1.13.1, `@tanstack/ai-openrouter` 1.2.0, `@tanstack/ai-gemini`
1.5.0. Gemini 1.6.0 needs `@tanstack/ai` ^1.14.0, which is not published yet; move both up together.
The tool id is `ai` (route `/projects/<id>/ai`, `?returnTo=compose` to send an SVG back).

Watch on first real use:

- Icon Compose's sanitizer removes `<style>`. If Gemini's layered SVG styles its layers with
  classes, the colours will be lost on save; then convert styles to attributes before sanitizing.
- The adapters are pointed at `window.location.origin`; check that both SDKs accept the WebView's
  origin as a base URL on each platform.

## Goal

A user pastes their own API key once, describes an icon or asset, and gets an editable result
saved to the current project. Every tool can then use it: open it in Icon Compose, drop it into
a Screenshot Studio board, or use it as a Brand Assets source.

## Decisions

- **One central tool, not a prompt box inside each tool.** A new "AI Generate" tool owns
  prompting, history and its own settings. Results are saved as ordinary project assets, so no
  single tool owns them. Other tools get a small "Generate with AI" link that opens AI Generate
  with a return target ("generate, then open in Icon Compose").
- **AI settings live in the AI Generate section, not in global settings.** Keys, the provider
  dropdown and the model choice are all on that screen. If other tools use AI later, move them
  out then, not before.
- **The project asset store is the central space.** `AssetRecord` already has `Origin` and
  `Tags`. Generated assets are saved with `origin.tool = "ai-generate"` and tags for the prompt,
  model and provider, through the existing `POST /api/projects/{id}/assets`. No new storage.
- **TanStack AI does the provider work.** `generateImage` from `@tanstack/ai` with two adapters:
  `@tanstack/ai-openrouter` (`createOpenRouterImage`) and `@tanstack/ai-gemini`
  (`createGeminiImage`). Both return the same `ImageGenerationResult`, so the screen does not care
  which provider ran.
- **Two providers, switchable.** The user can save an OpenRouter key, a Gemini key or both. The
  provider dropdown lists only providers with a saved key; with both saved, the user switches
  freely and can rerun the same prompt on the other provider to compare.
- **The key never reaches the page.** TanStack runs in the WebView, but both adapters accept a
  `baseURL`. Point them at a same-origin Go route instead of the provider:
  - `/api/ai/openrouter/*` → `https://openrouter.ai/api/v1/*`
  - `/api/ai/gemini/*` → `https://generativelanguage.googleapis.com/*`

  The page passes a placeholder key. Go strips it, adds the real key (`Authorization: Bearer` for
  OpenRouter, `x-goog-api-key` for Gemini) and forwards the request. This also avoids CORS.
  - Store keys in the OS keychain (Secret Service, macOS Keychain, Windows Credential Manager,
    for example via `github.com/zalando/go-keyring`), with a 0600 file in the data folder as the
    fallback.
  - Never put a key in `settings.json` or `localStorage`: `/api/settings` serves that file to the
    page.
  - The proxy only forwards to those two hosts and only the paths the adapters use, so it cannot
    be used as a general proxy.

- **Every generated SVG goes through `parseSvg`** (DOMPurify plus the external-reference
  stripping), exactly like an imported file. Model output is untrusted input.

## TanStack AI: what was checked (2026-12-11)

Checked against the published packages (`@tanstack/ai` 1.13.1, `@tanstack/ai-openrouter` 1.2.0,
`@tanstack/ai-gemini` 1.6.0), not only the docs.

- `createOpenRouterImage(model, apiKey, { baseURL })` and `createGeminiImage(model, apiKey,
  { baseURL })` both exist and both accept a base URL.
- **Gemini gives real layered SVG.** `gemini-nano-banana-3` with
  `modelOptions: { imageConfig: { task: "svg_layering" } }` returns two images: an
  `image/svg+xml` one and a PNG preview. Pick it with
  `result.images.find((i) => i.contentType === "image/svg+xml")`. This is the best match for
  Icon Compose. It needs a paid-tier Gemini key.
- **The OpenRouter adapter returns raster only, in practice.** Its typed model list
  (`OPENROUTER_IMAGE_MODELS`) has Gemini and GPT image models, not Recraft. It uses the chat
  completions route and drops the content type, so an SVG would arrive as unlabelled base64.
  Recraft vector through OpenRouter therefore needs either a cast model id plus sniffing the
  bytes, or a small direct call to OpenRouter's `/images` endpoint through the same Go proxy.
  Try the cast first.
- OpenRouter generates one image per request (`numberOfImages > 1` throws) and takes one of ten
  `WIDTHxHEIGHT` sizes. Gemini sizes are `"<ratio>_<resolution>"`, for example `"1:1_1K"`.
- Version check before installing: `@tanstack/ai-gemini` 1.6.0 lists `@tanstack/ai ^1.14.0` as a
  peer, but the latest `@tanstack/ai` on npm was 1.13.1. Pin a matching set.
- The Gemini Interactions API (used for follow-up edits via `previous_interaction_id`) is beta.
  Phase 1 does not use it.

## Provider landscape

| Route                                                  | Output                       | Fit for this app                                                       |
| ------------------------------------------------------ | ---------------------------- | ---------------------------------------------------------------------- |
| Gemini direct, `gemini-nano-banana-3` + `svg_layering` | Layered SVG plus PNG preview | Best SVG route through TanStack today. Paid-tier key.                  |
| OpenRouter, Gemini or GPT image models                 | PNG                          | Works out of the box. Raster, so it needs image layers or vectorising. |
| OpenRouter, Recraft V4/V4.1 vector                     | SVG with editable paths      | Good fit, but not in the adapter's model list; see above.              |
| Text model writes SVG markup                           | SVG text                     | Cheapest, rougher. Later, for "edit this selection with a prompt".     |
| Nano Banana 3 layer decomposition                      | Transparent PNG layers       | Phase 3.                                                               |

Sources:

- [TanStack AI image generation](https://tanstack.com/ai/latest/docs/media/image-generation)
- [TanStack AI Gemini image features](https://tanstack.com/ai/latest/docs/media/gemini-image-features)
- [TanStack AI OpenRouter adapter](https://tanstack.com/ai/latest/docs/adapters/openrouter)
- [OpenRouter image generation](https://openrouter.ai/docs/features/multimodal/image-generation)
- [Recraft V4.1 Vector on OpenRouter](https://openrouter.ai/models/recraft/recraft-v4.1-vector)
- [Google developer guide to Nano Banana 3](https://cloud.google.com/blog/topics/developers-practitioners/devs-guide-to-nano-banana-3)

## Reuse from CraVfted

`~/Desktop/code/fullstack/cravfted/apps/web/src/lib/openrouter/` already solves the
OpenRouter-side UI:

- `ModelPicker.tsx`: searchable model list. Feed it the adapters' model lists, filtered to image
  models.
- `pingOpenRouter` in `api.ts`: cheap call to check a pasted key before saving it.
- `credits.ts`: show remaining OpenRouter credit next to the Generate button.
- `is-api-key-error.ts`, `chat-error.ts`: turn 401/402/429 into "key invalid", "out of credit"
  or "rate limited" messages. Extend them for Gemini's error shapes.
- `AiSettingsForm.tsx` / `AiProviderModal.tsx`: layout for the key and model settings.

Differences: CraVfted calls OpenRouter from the browser with the key in the page. Here the calls
go through the Go proxy. CraVfted is text-only; this plan adds image generation and SVG handling.

## Phase 1: rough working draft

Aim: it works end to end, someone can try it, and the rough edges show.

Go (`apps/desktop`):

1. `ai_keys.go`: `SetAIKey(provider, key)`, `HasAIKeys()` (which providers have one),
   `ClearAIKey(provider)`. Keychain with the file fallback. There is no way to read a key back.
2. `ai_proxy.go`: the `/api/ai/{openrouter|gemini}/*` route described above. Host and path
   allow-list, key injection, 2-minute timeout, response size cap (10 MB).
3. Logging: provider, model, status, duration and byte size. Never log the key; log the prompt
   only at debug level.

Frontend (`apps/desktop/frontend`):

1. `lib/ai/providers.ts`: builds the adapter for the chosen provider and model with
   `baseURL: "/api/ai/<provider>"` and a placeholder key. The only file that knows about adapters.
2. A catalog entry and route for **AI Generate**:
   - provider dropdown (providers with a key), model select (defaults: `gemini-nano-banana-3`
     with SVG layering for Gemini, a Gemini image model for OpenRouter), prompt box, Generate;
   - an inline keys panel on the same screen: paste key → Test → Save, **Remove key**, one row
     per provider;
   - the last provider and model remembered in `localStorage` (not the keys).
3. On a result: prefer an `image/svg+xml` image and run it through `parseSvg`; otherwise save the
   PNG. Save through the project asset store with the origin and tags above.
4. A results grid from this project's assets where `origin.tool === "ai-generate"`, with **Open
   in Icon Compose** (SVG only), **Retry with other provider** and **Download**.
5. Icon Compose: a **Generate with AI** link in the Import rail section, which opens AI Generate
   with `?then=svg-compose`. After generating, it returns and imports the SVG through the normal
   `importSvg` path.

Tests: proxy tests with a fake upstream (key injected, placeholder stripped, other hosts and paths
refused), key-store round trip with the file fallback, and a frontend test for picking the SVG
out of a result with a stubbed adapter.

Out of scope for Phase 1: streaming progress, batch generation, cost estimates, editing with a
prompt, raster layers in Icon Compose.

## Phase 2: polish (after real use)

- Variations (n=4) and "regenerate like this one" using `DerivedFrom`.
- Style presets matching the app's icon look (stroke weight, palette), sent as prompt prefixes or
  Recraft style ids.
- Credit and cost display before generating; friendly errors from the CraVfted helpers.
- **Edit selection with a prompt** in Icon Compose: send the selected group's SVG to a text model
  and replace the group with the result (undoable).
- Prompt history per project.

## Phase 3: raster and layered images

- Nano Banana 3 layer decomposition (transparent PNG layers) through the Gemini adapter.
- Image layers in Icon Compose (`<image>` with inline data URLs, which the sanitizer already
  allows), or vectorising PNG layers through a Recraft vectorize model before import.
- Use layer decomposition to split an existing raster logo into editable pieces.

## Open questions

- Should AI Generate need an active project, or save to a scratch project?
- Default model and a soft per-session spend cap?
- If the Recraft cast does not work through the OpenRouter adapter, is a direct `/images` call
  worth it, given Gemini already gives layered SVG?
- Would the MCP server expose `generate_asset`, so agents use the user's key? (Probably yes, but
  only behind an explicit setting.)
