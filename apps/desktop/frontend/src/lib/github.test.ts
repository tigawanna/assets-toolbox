import { describe, expect, it } from "vite-plus/test";

import { buildIssueUrl } from "./github";

describe("GitHub feedback links", () => {
  it("prefills the issue title, body and label", () => {
    const url = new URL(
      buildIssueUrl({
        title: "  Export crashes on SVG  ",
        body: "Open a file, then export.\n\nExpected a download.",
        label: "bug",
      }),
    );
    expect(url.origin + url.pathname).toBe(
      "https://github.com/tigawanna/assets-toolbox/issues/new",
    );
    expect(url.searchParams.get("title")).toBe("Export crashes on SVG");
    expect(url.searchParams.get("body")).toBe("Open a file, then export.\n\nExpected a download.");
    expect(url.searchParams.get("labels")).toBe("bug");
  });
});
