import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const html = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8");
const baseline = execFileSync("git", ["show", "ab9687eb:client/public/klutch-policy-documents.html"], { encoding: "utf8" });
const terms = { leaseId: "SYNTHETIC RENTAL", memberName: "SYNTHETIC MEMBER", memberNumber: "SYNTHETIC ID", vehicle: "SYNTHETIC VEHICLE", vin: "5YJ3E1EA1RF000001", state: "VA", memberStreet: "1 SYNTHETIC STREET", memberCity: "SYNTHETIC CITY", memberState: "VA", memberZip: "00000", totalPremium: 1820,
  coverages: [{ label: "Bodily Injury Liability", limit: "$50,000 / $100,000", premium: 546 }, { label: "Property Damage Liability", limit: "$25,000", premium: 218.4 }, { label: "Uninsured Motorist", limit: "$50,000 / $100,000", premium: 127.4 }, { label: "Underinsured Motorist", limit: "$50,000 / $100,000", premium: 91 }, { label: "Comprehensive", limit: "Actual Cash Value", deductible: "$500", premium: 236.6 }, { label: "Collision", limit: "Actual Cash Value", deductible: "$500", premium: 455 }] };
const term = { id: 101, termId: 101, termNumber: 1, revisionNumber: 2, transactionType: "new", effectiveOn: "2025-08-01", expiresOn: "2026-08-01", terms };
const policy = { id: 999998, policyNumber: "KIC-VA-999998", termsHistory: [term], terms };
function model(claimNumber = "SYNTHETIC FILE MAPPED ELSEWHERE", outputMode = "pdf") {
  const F = { pn: policy.policyNumber, member: terms.memberName, mno: terms.memberNumber, leaseId: terms.leaseId, vin: terms.vin, st: terms.state, snap: claimNumber, outputMode, sourceMode: "new", eff: "2026-08-01", exp: "2027-08-01", tncEvidenceConfirmed: false, kc: "KC-ORIGINAL" };
  const plain = vi.fn(async (path: string, options?: any) => {
    if (path === `/policy/${policy.id}`) return { policy };
    if (path === "/document") {
      const request = JSON.parse(options.body);
      if (request.documentType !== "declarations") throw new Error("Synthetic claim association is guarded");
      return { result: { documentId: 9001, klutchClaimNumber: null, declaration: { ...term, policyNumber: policy.policyNumber }, deliveryStatus: "CREATED_NOT_SENT" } };
    }
    throw new Error(`Unexpected synthetic endpoint ${path}`);
  });
  const output = vi.fn(async () => "Klutch-Declarations.pdf"), say = vi.fn(), choose = vi.fn(async () => 101), render = vi.fn((entry: any) => ({ html: JSON.stringify(entry), miss: [] }));
  const context = vm.createContext({ Error, F, plain, clean: (v: unknown) => String(v || "").trim(), validMdDate: (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v), isIssuedPolicyNumber: (v: string) => /^KIC-[A-Z]{2}-\d{6}$/.test(v), isStateConfirmed: () => true, serverPolicies: new Map([[policy.policyNumber, policy]]), refreshApprovedSignoff: vi.fn(async () => {}), klutchSignoffAccess: { signoff: { name: "Morgan Ellis", title: "Liability Claims Specialist" } }, preview: vi.fn(), declarationResultForIssuedTerm: render, outputKlutchHtml: output, say, klutchPrintBusy: false });
  vm.runInContext(html.slice(html.indexOf("  function issuedDecCopySource("), html.indexOf("  const markDraft=")), context);
  context.chooseIssuedDecTerm = choose;
  return { context, F, plain, output, say, choose, render };
}

describe("Active Klutch page: copy issued DEC only", () => {
  it.each(["pdf", "print"])("outputs one existing issued DEC in %s mode across multiple claim-file contexts without create/map/denial prerequisites", async mode => {
    for (const claim of ["SYNTHETIC ORIGINAL FILE", "SYNTHETIC FILE MAPPED ELSEWHERE", ""]) {
      const m = model(claim, mode), before = JSON.stringify(m.F);
      await m.context.copyIssuedDeclaration();
      expect(m.plain.mock.calls.map(call => call[0])).toEqual([`/policy/${policy.id}`, "/document"]);
      const request = JSON.parse(m.plain.mock.calls[1][1].body);
      expect(request).toMatchObject({ policyId: policy.id, documentType: "declarations", termId: 101, snapshot: { leaseId: terms.leaseId, effectiveOn: term.effectiveOn, expiresOn: term.expiresOn, copyOnly: true } });
      expect(m.output).toHaveBeenCalledWith(JSON.stringify({ ...term, policyNumber: policy.policyNumber }), ["dec"], false);
      expect(JSON.stringify(m.F)).toBe(before); expect(m.context.klutchPrintBusy).toBe(false);
    }
  });

  it("does not issue a number for missing / draft / external sources", async () => {
    for (const source of ["draft", "external", "not registered"]) {
      const m = model(); if (source === "draft") m.F.pn = "DRAFT-KIC-VA-999999";
      if (source === "external") m.F.sourceMode = "existing";
      if (source === "not registered") m.context.serverPolicies.clear();
      await m.context.copyIssuedDeclaration(); expect(m.plain).not.toHaveBeenCalled(); expect(m.output).not.toHaveBeenCalled();
    }
  });

  it.each(["member", "mno", "leaseId", "vin", "st"])("stops incompatible %s before any audit or output with actionable guidance", async key => {
    const m = model(); (m.F as any)[key] = "SYNTHETIC WRONG";
    await m.context.copyIssuedDeclaration();
    expect(m.plain).toHaveBeenCalledTimes(1); expect(m.output).not.toHaveBeenCalled();
    expect(m.say.mock.calls.flat().join(" ")).toMatch(/does not match.*correct policy and term.*Do not create a duplicate policy or move a SnapSheet claim/);
  });

  it("does not record or output when the term picker is cancelled or returns another policy's term", async () => {
    for (const selection of [null, 99999]) {
      const m = model(); m.choose.mockResolvedValue(selection as any);
      await m.context.copyIssuedDeclaration(); expect(m.plain).toHaveBeenCalledTimes(1); expect(m.output).not.toHaveBeenCalled();
    }
  });

  it("fails closed on record/signoff errors rather than outputting an unconfirmed DEC", async () => {
    const m = model(); m.plain.mockImplementation(async (path: string) => { if (path.startsWith("/policy/")) return { policy }; throw new Error("Synthetic signoff conflict"); });
    await m.context.copyIssuedDeclaration(); expect(m.output).not.toHaveBeenCalled(); expect(m.say.mock.calls.flat().join(" ")).toContain("Synthetic signoff conflict");
  });

  it("retains standard packet defaults and exact audit/renderer/bridge paths while allowing explicit document selection", () => {
    expect(html).toContain('id="copydec"'); expect(html).toContain('event.target.closest("#copydec")');
    expect(html).toContain('if (event.target.closest("#prt"))');
    const action = html.slice(html.indexOf("  async function copyIssuedDeclaration()"), html.indexOf("  const markDraft="));
    for (const forbidden of ["persistTermIfNeeded(", "getClaimForPolicy(", 'plain("/issue"', 'plain("/renew"', 'plain("/correct"', 'plain("/cancel"', 'recordDocumentForSource(']) expect(action).not.toContain(forbidden);
    expect(action).toContain('outputKlutchHtml(output.html,["dec"],false)');
    const defaults = (source: string) => source.slice(source.indexOf("function automaticPacketIds(")).split("\n")[0];
    expect(defaults(html)).toBe(defaults(baseline));
    const recording = (source: string) => source.slice(source.indexOf("  async function recordDocumentForSource("), source.indexOf("  const bridgeRequest="));
    const legacyRecording = recording(html).split("\n").filter(line => !line.includes('snap.selectedVehicleId=selected.id')).join("\n");
    expect(legacyRecording).toBe(recording(baseline));
    expect(recording(html)).toContain('snap.selectedVehicleId=selected.id');
    expect(html).toContain('Array.isArray(s.packetSelection)?s.packetSelection:');
    const renderer = (source: string) => source.slice(source.indexOf("  function declarationResultForIssuedTerm("), source.indexOf("const SETS="));
    const legacyRenderer = renderer(html).split("\n").filter(line => !line.includes('if(typeof isModelDeclaration==="function"&&isModelDeclaration(t))return renderModelDeclaration(')).join("\n").replace('const t=entry.terms||{};\n    const cov={}', 'const t=entry.terms||{}, cov={}');
    expect(legacyRenderer).toBe(renderer(baseline));
    expect(renderer(html)).toContain('isModelDeclaration(t))return renderModelDeclaration(');
    const bridge = (source: string) => source.slice(source.indexOf("  async function outputKlutchHtml("), source.indexOf("  const markDraft=") > 0 ? source.indexOf("  function issuedDecCopySource(") > 0 ? source.indexOf("  function issuedDecCopySource(") : source.indexOf("  const markDraft=") : undefined);
    expect(bridge(html)).toBe(bridge(baseline));
  });
});
