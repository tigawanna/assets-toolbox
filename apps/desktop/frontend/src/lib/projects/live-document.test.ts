import { expect, it } from "vite-plus/test";

import { mergeOutsideEdit, sameData } from "./live-document";

it("compares content, not key order or missing fields", () => {
  expect(sameData({ a: 1, b: [{ c: 2 }] }, { b: [{ c: 2 }], a: 1, d: undefined })).toBe(true);
  expect(sameData({ a: [1, 2] }, { a: [1] })).toBe(false);
  expect(sameData({ a: null }, {})).toBe(false);
  expect(sameData([], {})).toBe(false);
});

it("keeps unsaved edits and takes everything else from the outside", () => {
  const base = { title: "Old", plate: "#000000", size: 1, gone: true };
  const mine = { title: "Typed", plate: "#000000", size: 1, gone: true };
  const theirs = { title: "Agent", plate: "#5a0f1c", size: 1, added: 2 };
  expect(mergeOutsideEdit(base, mine, theirs as unknown as typeof base)).toEqual({
    title: "Typed",
    plate: "#5a0f1c",
    size: 1,
    added: 2,
  });
});
