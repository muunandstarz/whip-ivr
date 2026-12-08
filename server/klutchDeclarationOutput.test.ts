import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { jsPDF } from "jspdf";

const workspacePath = "client/src/components/KlutchPolicyDocumentsWorkspace.tsx";
const current = fs.readFileSync(workspacePath, "utf8");
const baseline = execFileSync("git", ["show", `ab9687eb:${workspacePath}`], { encoding: "utf8" });
// The owner expressly removed the printed Prepared by block; all other PDF bytes must match.
const baselineWithoutPreparedBy = baseline.replace(/^\s*writeReferenceLines\(doc, \["Prepared by:", signer, signerTitle\]\.filter\(Boolean\), 15, y \+ 8, 7\.2, 3\.8\);\n/gm, "");
const transpile = (source: string) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
const policy = {
  id: 999998, policyNumber: "KIC-VA-999998", leaseId: "SYNTHETIC RENTAL", state: "VA", effectiveOn: "2025-08-01", expiresOn: "2026-08-01", status: "active", cancelledOn: null, cancellationReason: null,
  terms: { leaseId: "SYNTHETIC RENTAL", memberName: "SYNTHETIC MEMBER", memberNumber: "SYNTHETIC MEMBER ID", memberStreet: "1 SYNTHETIC STREET", memberCity: "SYNTHETIC CITY", memberState: "VA", memberZip: "00000", vehicle: "SYNTHETIC VEHICLE", vin: "5YJ3E1EA1RF000001", state: "VA", effectiveOn: "2025-08-01", expiresOn: "2026-08-01", termMonths: 12, transactionType: "new", totalPremium: 1820, pipWaived: false, umRejected: false,
    coverages: [{ label: "Bodily Injury Liability", limit: "$50,000 / $100,000", premium: 546 }, { label: "Property Damage Liability", limit: "$25,000", premium: 218.4 }, { label: "Uninsured Motorist", limit: "$50,000 / $100,000", premium: 127.4 }, { label: "Underinsured Motorist", limit: "$50,000 / $100,000", premium: 91 }, { label: "Comprehensive", limit: "Actual Cash Value", deductible: "$500", premium: 236.6 }, { label: "Collision", limit: "Actual Cash Value", deductible: "$500", premium: 455 }] },
};
const approved = { name: "Morgan Ellis", title: "Liability Claims Specialist" };
function renderer(source: string, claimNumber: string) {
  const context = vm.createContext({
    Intl, Date, Blob, docForm: { claimNumber, tncPeriod: "", dateOfLoss: "2025-09-01" },
    jsPDF: class extends jsPDF { constructor(options: any) { super(options); this.setFileId("0123456789ABCDEF0123456789ABCDEF"); this.setCreationDate(new Date("2026-12-07T00:00:00.000Z")); } },
    addReferenceLogo: async (doc: jsPDF) => { doc.text("SYNTHETIC LOGO", 145, 11); },
  });
  const helpers = source.slice(source.indexOf("const today ="), source.indexOf("function openPdf(")) + source.slice(source.indexOf("function addReferenceFooter("), source.indexOf("export default function"));
  const parsed = ts.createSourceFile(workspacePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = parsed.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === "KlutchPolicyDocumentsWorkspace")!;
  const builder = component.body!.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(parsed) === "buildPdf"))!.getText(parsed);
  const guard = parsed.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === "requiresKlutchActiveWorkspace")?.getText(parsed).replace(/^export /, "") || "";
  const message = parsed.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(parsed) === "KLUTCH_ACTIVE_WORKSPACE_MESSAGE"))?.getText(parsed) || "";
  vm.runInContext(transpile(helpers + guard + message + builder + "\nglobalThis.renderDeclaration = (policy, approved, claim) => buildPdf('declarations', policy, approved, claim);"), context);
  return context;
}

describe("DEC output parity with the pre-repair renderer (synthetic data only)", () => {
  it("keeps every other PDF byte unchanged after owner-requested Prepared by removal across source claim contexts", async () => {
    const before = JSON.stringify(policy);
    const oldPdf = await renderer(baselineWithoutPreparedBy, "SYNTHETIC ORIGINAL FILE").renderDeclaration(policy, approved, "KC-AAAAAA");
    const bytes = Buffer.from(oldPdf.output("arraybuffer"));
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-"); expect(oldPdf.getNumberOfPages()).toBe(2);
    for (const context of ["SYNTHETIC ORIGINAL FILE", "SYNTHETIC FILE MAPPED ELSEWHERE", "SYNTHETIC UNMAPPED FILE"]) {
      const pdf = await renderer(current, context).renderDeclaration(policy, approved, null);
      expect(Buffer.from(pdf.output("arraybuffer"))).toEqual(bytes);
    }
    expect(JSON.stringify(policy)).toBe(before);
  });

  it("uses the same unmodified PDF blob for preview/open-print and direct download", async () => {
    const pdf = await renderer(current, "SYNTHETIC FILE MAPPED ELSEWHERE").renderDeclaration(policy, approved, null);
    const blob = pdf.output("blob"), output = vi.fn(() => blob), createObjectURL = vi.fn(() => "blob:synthetic-dec"), revokeObjectURL = vi.fn();
    const anchor = { href: "", download: "", click: vi.fn() }, setPreview = vi.fn(), setTimeout = vi.fn();
    const context = vm.createContext({ URL: { createObjectURL, revokeObjectURL }, document: { createElement: () => anchor }, window: { setTimeout } });
    const source = current.slice(current.indexOf("function openPdf("), current.indexOf("async function addReferenceLogo("));
    vm.runInContext(transpile(source), context);
    context.openPdf({ output }, "SYNTHETIC_DEC", "preview", setPreview);
    context.openPdf({ output }, "SYNTHETIC_DEC", "download", setPreview);
    expect(output.mock.calls).toEqual([["blob"], ["blob"]]);
    expect(createObjectURL.mock.calls).toEqual([[blob], [blob]]);
    expect(setPreview).toHaveBeenCalledWith("blob:synthetic-dec");
    expect(anchor).toMatchObject({ href: "blob:synthetic-dec", download: "SYNTHETIC_DEC.pdf" }); expect(anchor.click).toHaveBeenCalledOnce();
    expect(current).toContain('href={previewUrl} target="_blank"');
    expect(current).toContain('href={previewUrl} download={`${previewFilename}.pdf`}');
  });
});
