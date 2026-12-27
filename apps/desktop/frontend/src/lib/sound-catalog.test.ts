import { readFileSync } from "node:fs";
import { SOUND_META } from "@tigawanna/cabra-sound";
import { expect, it } from "vite-plus/test";

// Go cannot read the sound package, so agents search a copy of its list.
it("keeps the agent's sound list in step with the sound package", () => {
  const catalog = JSON.parse(readFileSync("../internal/soundgen/catalog.json", "utf8")) as Array<{
    name: string;
  }>;
  expect(catalog.map((sound) => sound.name)).toEqual(Object.keys(SOUND_META));
});
