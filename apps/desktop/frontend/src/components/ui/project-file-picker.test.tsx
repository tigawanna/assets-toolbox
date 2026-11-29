import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { ProjectFilePicker } from "./project-file-picker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("project file picker", () => {
  it("browses allowed roots and returns the selected image", async () => {
    const bodies: Record<string, unknown> = {
      "/api/files/roots": {
        roots: [
          { id: "project", label: "Project folder", path: "/projects/demo" },
          { id: "pictures", label: "Pictures", path: "/home/user/Pictures" },
        ],
      },
      "/api/files/list": {
        path: "",
        entries: [
          { name: "exports", path: "exports", type: "dir" },
          { name: "notes.txt", path: "notes.txt", type: "file" },
          { name: "logo.png", path: "logo.png", type: "file", mime: "image/png" },
        ],
      },
      "/api/files/read": {
        name: "logo.png",
        mime: "image/png",
        dataURL: "data:image/png;base64,AAEC",
      },
    };
    const requests: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        requests.push(url);
        const path = new URL(url, "http://localhost").pathname;
        return { ok: true, json: async () => bodies[path] };
      }),
    );

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onPick = vi.fn();
    await act(async () => {
      root.render(
        createElement(ProjectFilePicker, {
          options: { accept: "images", multiple: false },
          onCancel: vi.fn(),
          onPick,
        }),
      );
    });

    // The current project folder is the first root shown.
    expect(host.textContent).toContain("Project folder");
    expect(host.textContent).toContain("logo.png");
    expect(requests.some((url) => url.startsWith("/api/files/list?root=project"))).toBe(true);

    const logo = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "logo.png",
    );
    await act(async () => {
      logo?.click();
    });

    const importButton = Array.from(host.querySelectorAll("button")).find((button) =>
      button.textContent?.startsWith("Import"),
    );
    await act(async () => {
      importButton?.click();
    });

    expect(onPick).toHaveBeenCalledWith([
      { name: "logo.png", mime: "image/png", dataURL: "data:image/png;base64,AAEC" },
    ]);
    expect(requests.some((url) => url.includes("path=logo.png"))).toBe(true);
    root.unmount();
  });
});
