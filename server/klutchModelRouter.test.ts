import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

const h = vi.hoisted(() => ({
  calls: { issue: [] as any[], renew: [] as any[], correct: [] as any[] },
  owner: { id: 90001, openId: "SYNTHETIC_OWNER_OPEN_ID", role: "user", name: "Synthetic Handler", email: "synthetic@example.invalid" },
}));

vi.mock("./_core/env", () => ({ ENV: { ownerOpenId: "SYNTHETIC_OWNER_OPEN_ID" } }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: async () => h.owner } }));
// Access is outside this policy-schema contract; never consult application storage.
vi.mock("./avowWorkspaceAccess", () => ({ assertClaimsAccess: vi.fn(async () => undefined) }));
vi.mock("./klutchSignoff", () => ({
  assertCanonicalKlutchSignoff: () => undefined,
  getKlutchSignoff: async () => ({ name: "Morgan Ellis", title: "Liability Claims Specialist", revision: 0 }),
  klutchSignoffInfo: async () => ({ signoff: { name: "Morgan Ellis", title: "Liability Claims Specialist", revision: 0 }, canEdit: false }),
  klutchSignoffInputSchema: z.object({ name: z.string(), title: z.string(), revision: z.number().int() }),
  KlutchSignoffError: class KlutchSignoffError extends Error {},
  updateKlutchSignoff: vi.fn(),
}));
vi.mock("./klutchPolicies", () => ({
  issueKlutchPolicy: vi.fn(async (input: any, actor: any) => { h.calls.issue.push({ input, actor }); return { kind: "issued", received: input }; }),
  renewKlutchPolicy: vi.fn(async (policyId: number, effectiveOn: string, expiresOn: string, terms: any, actor: any) => { h.calls.renew.push({ policyId, effectiveOn, expiresOn, terms, actor }); return { kind: "renewed", received: { policyId, effectiveOn, expiresOn, terms, actor } }; }),
  correctKlutchPolicy: vi.fn(async (policyId: number, terms: any, actor: any) => { h.calls.correct.push({ policyId, terms, actor }); return { kind: "corrected", received: { policyId, terms, actor } }; }),
  cancelKlutchPolicy: vi.fn(), findKlutchPoliciesByVin: vi.fn(), getKlutchPolicy: vi.fn(), listKlutchPolicies: vi.fn(), loadKlutchDraft: vi.fn(), recordKlutchDocument: vi.fn(), saveKlutchDraft: vi.fn(),
}));

import { klutchPoliciesRouter } from "./routers/klutchPolicies";

const request = { headers: { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }, get: () => "localhost:3000" } as any;
const actor = { userId: h.owner.id, name: h.owner.name };
const caller = () => klutchPoliciesRouter.createCaller({ user: h.owner as any, userClaims: h.owner as any, workspaceUser: null, resolveClaimsUser: async () => h.owner as any, req: request, res: {} as any });

function vehicle(index = 0) {
  return {
    id: `model-${index + 1}`,
    vehicle: `2026 Synthetic Model ${index + 1}`,
    vin: `5YJ3E1EA1RF${String(index).padStart(6, "0")}`,
    valueBasis: "acv" as const,
    baseMsrp: index ? 235800 : 270300,
    comprehensiveDeductible: "$1,000",
    collisionDeductible: "$1,000",
    totalPremium: 1,
    coverages: [{ label: "Forged premium", limit: "Forged", premium: 1 }],
  };
}

function terms(transactionType: "new" | "renewal" | "correction" = "new") {
  return {
    leaseId: "LEASE-SYNTHETIC-001", memberName: "Synthetic Member", memberNumber: "MEM-001",
    vehicle: "2026 Synthetic Model 1", vin: vehicle().vin, state: "FL" as const,
    effectiveOn: "2026-12-12", expiresOn: "2027-12-12", termMonths: 12 as const, transactionType,
    coverages: [{ label: "Liability", limit: "$100,000", premium: 100000 }], totalPremium: 999999,
    tncUseNote: "", declarationModel: "model-2026-12" as const, vehicles: [vehicle(), vehicle(1)],
    lessor: "metrocars" as const, dateIssued: "2026-12-08", garagingSameAsMailing: false,
    garagingAddress: { street: "1 Synthetic Street", city: "Synthetic City", state: "FL" as const, zip: "00000" },
    operators: [{ name: "Synthetic Operator" }],
  };
}

describe("Klutch model policy router contract", () => {
  it("forwards bounded model schedules and optional metadata for issue, renew, and correct", async () => {
    const c = caller();
    const issueTerms = terms("new");
    await expect(c.issue({ issueRequestKey: "SYNTHETIC-ISSUE-001", leaseId: issueTerms.leaseId, state: "FL", effectiveOn: issueTerms.effectiveOn, expiresOn: issueTerms.expiresOn, terms: issueTerms, handler: { name: "Morgan Ellis", title: "Liability Claims Specialist" } })).resolves.toMatchObject({ kind: "issued" });
    const renewTerms = terms("renewal");
    await expect(c.renew({ policyId: 42, effectiveOn: "2027-12-12", expiresOn: "2028-12-12", terms: { ...renewTerms, effectiveOn: "2027-12-12", expiresOn: "2028-12-12" }, handler: { name: "Morgan Ellis", title: "Liability Claims Specialist" } })).resolves.toMatchObject({ kind: "renewed" });
    const correctTerms = terms("correction");
    await expect(c.correct({ policyId: 42, terms: correctTerms, handler: { name: "Morgan Ellis", title: "Liability Claims Specialist" } })).resolves.toMatchObject({ kind: "corrected" });

    expect(h.calls.issue[0].input.terms).toMatchObject({ declarationModel: "model-2026-12", lessor: "metrocars", dateIssued: "2026-12-08", garagingSameAsMailing: false, garagingAddress: { state: "FL" }, operators: [{ name: "Synthetic Operator" }] });
    expect(h.calls.issue[0].input.terms.vehicles).toHaveLength(2);
    expect(h.calls.issue[0].input.terms.vehicles.map((v: any) => v.id)).toEqual(["model-1", "model-2"]);
    expect(h.calls.issue[0].input.terms.vehicles[0]).not.toHaveProperty("totalPremium");
    expect(h.calls.issue[0].input.terms.vehicles[0]).not.toHaveProperty("coverages");
    expect(h.calls.issue[0].input.terms.vehicles[0]).not.toHaveProperty("statedValue");
    expect(h.calls.issue[0].input.terms.vehicles[0]).not.toHaveProperty("use");
    expect(h.calls.issue[0].input.terms.vehicles[0].baseMsrp).toBe(270300);
    expect(h.calls.renew[0].terms.declarationModel).toBe("model-2026-12");
    expect(h.calls.renew[0].terms.vehicles.map((v: any) => v.id)).toEqual(["model-1", "model-2"]);
    expect(h.calls.correct[0].terms.declarationModel).toBe("model-2026-12");
    expect(h.calls.correct[0].terms.vehicles.map((v: any) => v.id)).toEqual(["model-1", "model-2"]);
    expect(h.calls.issue[0].actor).toEqual({ ...actor, handlerName: "Morgan Ellis", handlerTitle: "Liability Claims Specialist" });
  });

  it("accepts legacy terms without a schedule and does not force a model tag", async () => {
    const legacy = terms("new");
    delete (legacy as any).declarationModel;
    delete (legacy as any).vehicles;
    await caller().issue({ issueRequestKey: "SYNTHETIC-LEGACY-001", leaseId: legacy.leaseId, state: "FL", effectiveOn: legacy.effectiveOn, expiresOn: legacy.expiresOn, terms: legacy });
    expect(h.calls.issue.at(-1).input.terms).not.toHaveProperty("declarationModel");
    expect(h.calls.issue.at(-1).input.terms).not.toHaveProperty("vehicles");
  });

  it.each(["acv", "stated"])("forwards blank and omitted %s MSRP without replacing a positive MSRP", async valueBasis => {
    const input: any = terms();
    input.vehicles = [
      { ...vehicle(), valueBasis, statedValue: 99999, baseMsrp: "" },
      { ...vehicle(1), valueBasis, statedValue: 99999, baseMsrp: undefined },
      { ...vehicle(2), valueBasis, statedValue: 99999, baseMsrp: 235800 },
    ];
    await caller().issue({ issueRequestKey: "SYNTHETIC-OPTIONAL-001", leaseId: input.leaseId, state: "FL", effectiveOn: input.effectiveOn, expiresOn: input.expiresOn, terms: input });
    expect(h.calls.issue.at(-1).input.terms.vehicles.map((v: any) => v.baseMsrp)).toEqual([undefined, undefined, 235800]);
    expect(h.calls.issue.at(-1).input.terms.vehicles.every((v: any) => v.valueBasis === valueBasis && v.statedValue === 99999)).toBe(true);
  });

  it.each([0, -1, Infinity, -Infinity, NaN, null, " ", "bad", "123", 100000001])("rejects supplied invalid MSRP %s at the schema boundary", async baseMsrp => {
    const input: any = terms(); input.vehicles[0].baseMsrp = baseMsrp;
    const before = h.calls.issue.length;
    await expect(caller().issue({ issueRequestKey: "SYNTHETIC-INVALID-001", leaseId: input.leaseId, state: "FL", effectiveOn: input.effectiveOn, expiresOn: input.expiresOn, terms: input })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(h.calls.issue).toHaveLength(before);
  });

  it.each([
    ["eleven vehicles", () => ({ ...terms(), vehicles: Array.from({ length: 11 }, (_, i) => vehicle(i)) })],
    ["bad state", () => ({ ...terms(), state: "ZZ" })],
    ["invalid MSRP", () => ({ ...terms(), vehicles: [{ ...vehicle(), baseMsrp: 0 }, vehicle(1)] })],
  ])("rejects %s before issuance", async (_label, makeTerms) => {
    const before = h.calls.issue.length;
    const bad = makeTerms() as any;
    await expect(caller().issue({ issueRequestKey: "SYNTHETIC-BAD-001", leaseId: bad.leaseId, state: bad.state, effectiveOn: bad.effectiveOn, expiresOn: bad.expiresOn, terms: bad })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(h.calls.issue).toHaveLength(before);
  });

  it("accepts the router bounds for optional schedules, operators, and metadata", async () => {
    const input = terms();
    input.vehicles = Array.from({ length: 10 }, (_, i) => vehicle(i));
    input.operators = Array.from({ length: 10 }, (_, i) => ({ name: `Operator ${i + 1}` }));
    await caller().issue({ issueRequestKey: "SYNTHETIC-BOUNDS-001", leaseId: input.leaseId, state: "FL", effectiveOn: input.effectiveOn, expiresOn: input.expiresOn, terms: input });
    expect(h.calls.issue.at(-1).input.terms.vehicles).toHaveLength(10);
    expect(h.calls.issue.at(-1).input.terms.operators).toHaveLength(10);
  });
});
