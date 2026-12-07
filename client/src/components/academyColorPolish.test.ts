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

describe("Academy editorial shell boundaries", () => {
  it("scopes every selector to the Academy root, never shared controls or another route", () => {
    root.walkRules(rule => {
      for (const selector of rule.selectors) expect(selector.trim()).toMatch(/^\.claims-academy\.academy-color-polish(?:\b|\[)/);
    });
  });

  it("does not change player styles, legacy controls, interaction behavior or shared Academy tokens", () => {
    root.walkRules(rule => {
      expect(rule.selector).not.toMatch(/\.ca-(?:player|tool-player|tool-video|video-workspace|video-surface|legacy|team|module-frame)\b/);
      expect(rule.selector).not.toMatch(/::(?:before|after)/);
    });
    root.walkDecls(decl => {
      expect(decl.prop).not.toMatch(/^--ca-/);
      expect(decl.prop).not.toMatch(/^(?:position|inset|top|left|z-index|overflow|transform|animation|transition|pointer-events|visibility|content)$/);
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

  it("uses a crisp white canvas, cool neutral borders and colorful accents without a beige page background", () => {
    const colors = palette(".claims-academy.academy-color-polish");
    expect(colors["--academy-canvas"]).toBe("#ffffff");
    expect(colors["--academy-card"]).toBe("#ffffff");
    expect(colors["--academy-line"]).toBe("#e2e8f0");
    expect(css).not.toMatch(/#(?:fffcf7|e5ded5|573a1b)/i);
    expect(new Set(["teal", "violet", "blue", "orange"].map(accent => colors[`--academy-${accent}`])).size).toBe(4);
    expect(css).toContain(".ca-track > summary:focus-visible");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("--academy-canvas: Canvas");
  });

  it("delivers material hierarchy, continuation and discovery refinement without hiding catalog content", () => {
    expect(css).toContain(".ca-hero-compact h1");
    expect(css).toContain("font-size: clamp(29px, 2.8vw, 39px)");
    expect(css).toContain("grid-template-columns: minmax(0, .9fr) minmax(0, 1.6fr)");
    expect(css).toContain(".ca-continue-icon");
    expect(css).toContain(".ca-track-heading .ca-track-identity");
    expect(css).toContain(".aw-view-options");
    expect(css).toContain("@media (max-width: 600px)");
    root.walkDecls("display", decl => expect(decl.value).not.toBe("none"));
  });
});
