import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postcss, { type AnyNode, type Rule } from "postcss";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";

const local = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8");
const theme = postcss.parse(local("./AvowTheme.css"));
const sheets = [
  "./AvowTheme.css",
  "./CompanyAvowIntro.css",
  "./CompanyAvowWorkspace.css",
  "./AvowCompactEditor.css",
  "./CompanyAvowRecipientsSidebar.css",
  "../../pages/AvowPrint.css",
];
const rules: Rule[] = [];
theme.walkRules(rule => { rules.push(rule); });
const declarations = (rule: Rule) =>
  Object.fromEntries(rule.nodes.flatMap(node =>
    node.type === "decl" ? [[node.prop, node.value]] : []
  ));
const screenScoped = (rule: Rule) => {
  for (let parent: AnyNode | undefined = rule.parent; parent; parent = parent.parent) {
    if (parent.type === "atrule" && parent.name === "media" && /^screen(?:\s|$)/.test(parent.params)) return true;
  }
  return false;
};
const protectedSelector = [
  ".avow-sign__document",
  ".avow-sign__paper",
  '[role="dialog"]',
  "[data-avow-signature-input]",
  '[aria-label="Your signature toolbar"]',
  '[aria-label="Your initials toolbar"]',
];

describe("Avow screen theme CSS structure and scope (not visual regression)", () => {
  it.each(sheets)("parses %s as CSS without adding PDF transforms or assets", path => {
    const ast = postcss.parse(local(path));
    expect(ast.nodes.length).toBeGreaterThan(0);
    ast.walkDecls(decl => {
      expect(decl.prop).not.toMatch(/^(?:filter|backdrop-filter)$/);
      expect(decl.value).not.toMatch(/\b(?:invert|url)\(/);
    });
  });

  it("keeps all shared toggle/public theme rules inside screen media and product scope", () => {
    for (const rule of rules) {
      expect(screenScoped(rule), rule.selector).toBe(true);
      expect(rule.selector).toMatch(/\.avow-(?:sign|theme-toggle)/);
      expect(rule.selector).not.toMatch(/(?:^|,)\s*(?:html|body|:root|\.dark)\s*(?:,|$)/);
    }
    theme.walkAtRules(rule => {
      expect(rule.name).not.toBe("import");
      if (rule.name === "media") expect(rule.params).not.toMatch(/\bprint\b/);
    });
    expect(local("./AvowTheme.css")).not.toMatch(/\b(?:canvas|iframe)\s*\{/);
  });

  it("reserves a nonshrinking 44px toggle target with keyboard, motion and forced-color rules", () => {
    const base = declarations(rules.find(rule => rule.selector === ".avow-theme-toggle")!);
    expect(base).toMatchObject({ width: "44px", height: "44px", "min-width": "44px", "min-height": "44px", flex: "0 0 44px" });
    expect(declarations(rules.find(rule => rule.selector === ".avow-theme-toggle:focus-visible")!)).toMatchObject({ outline: "3px solid #35619b", "outline-offset": "3px" });
    expect(rules.some(rule => declarations(rule).transition === "none")).toBe(true);
    expect(rules.some(rule => declarations(rule)["outline-color"] === "Highlight")).toBe(true);
  });

  it("overrides the forced-light public root locally but restores paper inheritance", () => {
    const root = declarations(rules.find(rule => rule.selector === ".dark .avow-sign")!);
    expect(root).toMatchObject({ "color-scheme": "dark", "background-color": "#080f20", color: "#e8edf7", "--foreground": "#e8edf7" });
    const paper = rules.find(rule => rule.selector.startsWith(".avow-sign :is(.avow-sign__document"))!;
    expect(declarations(paper)).toMatchObject({ "color-scheme": "light", "background-color": "#ffffff", color: "#0f172a", "--foreground": "#0f172a" });
    for (const boundary of protectedSelector) expect(paper.selector).toContain(boundary);
  });

  it("matches dark chrome utility adapters but no protected root or descendant, even with identical classes", () => {
    const window = new Window();
    const document = window.document;
    const classes = "probe bg-white bg-slate-50 bg-slate-100 text-slate-500 text-slate-600 text-slate-700 text-slate-800 text-slate-900 text-slate-950 border-slate-200 border-slate-300 text-blue-700 text-blue-800 text-red-700 text-red-800 text-amber-800 text-amber-900 text-teal-700 text-teal-800 bg-red-50 bg-amber-50 bg-teal-50";
    document.body.innerHTML = `<div class="dark"><div class="avow-sign"><div data-chrome class="${classes}"></div>${protectedSelector.map((selector, index) => {
      const attribute = selector.startsWith(".") ? `class="${selector.slice(1)} ${classes}"` : `${selector.slice(1, -1)} class="${classes}"`;
      return `<section data-boundary="${index}" ${attribute}><div><span class="${classes}">Paper ink</span></div></section>`;
    }).join("")}</div></div>`;
    const chrome = document.querySelector("[data-chrome]")!;
    const adapters = rules.filter(rule => rule.selector.includes(":not(:where("));
    expect(adapters.length).toBeGreaterThan(10);
    for (const rule of adapters) {
      for (const boundary of protectedSelector) {
        expect(rule.selector, `missing root exclusion in ${rule.selector}`).toContain(boundary);
        expect(rule.selector, `missing descendant exclusion in ${rule.selector}`).toContain(`${boundary} *`);
      }
      // Happy DOM ignores ancestor combinators nested in :not(). Decompose
      // this explicit guard list and match each valid selector independently;
      // this tests structure/DOM boundaries, not browser rendering or contrast.
      const guardStart = rule.selector.indexOf(":not(:where(");
      const candidateSelector = rule.selector.slice(0, guardStart);
      const guards = rule.selector.slice(guardStart + ":not(:where(".length, -2).split(",").map(selector => selector.trim());
      const matches = Array.from(document.querySelectorAll(candidateSelector)).filter(node => !guards.some(selector => node.matches(selector)));
      expect(matches.some(node => node.closest("[data-boundary]")), rule.selector).toBe(false);
      if (!rule.selector.includes(":hover") && !rule.selector.includes(":focus-visible")) {
        expect(matches, rule.selector).toContain(chrome);
      }
    }
    document.querySelector(".dark")!.classList.remove("dark");
    for (const rule of adapters) expect(document.querySelectorAll(rule.selector)).toHaveLength(0);
  });

  it("keeps company mobile account actions visible and bounds the brand instead", () => {
    const workspace = postcss.parse(local("./CompanyAvowWorkspace.css"));
    const mobileRules: Rule[] = [];
    workspace.walkAtRules("media", media => {
      if (media.params === "(max-width: 400px)") media.walkRules(rule => { mobileRules.push(rule); });
    });
    expect(mobileRules.some(rule => declarations(rule).width === "88px")).toBe(true);
    expect(mobileRules.some(rule => declarations(rule)["flex-wrap"] === "wrap")).toBe(true);
    for (const rule of mobileRules) expect(declarations(rule).display).not.toBe("none");
    const intro = local("./CompanyAvowIntro.css");
    expect(intro).toContain(".company-avow-intro__header-actions");
    expect(intro).toContain("grid-template-columns: minmax(0, 1fr) max-content");
  });

  it("only adds source-preparation and recipient dark rules, not document selectors", () => {
    const compact = postcss.parse(local("./AvowCompactEditor.css"));
    compact.walkRules(rule => {
      if (rule.selector.includes(".dark")) {
        expect(screenScoped(rule)).toBe(true);
        expect(rule.selector).toContain(".avow-compact-editor");
        expect(rule.selector).not.toMatch(/(?:pdf|canvas|composition|signature|document-page)/i);
      }
    });
  });
});
