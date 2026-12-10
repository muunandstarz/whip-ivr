import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import { calculateKlutchModelPremium, type KlutchPolicyVehicle } from "@shared/klutchPolicy";

const helperSource = fs.readFileSync("client/public/klutch-declarations-form.js", "utf8");
const htmlSource = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8");

const validVin = (n: number) => `1HGCM82633A${String(n).padStart(6, "0")}`;
const vehicle = (id: string, n: number, extra: Record<string, unknown> = {}) => ({
  id,
  vehicle: `2026 Synthetic Model ${n}`,
  vin: validVin(n),
  bodyStyle: "Coupe",
  valueBasis: "acv",
  ...extra,
});

function documentMock() {
  const checked: Array<{ selector: string; value: boolean }> = [];
  return {
    checked,
    querySelectorAll(selector: string) {
      return [{ set checked(value: boolean) { checked.push({ selector, value }); } }];
    },
  };
}

function helperVm(initial: Record<string, unknown> = {}) {
  const document = documentMock();
  const context: Record<string, any> = {
    crypto: { randomUUID: vi.fn(() => "synthetic-generated-id") },
    document,
    window: {},
    F: initial,
    esc: (value: unknown) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    today: () => "2026-12-08",
    derive: () => ({
      wk: 52,
      cov: { bi: "$10,000 each person / $20,000 each accident", pd: "$10,000 each accident", pip: "$10,000 each person", um: "Rejected", uim: "Rejected", umpd: "Not included", comp: "Actual Cash Value", coll: "Actual Cash Value", biP: "620.46", pdP: "248.18", pipP: "165.45", umP: "0", uimP: "0", compP: "3115.66", collP: "5991.80" },
      R: { pip: true, umIncluded: false },
    }),
    modelCoverageRows: (s: any, derived: any) => [
      { label: "Bodily Injury Liability", limit: derived.cov.bi, premium: Number(derived.cov.biP) },
      { label: "Property Damage Liability", limit: derived.cov.pd, premium: Number(derived.cov.pdP) },
      { label: "Personal Injury Protection", limit: derived.cov.pip, premium: Number(derived.cov.pipP) },
      { label: "Comprehensive", limit: "Actual Cash Value", premium: Number(derived.cov.compP) },
      { label: "Collision", limit: "Actual Cash Value", premium: Number(derived.cov.collP) },
    ],
    ...initial,
  };
  vm.runInNewContext(`${helperSource}\nthis.__api={enableModelDeclaration,hydrateDeclarationModel,modelScheduleErrors,modelPremium,modelVehiclesForm,invalidateModelReview,modelFormTerms,modelPrimary,inputModelField};`, context);
  return { context, api: context.__api, document };
}

function modelVehicle(id: string, msrp: number, basis: "acv" | "stated" = "acv"): KlutchPolicyVehicle {
  return { ...vehicle(id, id === "one" ? 1 : 2), valueBasis: basis, baseMsrp: msrp, ...(basis === "stated" ? { statedValue: 99999 } : {}) } as KlutchPolicyVehicle;
}

describe("Klutch declaration form contract (isolated, synthetic data only)", () => {
  it("spans the listed-operator details across the form grid outside the phone-only breakpoint", () => {
    expect(htmlSource).toContain('<details class="s6 mv-card"');
    const modelStyle = htmlSource.split('<style id="klutch-model-form-style">')[1].split('</style>')[0];
    expect(modelStyle).toMatch(/@media screen\s*\{\s*\.f\s*>\s*details\.mv-card\s*\{\s*grid-column:\s*1\s*\/\s*-1\s*;?\s*\}\s*\}/);
    expect(helperSource).toContain('data-model-action="named-operator"');
    expect(helperSource).toContain('data-model-action="add-operator"');
    expect(helperSource).toContain('chk("operatorsConfirmed"');
  });

  it("uses deterministic stable IDs, keeps model fields bounded, and never adds personal-use or stated-value inputs", () => {
    const { api, context } = helperVm({ vehicle: "Primary", vin: validVin(1), st: "FL" });
    const state: any = context.F;
    api.enableModelDeclaration(state);
    expect(state.declarationModel).toBe("model-2026-12");
    expect(state.vehicles).toHaveLength(1);
    expect(state.vehicles[0]).toMatchObject({ id: "synthetic-generated-id", valueBasis: "acv" });
    state.vehicles = Array.from({ length: 10 }, (_, i) => vehicle(`id-${i}`, i + 1));
    expect(api.modelVehiclesForm()).toContain('disabled');
    expect(api.modelVehiclesForm()).toContain("Base MSRP is used only to calculate physical-damage premiums and does not print");
    expect(api.modelVehiclesForm()).not.toMatch(/Personal use|Stated value|statedValue|data-vehicle-key="use"/);
    expect(helperSource).not.toContain('data-vehicle-key="use"');
    expect(helperSource).not.toContain('data-vehicle-key="statedValue"');
  });

  it("rejects missing/invalid garaging, operator confirmation, duplicates, malformed VINs, and schedules over ten", () => {
    const { api } = helperVm();
    const base: any = { st: "FL", garagingSameAsMailing: true, operatorsConfirmed: true, operators: [{ name: "SYNTHETIC OPERATOR" }], vehicles: [vehicle("one", 1)] };
    expect(api.modelScheduleErrors({ ...base, vehicles: [] }).join(" ")).toContain("between 1 and 10");
    expect(api.modelScheduleErrors({ ...base, vehicles: Array.from({ length: 11 }, (_, i) => vehicle(`id-${i}`, i + 1)) }).join(" ")).toContain("between 1 and 10");
    expect(api.modelScheduleErrors({ ...base, vehicles: [vehicle("one", 1), vehicle("one", 2)] }).join(" ")).toContain("unique vehicle identity");
    expect(api.modelScheduleErrors({ ...base, vehicles: [vehicle("one", 1), { ...vehicle("two", 1), vin: validVin(1) }] }).join(" ")).toContain("VIN is listed more than once");
    expect(api.modelScheduleErrors({ ...base, vehicles: [{ ...vehicle("one", 1), vin: "INVALID" }] }).join(" ")).toContain("valid full 17-character VIN");
    expect(api.modelScheduleErrors({ ...base, operatorsConfirmed: false }).join(" ")).toContain("confirm the listed operators");
    expect(api.modelScheduleErrors({ ...base, operators: [{ name: "" }] }).join(" ")).toContain("confirm the listed operators");
    expect(api.modelScheduleErrors({ ...base, garagingSameAsMailing: false, garagingAddress: { street: "", city: "", state: "FL", zip: "" } }).join(" ")).toContain("complete garaging address");
    expect(api.modelScheduleErrors({ ...base, vehicles: [{ ...vehicle("one", 1), valueBasis: "stated", baseMsrp: "bad", statedValue: 1 }] }).join(" ")).toContain("base MSRP");
  });

  it.each(["acv", "stated"])("allows blank optional %s MSRP and rejects supplied invalid MSRP", valueBasis => {
    const { api } = helperVm();
    const base = { st: "FL", garagingSameAsMailing: true, operatorsConfirmed: true, operators: [{ name: "SYNTHETIC OPERATOR" }] };
    for (const baseMsrp of [undefined, "", 1, 100000000]) expect(api.modelScheduleErrors({ ...base, vehicles: [vehicle("one", 1, { valueBasis, statedValue: 99999, baseMsrp })] })).toEqual([]);
    for (const baseMsrp of [0, -1, Infinity, NaN, "bad", " ", "123", null, true, 100000001]) expect(api.modelScheduleErrors({ ...base, vehicles: [vehicle("one", 1, { valueBasis, statedValue: 99999, baseMsrp })] }).join(" ")).toContain("base MSRP");
  });

  it("still requires a valid stated value independently of optional MSRP", () => {
    const { api } = helperVm();
    const base = { st: "FL", garagingSameAsMailing: true, operatorsConfirmed: true, operators: [{ name: "SYNTHETIC OPERATOR" }] };
    for (const statedValue of [undefined, "", 0, -1, NaN, Infinity, "bad", 100000001]) {
      const errors = api.modelScheduleErrors({ ...base, vehicles: [vehicle("one", 1, { valueBasis: "stated", statedValue })] }).join(" ");
      expect(errors).toContain("stated value");
      expect(errors).not.toContain("base MSRP");
    }
  });

  it("retains an existing identity during typing and replaces it once on committed VIN change", () => {
    const save = vi.fn(), buildForm = vi.fn(), preview = vi.fn();
    const { api, context } = helperVm({ vehicles: [vehicle("original-id", 1)], claimVehicleId: "original-id", save, buildForm, preview });
    const target = { dataset: { vehicleKey: "vin", vehicleId: "original-id" } as Record<string, string>, value: validVin(2) };
    api.inputModelField({ type: "input", target });
    expect(context.F.vehicles[0].id).toBe("original-id"); expect(save).not.toHaveBeenCalled();
    api.inputModelField({ type: "change", target });
    expect(context.F.vehicles[0].id).toBe("synthetic-generated-id"); expect(context.F.claimVehicleId).toBeUndefined();
    expect(context.crypto.randomUUID).toHaveBeenCalledTimes(1); expect(buildForm).toHaveBeenCalledTimes(1); expect(save).toHaveBeenCalledTimes(1);
    api.inputModelField({ type: "change", target });
    expect(context.crypto.randomUUID).toHaveBeenCalledTimes(1);
  });

  it("hydrates only the explicit model contract, clears stale model state, and keeps legacy fields private", () => {
    const { api, context } = helperVm({ declarationModel: "model-2026-12", vehicles: [vehicle("old", 1)], lessor: "sunbeam", operators: [{ name: "OLD OP" }], operatorsConfirmed: true, poiAttested: true, vehicle: "legacy vehicle", vin: validVin(9), claimVehicleId: "old" });
    api.hydrateDeclarationModel({ raw: { terms: { declarationModel: "legacy", vehicles: [] } } });
    expect(context.F.vehicles).toBeUndefined(); expect(context.F.lessor).toBeUndefined(); expect(context.F.operators).toBeUndefined();
    expect(context.F.vehicle).toBe("legacy vehicle"); expect(context.F.vin).toBe(validVin(9)); expect(context.F.claimVehicleId).toBeUndefined();
    api.hydrateDeclarationModel({ raw: { terms: { declarationModel: "model-2026-12", vehicles: [vehicle("new", 2)], lessor: "metrocars", operators: [{ name: "SYNTHETIC OP" }] } } });
    expect(context.F.declarationModel).toBe("model-2026-12"); expect(context.F.vehicles[0].id).toBe("new"); expect(context.F.lessor).toBe("metrocars");
    expect(context.F.vehicle).toBe(context.F.vehicles[0].vehicle); expect(context.F.vin).toBe(context.F.vehicles[0].vin);
    expect(helperSource).toContain("for(const k of KLUTCH_MODEL_FIELDS)delete F[k]");
  });

  it("clears operator confirmation only for operator edits, while all model edits clear review attestations", () => {
    const { api, context, document } = helperVm({ operatorsConfirmed: true, poiCoverageReviewed: true, poiAttested: true, tncEvidenceConfirmed: true, poiPositionConfirmed: true });
    api.invalidateModelReview(false);
    expect(context.F.operatorsConfirmed).toBe(true);
    expect(context.F.poiCoverageReviewed).toBe(false); expect(context.F.poiAttested).toBe(false);
    api.invalidateModelReview(true);
    expect(context.F.operatorsConfirmed).toBe(false);
    expect(document.checked.some(x => x.selector.includes("operatorsConfirmed"))).toBe(true);
  });

  it("matches the server-owned model premium once, including the exact MSRP ratio and ACV/MSRP split", () => {
    const input = { state: "FL" as const, effectiveOn: "2026-12-12", expiresOn: "2027-12-12", vehicles: [modelVehicle("one", 23325), modelVehicle("two", 23325)] };
    const server = calculateKlutchModelPremium(input);
    expect(server.vehicles[0].totalPremium).toBe(1820);
    expect(server.vehicles[0].coverages.find(c => c.label === "Comprehensive")?.premium).toBe(268.86);
    expect(server.vehicles[0].coverages.find(c => c.label === "Collision")?.premium).toBe(517.05);
    expect(server.vehicles[0].coverages.find(c => c.label === "Comprehensive")!.premium + server.vehicles[0].coverages.find(c => c.label === "Collision")!.premium).toBe(785.91);
    expect(server.totalPremium).toBe(3640);
    expect(785.91 / 23325).toBeCloseTo(0.0336938907, 10);
    expect(268.86 / 785.91).toBeCloseTo(0.3421002405, 10);
  });

  it("keeps the active HTML helper in sync and isolates model output from issued and legacy rendering", () => {
    const start = htmlSource.indexOf("/* KLUTCH_MODEL_FORM_START */");
    const end = htmlSource.indexOf("/* KLUTCH_MODEL_FORM_END */");
    expect(start).toBeGreaterThanOrEqual(0); expect(end).toBeGreaterThan(start);
    expect(htmlSource.slice(start + "/* KLUTCH_MODEL_FORM_START */".length, end).trim()).toBe(helperSource.trim());
    expect(htmlSource).toContain('if(d==="dec"&&!s.issuedTermRendering&&typeof isModelDeclaration==="function"&&isModelDeclaration(s))return renderModelDeclaration(s,false);');
    expect(htmlSource).toContain('if(typeof isModelDeclaration==="function"&&isModelDeclaration(t))return renderModelDeclaration(');
    expect(htmlSource).toContain('Object.assign({},F,{issuedTermRendering:true');
    expect(htmlSource).toContain('if(F.sourceMode==="existing")');
    expect(htmlSource).toContain('hydrateDeclarationModel(r)');
    expect(htmlSource).not.toContain('function buildDoc(d,pol,claim,s){\n if(d==="dec"&&typeof isModelDeclaration');
    expect(htmlSource).toContain("const state=Object.assign({},F,{issuedTermRendering:true");
    expect(htmlSource).toContain("return buildDoc(\"dec\",pol,null,state)");
  });

  it("retains a standalone legacy derive contract without routing it through model vehicles", () => {
    const derive = htmlSource.slice(htmlSource.indexOf("function derive(F){"), htmlSource.indexOf("const KLUTCH_DEFAULT_HANDLER"));
    const context = { RULES: { FL: { bi: [10000, 20000], pd: 10000, pip: { lim: 10000, waive: false }, umIncluded: false, umReject: false } }, F: { st: "FL", eff: "2026-12-12", exp: "2027-12-12", pip: "a", um: "a" }, mdPipAt: () => "elected", mdPipDetailsAt: () => "", usd: (n: number) => `$${n.toLocaleString("en-US")}`, weeks: () => 52, WEEKLY: 35, W: { bi: 30, pd: 12, coll: 25, comp: 13, pip: 8 } } as any;
    vm.runInNewContext(`${derive}\nthis.__derive=derive;`, context);
    expect(context.__derive(context.F).wk).toBe(52);
    expect(context.__derive(context.F).cov.bi).toContain("each person");
    expect(context.__derive(context.F).cov.compP).toBe("268.86");
  });
});
