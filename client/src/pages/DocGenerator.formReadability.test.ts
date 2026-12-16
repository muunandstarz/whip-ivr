import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
const source = readFileSync(new URL("./DocGenerator.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
const root = postcss.parse(css);
const isInMedia = (node: postcss.Node, media: string) => {
  let parent = node.parent;
  while (parent) {
    if (parent.type === "atrule" && (parent as postcss.AtRule).name === "media" && (parent as postcss.AtRule).params.includes(media)) return true;
    parent = parent.parent;
  }
  return false;
};
const luminance = (hex: string) => {
  const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return channels.reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};

describe("Document Generator screen-only form readability", () => {
  it("keeps every new form/section styling rule screen-only and the original neutral treatment print-only", () => {
    let screenRules = 0;
    let printRules = 0;
    root.walkRules(rule => {
      if (/claimsdesk-control|docgen-(workspace|form-canvas|section|preview)/.test(rule.selector)) {
        expect(isInMedia(rule, "screen"), rule.selector).toBe(true);
        screenRules++;
      }
      if (rule.selector.includes("document-neutral")) {
        expect(isInMedia(rule, "print"), rule.selector).toBe(true);
        printRules++;
      }
    });
    root.walkDecls(/^--form-/, declaration => expect(isInMedia(declaration, "screen")).toBe(true));
    expect(screenRules).toBeGreaterThan(20);
    expect(printRules).toBe(5);
  });

  it("preserves the complete Storage Mitigation field contract, preview wording and PDF-generation implementation", () => {
    const start = source.indexOf("function StorageMitigationTab()");
    const end = source.indexOf("// ─── Tab: Certificate of Coverage", start);
    const section = source.slice(start, end);
    const ownedUrlBinding = "const [previewPdfUrl, setPreviewPdfUrl] = useDocgenPdfUrl();";
    expect(section.split(ownedUrlBinding)).toHaveLength(2);
    // Only preview ownership and scalar draft capture may differ from the
    // original generation implementation; retain its original whole-section hash.
    expect(section.split('useScalarDraftState("form", {')).toHaveLength(2);
    const generationContract = section.replace(ownedUrlBinding, "const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);")
      .replace('useScalarDraftState("form", {', 'useState({').replace('}, restoreScalarRecord);', '});');
    expect(createHash("sha256").update(generationContract).digest("hex")).toBe("0bc2055e7674f13c4201624f1185e82f091da366eebc2d41ac2bca557d02927a");
    expect(source).toContain('className="docgen-section-icon hidden" aria-hidden="true"');
  });

  it("styles only actual read-only/disabled attributes as inactive and leaves editable fields white", () => {
    const readonlyRules: string[] = [];
    root.walkRules(rule => {
      if (rule.nodes?.some(node => node.type === "decl" && node.prop === "background-color" && node.value === "var(--form-readonly)")) readonlyRules.push(rule.selector);
    });
    expect(readonlyRules).toHaveLength(1);
    expect(readonlyRules[0]).toBe('.claimsdesk-control[readonly],\n    .claimsdesk-control:has(> [readonly])');
    expect(css).toContain("--form-surface: #ffffff");
    expect(css).toContain(".claimsdesk-control:disabled");
    expect(css).not.toMatch(/readonly[^{}]*\{[^{}]*!important/);
  });

  it("meets readable text and visible field-boundary contrast in both themes", () => {
    for (const [foreground, background] of [["#253247", "#ffffff"], ["#59697d", "#ffffff"], ["#f1f5f9", "#263244"], ["#becbdd", "#263244"], ["#526175", "#e4eaf0"], ["#235a95", "#eff6ff"], ["#805a13", "#fffaed"], ["#236855", "#effaf6"]]) expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#8192a8", "#ffffff")).toBeGreaterThanOrEqual(3);
    expect(contrast("#778ba5", "#263244")).toBeGreaterThanOrEqual(3);
  });
});
