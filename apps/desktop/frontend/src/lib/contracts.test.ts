/**
 * Go ↔ TypeScript contract for the file APIs and native drop event.
 *
 * The fixture is written by apps/desktop/internal/app/contract_test.go from the real Go
 * handlers. The `SameKeys` checks fail `tsc` when a field is renamed, added or
 * removed on either side; the runtime checks decode the payloads the way the
 * app does. Regenerate the fixture with:
 *   UPDATE_CONTRACTS=1 go test -tags gtk3 -run Contract .   (in apps/desktop)
 */
import { describe, expect, it } from "vite-plus/test";

import contract from "../test/contracts/files.json";
import { type DropPayload, FILES_DROPPED_EVENT, readDropEvent } from "./file-drop-bridge";
import { type FileEntry, type FileRoot, type PickedFile, toFiles } from "./project-files";

type SameKeys<A, B> = [keyof A] extends [keyof B]
  ? [keyof B] extends [keyof A]
    ? true
    : false
  : false;

const rootKeys: SameKeys<(typeof contract.roots.roots)[number], FileRoot> = true;
const entryKeys: SameKeys<(typeof contract.list.entries)[number], FileEntry> = true;
const readKeys: SameKeys<typeof contract.read, PickedFile> = true;
const droppedKeys: SameKeys<typeof contract.dropped.payload, DropPayload> = true;
const droppedFileKeys: SameKeys<(typeof contract.dropped.payload.files)[number], PickedFile> = true;

describe("files API contract", () => {
  it("keeps every hand-written type in step with the Go JSON", () => {
    expect([rootKeys, entryKeys, readKeys, droppedKeys, droppedFileKeys]).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it("decodes a picker read into a File", async () => {
    const [file] = toFiles([contract.read]);
    expect(file?.name).toBe("logo.svg");
    expect(file?.type).toBe("image/svg+xml");
    expect(await file?.text()).toContain("<svg");
  });

  it("decodes the native drop event", async () => {
    expect(contract.dropped.event).toBe(FILES_DROPPED_EVENT);
    const drop = readDropEvent(contract.dropped.payload);
    expect(drop?.decoded.map((file) => file.name)).toEqual(["logo.svg"]);
    expect(drop?.skipped).toEqual(["notes.txt"]);
    expect(await drop?.decoded[0]?.text()).toContain("<svg");
  });
});
