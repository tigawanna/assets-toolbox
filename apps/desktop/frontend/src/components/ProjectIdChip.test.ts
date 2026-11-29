import { describe, expect, it } from "vite-plus/test";

import { agentProjectPrompt } from "./ProjectIdChip";
import type { ProjectId } from "../lib/projects/types";

const id = "p_c8e9b143c416" as ProjectId;

describe("agentProjectPrompt", () => {
  it("includes the project folder when one is available", () => {
    const prompt = agentProjectPrompt(id, "studio", "/home/dennis/Desktop/code/snipper");

    expect(prompt).toContain(`project ${id}`);
    expect(prompt).toContain("/home/dennis/Desktop/code/snipper");
    expect(prompt).toContain("/home/dennis/Desktop/code/snipper/.assets-toolbox");
    expect(prompt).toContain('tool="studio"');
  });

  it("still works without a folder", () => {
    const prompt = agentProjectPrompt(id);

    expect(prompt).toContain(`projectId="${id}"`);
    expect(prompt).not.toContain(".assets-toolbox");
  });
});
