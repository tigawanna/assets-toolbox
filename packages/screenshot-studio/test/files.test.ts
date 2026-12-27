import { describe, expect, it } from "vite-plus/test";

import { uniqueFileNames } from "../src/lib/files";

describe("uniqueFileNames", () => {
  it("keeps names unique when names collide", () => {
    const files = uniqueFileNames([
      { name: "Untitled/01.png", data: "a" },
      { name: "Untitled/01.png", data: "b" },
      { name: "A B/01.png", data: "c" },
      { name: "A B/01.png", data: "d" },
      { name: "A B/01.png", data: "e" },
    ]);

    expect(files.map((file) => file.name)).toEqual([
      "Untitled/01.png",
      "Untitled/01-2.png",
      "A B/01.png",
      "A B/01-2.png",
      "A B/01-3.png",
    ]);
    expect(files.map((file) => file.data)).toEqual(["a", "b", "c", "d", "e"]);
  });
});
