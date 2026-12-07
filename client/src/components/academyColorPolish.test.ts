import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("./academyColorPolish.css", import.meta.url)), "utf8");
const root = postcss.parse(css);
const palette = (selector: string) => {
  const values: Record<string, string> = {};
  root.walkRules(rule => {
    if (!rule.parent || rule.parent.type !== "root" || rule.selector !== selector) return;
    rule.walkDecls(decl => { values[decl.prop] = decl.value; });
  });
  return values;
};
const luminance = (hex: string) => {
  const values = [1, 3, 5].map(start => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
};
const contrast = (a: string, b: string) => {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + .05) / (values[1] + .05);
};

describe("Academy shell color polish boundaries", () => {
  it("scopes every selector to the Academy root, never shared controls or another route", () => {
    root.walkRules(rule => {
      for (const selector of rule.selectors) expect(selector.trim()).toMatch(/^\.claims-academy\.academy-color-polish(?:\b|\[)/);
    });
  });

  it("does not change player styles, legacy controls, geometry, animation or shared Academy tokens", () => {
    root.walkRules(rule => {
      expect(rule.selector).not.toMatch(/\.ca-(?:player|tool-player|tool-video|video-workspace|video-surface|legacy|team|module-frame)\b/);
    });
    root.walkDecls(decl => {
      expect(decl.prop).not.toMatch(/^--ca-/);
      expect(decl.prop).not.toMatch(/^(?:display|position|inset|top|right|bottom|left|width|height|min-width|min-height|max-width|max-height|padding|margin|gap|grid|flex|overflow|transform|animation|transition|pointer-events|visibility)/);
    });
  });

  it.each([
    ".claims-academy.academy-color-polish",
    '.claims-academy.academy-color-polish[data-theme="dark"]',
    '.claims-academy.academy-color-polish[data-theme="high-contrast"]',
  ])("retains readable text and accent contrast in %s", selector => {
    const colors = { ...palette(".claims-academy.academy-color-polish"), ...palette(selector) };
    for (const foreground of ["ink", "muted", "teal", "violet", "blue", "orange"]) {
      expect(contrast(colors[`--academy-${foreground}`], colors["--academy-card"])).toBeGreaterThanOrEqual(4.5);
    }
    for (const accent of ["teal", "violet", "blue", "orange"]) {
      expect(contrast(colors[`--academy-${accent}`], colors["--academy-on-accent"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors[`--academy-${accent}`], colors[`--academy-${accent}-soft`])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("provides warm white, distinct white cards, all four track accents, visible focus and forced colors", () => {
    const colors = palette(".claims-academy.academy-color-polish");
    expect(colors["--academy-canvas"]).toBe("#fffcf7");
    expect(colors["--academy-card"]).toBe("#ffffff");
    expect(new Set(["teal", "violet", "blue", "orange"].map(accent => colors[`--academy-${accent}`])).size).toBe(4);
    expect(css).toContain(".ca-track > summary:focus-visible");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("--academy-canvas: Canvas");
  });
});
