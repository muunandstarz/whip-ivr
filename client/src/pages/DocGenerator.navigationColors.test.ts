import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./DocGenerator.tsx", import.meta.url), "utf8");
const root = postcss.parse(readFileSync(new URL("../index.css", import.meta.url), "utf8"));
const navigationRules: postcss.Rule[] = [];
root.walkRules(rule => {
  if (rule.selector.includes("docgen-navigation")) navigationRules.push(rule);
});
const mediaFor = (node: postcss.Node) => {
  const media: string[] = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "atrule" && (parent as postcss.AtRule).name === "media") media.push((parent as postcss.AtRule).params);
  }
  return media;
};
const declarations = (rule: postcss.Rule) => Object.fromEntries(rule.nodes.filter((node): node is postcss.Declaration => node.type === "decl").map(node => [node.prop, node.value]));
const ruleFor = (selector: string) => {
  const rule = navigationRules.find(rule => rule.selector === selector && !mediaFor(rule).some(media => media.includes("forced-colors")));
  expect(rule, selector).toBeDefined();
  return rule!;
};
const base = declarations(ruleFor(".docgen-navigation"));
const theme = (selector?: string) => ({ ...base, ...(selector ? declarations(ruleFor(selector)) : {}) });
const luminance = (hex: string) => {
  const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return channels.reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};

describe("Document Generator inner navigation presentation", () => {
  it("labels and scopes both navigation surfaces without replacing their existing controls", () => {
    expect(source).toMatch(/<aside aria-label="Document Generator navigation" className="docgen-navigation hidden md:flex/);
    expect(source).toContain('<nav aria-label="Document Generator forms"');
    expect(source).toMatch(/role="navigation" aria-label="Document Generator mobile navigation" className="docgen-navigation md:hidden/);
    expect(source).toContain('htmlFor="docgen-mobile-form"');
    expect(source).toContain('id="docgen-mobile-form" className="docgen-nav-select');
    expect(source.match(/aria-current=\{isActive \? "page" : undefined\}/g)).toHaveLength(2);
    expect(source.match(/aria-expanded=\{showMyDocs\}/g)).toHaveLength(2);
    expect(source.match(/aria-expanded=\{showSharedTemplates\}/g)).toHaveLength(2);
  });

  it("keeps every navigation rule and color token screen-only and scoped to the inner navigation", () => {
    expect(navigationRules.length).toBeGreaterThan(15);
    for (const rule of navigationRules) {
      expect(mediaFor(rule).some(media => media.includes("screen")), rule.selector).toBe(true);
      expect(mediaFor(rule).some(media => media.includes("print")), rule.selector).toBe(false);
      expect(rule.selector).not.toMatch(/ClaimsDesk|document-neutral|docgen-form|docgen-preview/);
    }
    root.walkDecls(/^--docgen-nav-/, declaration => {
      expect(declaration.parent?.type).toBe("rule");
      expect((declaration.parent as postcss.Rule).selector).toContain(".docgen-navigation");
      expect(mediaFor(declaration).some(media => media.includes("screen"))).toBe(true);
    });
  });

  it("uses a light blue surface, cobalt labels and white active rows, including in the teal dark theme", () => {
    expect(base["--docgen-nav-surface"]).toBe("#e8f7fb");
    expect(base["--docgen-nav-heading"]).toBe("#1d4ed8");
    for (const palette of [theme(), theme(".dark .docgen-navigation")]) {
      expect(palette["--docgen-nav-active"]).toBe("#ffffff");
      expect(palette["--docgen-nav-active-text"]).toBe("#1d4ed8");
    }
    expect(theme(".dark .docgen-navigation")["--docgen-nav-surface"]).toBe("#153e48");
    const activeRule = navigationRules.find(rule => rule.selector.includes('.docgen-nav-item:is([aria-current="page"], [aria-expanded="true"])'))!;
    expect(declarations(activeRule)).toMatchObject({
      "background-color": "var(--docgen-nav-active)",
      color: "var(--docgen-nav-active-text)",
      "border-color": "var(--docgen-nav-active-text)",
      "box-shadow": "inset 3px 0 0 var(--docgen-nav-active-text)",
    });
  });

  it.each([undefined, ".dark .docgen-navigation", ".high-contrast .docgen-navigation"])("meets AA text and visible control/focus contrast for %s", selector => {
    const palette = theme(selector);
    const token = (name: string) => palette[`--docgen-nav-${name}`];
    for (const [ink, surface] of [
      ["text", "surface"], ["text", "panel"], ["text", "hover"],
      ["heading", "surface"], ["heading", "panel"], ["active-text", "active"],
      ["badge-text", "badge"], ["notice", "panel"],
    ]) expect(contrast(token(ink), token(surface)), `${selector ?? "light"}: ${ink}/${surface}`).toBeGreaterThanOrEqual(4.5);
    // The outline is offset outside the white active row, on the rail/panel.
    for (const surface of ["surface", "panel", "hover"]) {
      expect(contrast(token("focus"), token(surface))).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(token("line"), token("panel"))).toBeGreaterThanOrEqual(3);
    // A selected row is distinguished by either its boundary or its surface.
    expect(Math.max(contrast(token("active-text"), token("surface")), contrast(token("active"), token("surface")))).toBeGreaterThanOrEqual(3);
  });

  it("keeps long mobile labels wrap-safe, select width constrained, and keyboard focus explicit", () => {
    expect(declarations(ruleFor(".docgen-navigation :is(span, summary, label)"))).toMatchObject({
      "min-width": "0", "white-space": "normal", "overflow-wrap": "anywhere",
    });
    expect(declarations(ruleFor(".docgen-navigation .docgen-nav-select"))["max-width"]).toBe("100%");
    expect(declarations(ruleFor(".docgen-navigation :is(button, a, select, summary):focus-visible"))).toMatchObject({
      outline: "3px solid var(--docgen-nav-focus)", "outline-offset": "2px",
    });
    expect(declarations(ruleFor(".docgen-navigation .docgen-nav-resources button:disabled"))).toMatchObject({
      "border-style": "dashed", cursor: "not-allowed", opacity: "1",
    });
  });

  it("defers to system colors in forced-color mode without disabling system adjustments", () => {
    const forcedRules = navigationRules.filter(rule => mediaFor(rule).some(media => media.includes("forced-colors: active")));
    expect(forcedRules).toHaveLength(3);
    expect(declarations(forcedRules[0])).toMatchObject({
      "--docgen-nav-surface": "Canvas", "--docgen-nav-text": "CanvasText",
      "--docgen-nav-heading": "LinkText", "--docgen-nav-active": "Highlight",
      "--docgen-nav-active-text": "HighlightText", "forced-color-adjust": "auto",
    });
    expect(forcedRules.some(rule => declarations(rule).outline === "3px solid Highlight")).toBe(true);
    expect(forcedRules.some(rule => declarations(rule).color === "GrayText")).toBe(true);
  });
});
