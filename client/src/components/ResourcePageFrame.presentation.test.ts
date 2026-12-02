import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
const css = readFileSync(resolve(__dirname, "resourcePresentation.css"), "utf8");
const frame = readFileSync(resolve(__dirname, "ResourcePageFrame.tsx"), "utf8");
const directory = readFileSync(resolve(__dirname, "../pages/kb/MarketsAndPolicy.tsx"), "utf8");
describe("Bounded resource presentation", () => {
  it("uses a dedicated wider shell with modest responsive gutters, not an edge-to-edge global change", () => {
    expect(frame).toContain('import "./resourcePresentation.css"');
    expect(css).toContain("max-width: 1600px");
    expect(css).toContain("padding-inline: 12px");
    expect(css).toContain("padding-inline: 16px");
    expect(css).toContain("padding-inline: 20px");
    expect(css).not.toMatch(/(?:^|\n)(?:html|body|:root|input|button|main|form|\.container)\s*[{,]/);
    expect(css).not.toContain("!important");
  });
  it("retains explicit dark, high-contrast and forced-color states without motion or fixed card heights", () => {
    expect(css).toContain(".dark .resource-page-frame");
    expect(css).toContain(".high-contrast .resource-page-frame");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("@media (max-width: 399px)");
    expect(css).toContain(":focus-visible");
    expect(css).not.toMatch(/animation:|transition:|overflow:\s*hidden|height:\s*\d{3}px/);
  });
  it("visibly groups directory states and coverage facts without changing local data or workflows", () => {
    expect(directory).toContain('aria-label={`${state} markets`}');
    expect(directory).toContain("directory-state-heading");
    expect(directory).toContain("directory-fact-grid");
    expect(directory).toContain("directory-rule-context");
    expect(directory).toContain("directory-coverage-periods");
    expect(css).not.toMatch(/total-recon.*(?:input|textarea)|\.directory-panel\s+(?:input|textarea)/);
  });
});
