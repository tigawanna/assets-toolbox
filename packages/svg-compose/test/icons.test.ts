import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { ExportIcon, ImportIcon } from "../src/components/icons";

describe("transfer icons", () => {
  it("uses a down arrow for save/export and an up arrow for import", () => {
    const save = renderToStaticMarkup(createElement(ExportIcon));
    const upload = renderToStaticMarkup(createElement(ImportIcon));

    expect(save).toContain("M12 3v11m0 0l-4-4m4 4l4-4");
    expect(save).toContain("M4 17v3h16v-3");
    expect(upload).toContain("M12 20V9m0 0l-4 4m4-4l4 4");
    expect(upload).toContain("M4 5h16");
  });
});
