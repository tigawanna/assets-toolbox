import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { deleteTemplate, listTemplates, saveTemplate } from "./client";
import type { TemplateRecord } from "./types";

const template: TemplateRecord = {
  id: "t_0123456789ab",
  tool: "brand",
  name: "Terracotta",
  description: "",
  data: { accent: "#dd8558" },
  createdAt: "2026-01-01T00:00:00.000Z",
};

function mockFetch(response: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status < 400,
    status,
    text: async () => JSON.stringify(response),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  (window as Window & { go?: unknown }).go = { main: { App: {} } };
  localStorage.setItem("assets-toolbox-templates-migrated", "1");
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as Window & { go?: unknown }).go;
  localStorage.clear();
});

describe("global templates client", () => {
  it("lists templates from the native store", async () => {
    const fetchMock = mockFetch({ templates: [template] });
    const result = await listTemplates("brand");

    expect(result).toEqual([template]);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/templates?tool=brand",
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
  });

  it("saves a template through the native API", async () => {
    const fetchMock = mockFetch({ template });
    const result = await saveTemplate({
      tool: "brand",
      name: "Terracotta",
      data: { accent: "#dd8558" },
    });

    expect(result).toEqual(template);
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/api/templates");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      tool: "brand",
      name: "Terracotta",
      description: "",
      data: { accent: "#dd8558" },
    });
  });

  it("deletes by id", async () => {
    const fetchMock = mockFetch({ ok: true });
    await deleteTemplate(template.id);

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/templates/${template.id}`,
      expect.objectContaining({ method: "DELETE" }),
    );
  });
});
