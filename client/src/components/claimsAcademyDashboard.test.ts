import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("./claimsAcademy.css", import.meta.url)), "utf8");
const dashboard = postcss.parse(css.slice(css.indexOf("/* Academy dashboard,")));
const rulesFor = (selector: string, media?: string) => {
  const values: Record<string, string> = {};
  dashboard.walkRules(rule => {
    if (rule.selector !== selector) return;
    const parent = rule.parent;
    if (media ? parent?.type !== "atrule" || parent.params !== media : parent?.type !== "root") return;
    rule.walkDecls(decl => { values[decl.prop] = decl.value; });
  });
  return values;
};
const base = ".claims-academy .ca-dashboard.ca-clean.ca-inner";

describe("Academy white dashboard layout boundaries", () => {
  it("scopes every added selector to the Academy dashboard without changing the persistent workspace", () => {
    dashboard.walkRules(rule => {
      for (const selector of rule.selectors) expect(selector.trim()).toMatch(/^\.claims-academy(?:\[data-theme="(?:dark|high-contrast)"\])? \.ca-dashboard\.ca-clean\.ca-inner\b/);
      expect(rule.selector).not.toMatch(/\.ca-(?:player|tool-player|tool-video|video-workspace|video-surface|module-frame)\b/);
    });
    expect(css.slice(css.indexOf("/* Academy dashboard,"))).not.toMatch(/#(?:f6efe5|fff1e3|ad4d09|8b5b30)\b/i);
  });

  it("keeps all lessons and videos reachable when the left-library/right-rail layout stacks", () => {
    expect(rulesFor(`${base} .ca-learning-layout`)["grid-template-columns"]).toBe("minmax(0, 1fr) minmax(280px, 320px)");
    expect(rulesFor(`${base} .ca-learning-layout`, "(max-width: 900px)")["grid-template-columns"]).toBe("minmax(0, 1fr)");
    expect(rulesFor(`${base} .ca-module-library .ca-track .ca-module-row`)["flex-wrap"]).toBe("nowrap");
    expect(rulesFor(`${base} .ca-module-library .ca-track .ca-module-row h4`)["white-space"]).toBe("nowrap");
    expect(rulesFor(`${base} .ca-module-library .ca-track .ca-module-row h4`, "(max-width: 600px)")["white-space"]).toBe("normal");
    dashboard.walkDecls("display", decl => {
      if (decl.value === "none") expect(decl.parent?.type === "rule" ? decl.parent.selector : "").toMatch(/\.ca-continue-art$|\.ca-row-time svg$/);
    });
  });

  it("isolates the optional hosted image in decorative art and suppresses it for accessible alternate modes", () => {
    expect(rulesFor(`${base} .ca-continue-art`)["background-image"]).toBe("var(--academy-hero-image, none)");
    expect(rulesFor(`${base} .ca-continue-art`, "(max-width: 600px)").display).toBe("none");
    expect(rulesFor(`${base} .ca-continue-art`, "(forced-colors: active)")["background-image"]).toBe("none");
    expect(css).toContain('.claims-academy[data-theme="dark"] .ca-dashboard.ca-clean.ca-inner .ca-continue-art');
    expect(css).toContain('.claims-academy[data-theme="high-contrast"] .ca-dashboard.ca-clean.ca-inner .ca-continue-art { background-image: none; }');
    expect(rulesFor(base, "(forced-colors: active)")["--ad-ink"]).toBe("CanvasText");
    expect(css).toContain("outline: 3px solid var(--ad-blue)");
    const component = readFileSync(fileURLToPath(new URL("./ClaimsAcademy.tsx", import.meta.url)), "utf8");
    expect(component).toContain('className="ca-continue-art" aria-hidden="true"');
    expect(component).toContain("/manus-storage/public/academy-learning-hero-20261207_26a298fd.webp");
    expect(component).not.toMatch(/<img\b|<video\b/);
  });
});
