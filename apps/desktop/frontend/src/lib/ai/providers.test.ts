import { describe, expect, it } from "vite-plus/test";

import { queueComposeImport, takeComposeImports } from "./handoff";
import { AI_PROVIDERS, buildPrompt, describeAiError, pickFiles, sniffMime } from "./providers";

const svgBase64 = btoa('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>');
const pngBase64 = btoa("\x89PNG\r\n\x1a\nrest");

describe("pickFiles", () => {
  it("prefers the SVG and drops the PNG preview", () => {
    const files = pickFiles(
      {
        id: "1",
        model: "gemini-nano-banana-3",
        images: [
          { b64Json: pngBase64, contentType: "image/png" },
          { b64Json: svgBase64, contentType: "image/svg+xml" },
        ],
      },
      "A Rocket Icon!",
    );
    expect(files).toEqual([
      { name: "a-rocket-icon.svg", mime: "image/svg+xml", base64: svgBase64 },
    ]);
  });

  it("sniffs unlabelled images, as the OpenRouter adapter returns them", () => {
    const files = pickFiles(
      {
        id: "1",
        model: "m",
        images: [{ b64Json: pngBase64 }, { url: `data:image/png;base64,${pngBase64}` }],
      },
      "",
    );
    expect(files.map((file) => [file.name, file.mime])).toEqual([
      ["ai-asset.png", "image/png"],
      ["ai-asset-2.png", "image/png"],
    ]);
  });

  it("recognises SVG without a content type", () => {
    expect(sniffMime(svgBase64)).toBe("image/svg+xml");
    expect(sniffMime(btoa("not an image"))).toBeNull();
  });
});

describe("providers", () => {
  it("offers Gemini SVG and OpenRouter models", () => {
    const gemini = AI_PROVIDERS.find((provider) => provider.id === "gemini");
    expect(gemini?.models.some((model) => model.output === "svg")).toBe(true);
    expect(
      AI_PROVIDERS.find((provider) => provider.id === "openrouter")?.models.length,
    ).toBeGreaterThan(0);
  });

  it("explains common provider errors", () => {
    expect(describeAiError({ statusCode: 401, message: "nope" })).toMatch(/key/);
    expect(describeAiError({ statusCode: 402 })).toMatch(/credit/);
    expect(describeAiError(new Error("Rate limit exceeded"))).toMatch(/Rate limited/);
  });
});

describe("compose hand-off", () => {
  it("hands files to one project once", () => {
    const file = new File(["<svg/>"], "a.svg", { type: "image/svg+xml" });
    queueComposeImport("p_000000000001", [file]);
    expect(takeComposeImports("p_000000000002")).toEqual([]);
    expect(takeComposeImports("p_000000000001")).toEqual([file]);
    expect(takeComposeImports("p_000000000001")).toEqual([]);
  });
});

describe("buildPrompt", () => {
  it("stays a plain string without references", () => {
    expect(buildPrompt("a rocket")).toBe("a rocket");
  });

  it("puts reference images before the instruction", () => {
    expect(buildPrompt("in this style", [{ mime: "image/png", base64: "AAAA" }])).toEqual([
      {
        type: "image",
        source: { type: "data", value: "AAAA", mimeType: "image/png" },
        metadata: { role: "reference" },
      },
      { type: "text", content: "in this style" },
    ]);
  });
});
