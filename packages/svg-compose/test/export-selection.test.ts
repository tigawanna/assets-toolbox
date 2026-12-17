import { describe, expect, it } from "vite-plus/test";

import { exportFileName, serializeElements } from "../src/doc/export-selection";

const NS = "http://www.w3.org/2000/svg";

function documentWith(markup: string) {
  const svg = document.createElementNS(NS, "svg");
  svg.innerHTML = `<g id="doc">${markup}</g>`;
  document.body.append(svg);
  return svg.querySelector("#doc") as SVGGElement;
}

describe("serializeElements", () => {
  it("keeps the transforms of the groups an object sits in", () => {
    const doc = documentWith(
      `<g id="outer" transform="translate(10 0)"><g id="inner" transform="scale(2)"><rect id="r" width="4" height="4"/></g></g>`,
    );
    const svg = serializeElements({ elements: [doc.querySelector("#r")!], docGroup: doc })!;
    expect(svg).toContain(`<g transform="translate(10 0)"><g transform="scale(2)"><rect id="r"`);
    expect(svg.startsWith(`<svg xmlns="${NS}"`)).toBe(true);
  });

  it("copies referenced gradients into defs and skips children of selected groups", () => {
    const doc = documentWith(
      `<defs><linearGradient id="grad"><stop offset="0"/></linearGradient></defs>` +
        `<g id="icon"><path id="p" fill="url(#grad)" d="M0 0h4v4z"/></g>`,
    );
    const svg = serializeElements({
      elements: [doc.querySelector("#icon")!, doc.querySelector("#p")!],
      docGroup: doc,
    })!;
    expect(svg).toContain(`<defs><linearGradient id="grad">`);
    expect(svg.match(/id="p"/g)).toHaveLength(1);
  });

  it("returns null for an empty selection", () => {
    expect(serializeElements({ elements: [], docGroup: documentWith("") })).toBeNull();
  });
});

describe("exportFileName", () => {
  it("uses the layer name, and the id when another layer shares it", () => {
    const doc = documentWith(
      `<g id="a" data-name="Cat Face.svg"/><g id="b" data-name="Dog"/><g id="c" data-name="Dog"/><path id="d"/>`,
    );
    expect(exportFileName({ element: doc.querySelector("#a")!, docGroup: doc })).toBe(
      "cat-face.svg",
    );
    expect(exportFileName({ element: doc.querySelector("#b")!, docGroup: doc })).toBe("dog-b.svg");
    expect(exportFileName({ element: doc.querySelector("#d")!, docGroup: doc })).toBe("icon-d.svg");
  });
});
