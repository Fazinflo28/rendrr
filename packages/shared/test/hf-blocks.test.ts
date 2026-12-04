import { describe, expect, it } from "vitest";
import { HF_BLOCKS, hfBlockHtml, hfBlockParams, PLACEHOLDER_LOGO } from "../src";

const b = { name: "demo", title: "Demo", about: "", tags: [], size: [1920, 1080] as [number, number], seconds: 4, file: "demo.html", assets: ["assets/hyperframes-logo.svg", "assets/card.jpg"],
  vars: [{ id: "title", type: "string", label: "Title", default: "Hello" }, { id: "logo", type: "image", label: "Logo", default: "placeholder:logo" }] };
const page = `<!doctype html><html><head><link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet"><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script></head>
<body><div data-composition-id="demo" data-start="0" data-duration="4"><div class="clip" data-start="1" data-duration="2"></div><img src="assets/card.jpg"><img src="./assets/hyperframes-logo.svg"></div></body></html>`;

describe("HyperFrames blocks", () => {
  it("catalog has playable blocks with no maker brand left in the words", () => {
    expect(HF_BLOCKS.length).toBeGreaterThan(50);
    for (const x of HF_BLOCKS) expect(JSON.stringify(x.vars) + x.about).not.toMatch(/hyper\s?frames|heygen/i);
  });
  it("puts GSAP and the pictures in, drops network fonts, and adds the clock shim", () => {
    const h = hfBlockHtml(page, b, { gsap: "/*GSAP*/", assets: { "assets/card.jpg": "data:image/jpeg;base64,AAA", "assets/hyperframes-logo.svg": "data:x" } });
    expect(h).not.toMatch(/cdn\.jsdelivr|fonts\.googleapis/);
    expect(h).toContain("/*GSAP*/");
    expect(h).toContain('src="data:image/jpeg;base64,AAA"');
    expect(h).toContain(`src="${PLACEHOLDER_LOGO}"`);
    expect(h).toContain("window.renderFrame=");
    expect(h.indexOf("window.renderFrame=")).toBeLessThan(h.indexOf("<body>"));
    expect(h).toMatch(/Apache License 2\.0/);
  });
  it("params are the variables' defaults", () => {
    expect(hfBlockParams(b)).toEqual({ title: "Hello", logo: "placeholder:logo" });
  });
});
