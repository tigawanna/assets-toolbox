import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { dispatchDroppedFiles } from "./file-drop-bridge";
import { toFiles } from "./project-files";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("native file drop bridge", () => {
  it("decodes the Go dataURL payload into File objects", async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    const [file] = toFiles([
      {
        name: "logo.svg",
        mime: "image/svg+xml",
        dataURL: `data:image/svg+xml;base64,${btoa(svg)}`,
      },
    ]);
    expect(file?.name).toBe("logo.svg");
    expect(file?.type).toBe("image/svg+xml");
    expect(await file?.text()).toBe(svg);
  });

  it("re-dispatches a bubbling drop event carrying the files to the element under the cursor", () => {
    const zone = document.createElement("section");
    const child = document.createElement("div");
    zone.append(child);
    document.body.append(zone);
    document.elementFromPoint = vi.fn(() => child);

    let received: File[] = [];
    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      received = Array.from((event as DragEvent).dataTransfer?.files ?? []);
    });

    const file = new File(["<svg/>"], "a.svg", { type: "image/svg+xml" });
    dispatchDroppedFiles([file], 10, 20);
    expect(received.map((entry) => entry.name)).toEqual(["a.svg"]);
  });
});
