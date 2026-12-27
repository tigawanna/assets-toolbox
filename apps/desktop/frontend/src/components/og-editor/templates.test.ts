import { expect, it } from "vite-plus/test";

import { estimateLines, OG_TEMPLATES } from "./templates";

const LONG = "A much longer headline that still has to fit on the card without spilling over";

it.each(OG_TEMPLATES.map((template) => [template.name, template] as const))(
  "%s keeps its text apart and on the card",
  (_name, template) => {
    for (const title of ["Short", LONG]) {
      for (const [width, height] of [
        [1200, 630],
        [1200, 1200],
      ] as const) {
        const layers = template.create(
          {
            title,
            description: "One clear sentence about it.",
            siteLabel: "example.com",
            imageUrl: "data:image/png;base64,AA==",
          },
          width,
          height,
        );
        const text = (name: string) => {
          const layer = layers.find((item) => item.name === name);
          if (layer?.kind !== "text") throw new Error(`${name} is missing`);
          return layer;
        };
        const headline = text("Headline");
        const needed =
          estimateLines(title, headline.width, headline.fontSize) *
          headline.fontSize *
          headline.lineHeight;
        expect(headline.y).toBeGreaterThanOrEqual(
          text("Site label").y + text("Site label").height - 1,
        );
        expect(headline.y + needed).toBeLessThanOrEqual(text("Description").y + 2);
        expect(text("Description").y + text("Description").height).toBeLessThanOrEqual(height);
        expect(headline.x + headline.width).toBeLessThanOrEqual(width);
        expect(layers.some((layer) => layer.kind === "image")).toBe(true);
      }
    }
  },
);
