import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./DocGenerator.tsx", import.meta.url), "utf8");
const shell = readFileSync(new URL("../components/WhipLayout.tsx", import.meta.url), "utf8");
const tree = ts.createSourceFile("DocGenerator.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const elements: Array<{ tag: string; classes: string[] }> = [];
function visit(node: ts.Node) {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    const attribute = node.attributes.properties.find(item => ts.isJsxAttribute(item) && item.name.getText(tree) === "className") as ts.JsxAttribute | undefined;
    if (attribute?.initializer && ts.isStringLiteral(attribute.initializer)) {
      elements.push({ tag: node.tagName.getText(tree), classes: attribute.initializer.text.split(/\s+/) });
    }
  }
  ts.forEachChild(node, visit);
}
visit(tree);

// This checks layout contracts, not rendered pixel geometry; browser acceptance
// separately covers desktop/mobile viewport resizing and long-content scrolling.
describe("Document Generator remaining-height layout", () => {
  it("fills the existing positioned main slot rather than subtracting a guessed header or relying on percentage height", () => {
    expect(shell).toMatch(/id="claims-desk-content"[\s\S]*?className="relative min-h-0 flex-1 overflow-y-auto"/);
    const workspace = elements.find(element => element.classes.includes("docgen-workspace"))!;
    expect(workspace.classes).toEqual(expect.arrayContaining(["absolute", "inset-0", "flex", "min-h-0"]));
    expect(workspace.classes).not.toContain("h-full");
    expect(workspace.classes.join(" ")).not.toMatch(/(?:h|min-h|max-h)-\[calc|overflow-hidden|fixed/);
  });

  it("retains both desktop/mobile navigation and the independently scrollable form canvas", () => {
    const navigation = elements.filter(element => element.classes.includes("docgen-navigation"));
    expect(navigation.some(element => element.tag === "aside" && ["hidden", "md:flex", "overflow-y-auto"].every(name => element.classes.includes(name)))).toBe(true);
    expect(navigation.some(element => element.classes.includes("md:hidden"))).toBe(true);
    expect(source).toMatch(/<div className="flex-1 overflow-y-auto">\s*<div className="docgen-form-canvas p-3 sm:p-6">/);
    expect(source).toContain('<span>Shared with Me</span>');
  });
});
