import { describe, expect, it } from "vite-plus/test";

import { projectNameFromFolder } from "./folder-name";

describe("projectNameFromFolder", () => {
  it("takes the last folder name, not the full path", () => {
    expect(projectNameFromFolder("/home/me/work/acme-app")).toBe("acme-app");
    expect(projectNameFromFolder("/home/me/work/acme-app/")).toBe("acme-app");
    expect(projectNameFromFolder("C:\\Users\\me\\Acme App")).toBe("Acme App");
  });

  it("has no name for a filesystem root", () => {
    expect(projectNameFromFolder("/")).toBe("");
    expect(projectNameFromFolder("C:\\")).toBe("");
    expect(projectNameFromFolder("")).toBe("");
  });
});
