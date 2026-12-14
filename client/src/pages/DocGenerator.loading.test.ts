import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./DocGenerator.tsx", import.meta.url), "utf8");
const tree = ts.createSourceFile("DocGenerator.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const deferred = {
  DocgenPdfPreview: "@/components/DocgenPdfPreview",
  TotalReconReceiptForm: "@/components/TotalReconReceiptForm",
  PendingClosureForm: "@/components/PendingClosureForm",
  TlNoticeLetters: "@/components/TlNoticeLetters",
  InsuranceDirectRepairUpload: "@/components/InsuranceDirectRepairUpload",
  TotalLossWorkspace: "@/pages/AvowPrint",
  InsuranceDirectDvReview: "@/components/InsuranceDirectDvReview",
  PipBillReviewWorkflow: "@/components/PipBillReviewWorkflow",
  MedicalDemandReviewWorkflow: "@/components/MedicalDemandReviewWorkflow",
  AcordCertificateBuilder: "@/components/AcordCertificateBuilder",
};
function walk(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, child => walk(child, visit));
}
function hasSuspenseAncestor(node: ts.Node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isJsxElement(parent) && parent.openingElement.tagName.getText(tree) === "Suspense") return true;
  }
  return false;
}

describe("Document Generator deferred dependency boundaries", () => {
  it.each(Object.entries(deferred))("loads %s only through a stable module-scope lazy import", (name, path) => {
    const imports = tree.statements.filter(ts.isImportDeclaration);
    expect(imports.some(node => (node.moduleSpecifier as ts.StringLiteral).text === path)).toBe(false);
    const statement = tree.statements.filter(ts.isVariableStatement).find(node =>
      node.declarationList.declarations.some(declaration => declaration.name.getText(tree) === name));
    expect(statement, `${name} must not be created inside a render`).toBeDefined();
    const initializer = statement!.declarationList.declarations[0].initializer!;
    expect(ts.isCallExpression(initializer) && initializer.expression.getText(tree)).toBe("lazy");
    const dynamicImports: string[] = [];
    walk(initializer, node => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        dynamicImports.push((node.arguments[0] as ts.StringLiteral).text);
      }
    });
    expect(dynamicImports).toEqual([path]);
    if (name === "TotalLossWorkspace") expect(initializer.getText(tree)).toContain("default: module.TotalLossWorkspace");
  });

  it("never suspends the layout and locally contains nested preview/upload/medical leaves", () => {
    const nestedLeaves = new Set(["DocgenPdfPreview", "InsuranceDirectRepairUpload", "InsuranceDirectDvReview", "PipBillReviewWorkflow", "MedicalBillReviewTab"]);
    const seen = new Set<string>();
    walk(tree, node => {
      if (!ts.isJsxSelfClosingElement(node) && !ts.isJsxOpeningElement(node)) return;
      const name = node.tagName.getText(tree);
      if (name === "WhipLayout") expect(hasSuspenseAncestor(node)).toBe(false);
      if (nestedLeaves.has(name)) {
        seen.add(name);
        expect(hasSuspenseAncestor(node), `${name} must not hide its parent form`).toBe(true);
      }
    });
    expect(seen).toEqual(nestedLeaves);
    expect(source).toContain('case "tl-settlement": return <TotalLossWorkspace />;');
    expect(source).toContain('case "tl-notice-letters": return <TlNoticeLetters initialDraft={currentFormData} onDraftChange={setCurrentFormData} logoBase64={WHIP_LOGO_B64} />;');
  });
});
