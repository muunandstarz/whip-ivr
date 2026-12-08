import { describe, expect, it } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { calculateKlutchPremium, KLUTCH_COVERAGE_RULES, KLUTCH_STATES } from "../shared/klutchPolicy";

// Pure functions only: no app startup, mysql driver, network, customer files, or writes.
const active = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8");
// Historical UM-bearing terms must remain fixed after the current code is checkpointed.
const historicalBaseline = "3b9ebac7";
const oldHtml = execFileSync("git", ["show", `${historicalBaseline}:client/public/klutch-policy-documents.html`], { encoding: "utf8" });
const oldShared = execFileSync("git", ["show", `${historicalBaseline}:shared/klutchPolicy.ts`], { encoding: "utf8" });
const oldWorkspace = execFileSync("git", ["show", `${historicalBaseline}:client/src/components/KlutchPolicyDocumentsWorkspace.tsx`], { encoding: "utf8" });
const workspace = fs.readFileSync("client/src/components/KlutchPolicyDocumentsWorkspace.tsx", "utf8");
const transpile = (source: string) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const oldModule = vm.createContext({ exports: {} });
vm.runInContext(transpile(oldShared), oldModule);
const baselinePremium = oldModule.exports.calculateKlutchPremium;
const dates = { effectiveOn: "2026-08-01", expiresOn: "2027-08-01" };
const labels = ["Bodily Injury Liability", "Property Damage Liability", "Personal Injury Protection", "UMPD", "Comprehensive", "Collision"];
const expectedPremiums = [620.46, 248.18, 165.45, 0, 268.86, 517.05];
const clone = (value: unknown) => JSON.parse(JSON.stringify(value));
function form(state = "FL", um = "a") {
  return { st: state, um, pip: "a", eff: dates.effectiveOn, exp: dates.expiresOn, term: "12", ptype: "n", sourceMode: "new", stateConfirmed: true, confirmedState: state, pn: "KIC-FL-999999", member: "SYNTHETIC MEMBER", mno: "SYNTHETIC ID", address: "1 SYNTHETIC STREET", city: "SYNTHETIC CITY", cst: state, zip: "00000", vehicle: "SYNTHETIC VEHICLE", vin: "5YJ3E1EA1RF000001", mdPipSame: "yes" };
}
function model(source = active, initial = form()) {
  const context = vm.createContext({ F: initial, LOGO: "SYNTHETIC LOGO", FOOT: "SYNTHETIC FOOTER", klutchSignoffAccess: { signoff: { name: "Morgan Ellis", title: "Liability Claims Specialist" } }, clean: (v: unknown) => String(v || "").trim(), isStateConfirmed: () => true });
  vm.runInContext(source.slice(source.indexOf("const WEEKLY="), source.indexOf("const KLUTCH_DEFAULT_HANDLER=")), context);
  vm.runInContext(source.slice(source.indexOf("function buildDoc("), source.indexOf("function ask(")), context);
  vm.runInContext(source.slice(source.indexOf("  function declarationResultForIssuedTerm("), source.indexOf("const SETS=")), context);
  vm.runInContext(source.slice(source.indexOf("  const policyTerms ="), source.indexOf("  const snapshot =")) + "\nglobalThis.policyTerms = policyTerms;", context);
  return context;
}
function policy(initial: ReturnType<typeof form>, cov: any) {
  return { number: initial.pn, member: initial.member, address: initial.address, city: initial.city, vehicle: initial.vehicle, vin: initial.vin, terms: [{ eff: initial.eff, exp: initial.exp, cov }] };
}
function compatibilityPdf(source: string) {
  const text: unknown[] = [];
  const context = vm.createContext({ docForm: {}, jsPDF: class { setFont() {} setFontSize() {} setTextColor() {} setDrawColor() {} setLineWidth() {} line() {} addPage() {} text(value: unknown) { text.push(value); } }, addReferenceLogo: async () => {}, addReferenceFooter: () => {}, writeReferenceLines: () => {}, writeReferenceParagraph: () => {}, memberMailingLines: () => [], prettyDate: (v: string) => v, money: (v: number) => `$${v.toFixed(2)}` });
  const parsed = ts.createSourceFile("KlutchPolicyDocumentsWorkspace.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = parsed.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === "KlutchPolicyDocumentsWorkspace")!;
  const builder = component.body!.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(parsed) === "buildPdf"))!.getText(parsed);
  const guard = parsed.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === "requiresKlutchActiveWorkspace")?.getText(parsed).replace(/^export /, "") || "";
  const message = parsed.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(parsed) === "KLUTCH_ACTIVE_WORKSPACE_MESSAGE"))?.getText(parsed) || "";
  vm.runInContext(transpile(guard + message + builder) + "\nglobalThis.buildPdf = buildPdf;", context);
  return { context, text };
}

describe("Florida preset excludes bundled UM/UIM for new generation only; UMPD remains Not included", () => {
  it.each([undefined, false, true])("allocates $35 × 52 = $1820 to BI/PD/PIP/comp/coll only even with stale umRejected=%s", umRejected => {
    const result = calculateKlutchPremium({ state: "FL", ...dates, umRejected, pipWaived: true });
    expect(result).toMatchObject({ weeklyMembershipFee: 35, coverageWeeks: 52, totalPremium: 1820 });
    expect(result.coverages.map(c => c.label)).toEqual(labels);
    expect(result.coverages.map(c => c.premium)).toEqual(expectedPremiums);
    expect(result.coverages.reduce((sum, c) => sum + Math.round(c.premium * 100), 0)).toBe(182000);
    expect(JSON.stringify(result)).not.toMatch(/Rejected|Uninsured|Underinsured/i);
    expect(result.coverages.find(c => c.label === "UMPD")).toEqual({ label: "UMPD", limit: "Not included", premium: 0 });
  });

  it.each(["a", "r", ""])('ignores stale active um="%s", omits UM/UIM rows and premiums and does not infer a rejection', um => {
    const initial = form("FL", um), context = model(active, initial), result = context.derive(initial);
    expect(result).toMatchObject({ wk: 52, tot: 1820, pipOn: true, umOn: false });
    expect(result.cov.um).toBe("Not included"); expect(result.cov.uim).toBe("Not included");
    expect(result.cov.umP).toBeUndefined(); expect(result.cov.uimP).toBeUndefined(); expect(result.cov.umpdP).toBeUndefined();
    const terms = context.policyTerms();
    expect(terms.umRejected).toBe(false);
    expect(terms.coverages.map((c: any) => c.label)).toEqual(labels);
    expect(terms.coverages.map((c: any) => c.premium)).toEqual(expectedPremiums);
    const output = context.buildDoc("dec", policy(initial, result.cov), null, initial);
    expect(output.miss).toEqual([]);
    expect(output.html.match(/class="sheet /g)).toHaveLength(2);
    expect(output.html.match(/Premium: /g)).toHaveLength(5);
    expect(output.html).toContain("$1,820.00");
    expect(output.html).not.toMatch(/uninsured motorist bodily|underinsured|REJECTED/i);
    expect(output.html).toContain('<b>Uninsured motorist property damage</b></div><div class="r">Not included</div>');
    const controls = active.slice(active.indexOf('  h+=sec("Coverage elections")'), active.indexOf('  if(F.st==="MD")h+=mdPipForm()'));
    expect(controls).toContain('R.umIncluded===false?');
    expect(controls).toContain("Not included in the Florida preset.");
  });

  it("keeps all seven other states' shared and active calculations exactly unchanged across elections", () => {
    for (const state of KLUTCH_STATES.filter(state => state !== "FL")) {
      for (const pipWaived of [false, true]) for (const umRejected of [false, true]) {
        const input = { state, ...dates, pipWaived, umRejected };
        expect(clone(calculateKlutchPremium(input))).toEqual(clone(baselinePremium(input)));
        const initial = { ...form(state, umRejected ? "r" : "a"), pip: pipWaived ? "w" : "a" };
        expect(clone(model(active, initial).derive(initial))).toEqual(clone(model(oldHtml, initial).derive(initial)));
      }
    }
  });

  it.each([false, true])("preserves historical Florida issued HTML except owner-removed Prepared by, with stored premiums/elections (rejected=%s)", rejected => {
    const initial = form(), premium = baselinePremium({ state: "FL", ...dates, umRejected: rejected });
    const entry = { policyNumber: initial.pn, effectiveOn: initial.eff, expiresOn: initial.exp, transactionType: "new", terms: { state: "FL", memberName: initial.member, memberNumber: initial.mno, memberStreet: initial.address, memberCity: initial.city, memberState: "FL", memberZip: initial.zip, vehicle: initial.vehicle, vin: initial.vin, umRejected: rejected, coverages: premium.coverages, totalPremium: premium.totalPremium } };
    const before = JSON.stringify(entry);
    const baselineWithoutPreparedBy = oldHtml.replace(/^ const preparedBy=.*$/m, ' const preparedBy=()=>"";');
    const oldOutput = model(baselineWithoutPreparedBy).declarationResultForIssuedTerm(entry), output = model().declarationResultForIssuedTerm(entry);
    expect(output.html).toBe(oldOutput.html); expect(clone(output.miss)).toEqual(clone(oldOutput.miss));
    expect(output.html).toContain("Uninsured motorist bodily injury"); expect(output.html).toContain("Underinsured motorist bodily injury");
    expect(JSON.stringify(entry)).toBe(before);
  });

  it("copies a newly issued Florida five-coverage term without resurrecting blank UM rows", () => {
    const initial = form(), context = model(), premium = calculateKlutchPremium({ state: "FL", ...dates });
    const output = context.declarationResultForIssuedTerm({ policyNumber: initial.pn, effectiveOn: initial.eff, expiresOn: initial.exp, terms: { state: "FL", memberName: initial.member, memberNumber: initial.mno, memberStreet: initial.address, memberCity: initial.city, memberState: "FL", memberZip: initial.zip, vehicle: initial.vehicle, vin: initial.vin, coverages: premium.coverages } });
    expect(output.miss).toEqual([]); expect(output.html).not.toMatch(/uninsured motorist bodily|underinsured/i);
    expect(output.html).toContain("Uninsured motorist property damage"); expect(output.html).toContain("Not included");
    expect(output.html.match(/Premium: /g)).toHaveLength(5); expect(output.html).toContain("$1,820.00");
  });

  it("normalizes only newly generated Florida terms without retaining stale rejection or touching the supplied source", () => {
    const service = fs.readFileSync("server/klutchPolicies.ts", "utf8");
    const context = vm.createContext({ calculateKlutchPremium, KLUTCH_COVERAGE_RULES });
    vm.runInContext(transpile(service.slice(service.indexOf("function normalizedTerms("), service.indexOf("export async function issueKlutchPolicy("))), context);
    const input = { state: "FL", ...dates, leaseId: "SYNTHETIC RENTAL", type: "new", terms: { ...dates, umRejected: true, pipWaived: false } }, before = JSON.stringify(input);
    const output = context.normalizedTerms(input);
    expect(output.umRejected).toBe(false); expect(output.coverages.map((c: any) => c.label)).toEqual(labels);
    expect(output.totalPremium).toBe(1820); expect(JSON.stringify(input)).toBe(before);
  });

  it("compatibility PDF omits Florida UM/UIM, retains UMPD Not included, and preserves historical elected terms", async () => {
    const input = { state: "FL", ...dates }, initial = form();
    const policyInput = (premium: any) => ({ state: "FL", ...dates, policyNumber: initial.pn, terms: { ...premium, memberName: initial.member, vehicle: initial.vehicle, vin: initial.vin } });
    const fresh = compatibilityPdf(workspace);
    await fresh.context.buildPdf("declarations", policyInput(calculateKlutchPremium(input)), { name: "SYNTHETIC HANDLER", title: "SYNTHETIC TITLE" });
    expect(JSON.stringify(fresh.text)).not.toMatch(/uninsured motorist bodily|underinsured/i);
    expect(fresh.text).toContain("Uninsured motorist property damage"); expect(fresh.text).toContain("Not included");
    const historical = policyInput(baselinePremium(input)), before = JSON.stringify(historical), old = compatibilityPdf(oldWorkspace), current = compatibilityPdf(workspace);
    for (const renderer of [old, current]) await renderer.context.buildPdf("declarations", historical, { name: "SYNTHETIC HANDLER", title: "SYNTHETIC TITLE" });
    expect(current.text).toEqual(old.text); expect(JSON.stringify(historical)).toBe(before);
    expect(workspace).toContain('UM / UIM: Not included in the Florida preset.');
  });
});
