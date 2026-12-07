import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  policy: null as any, terms: [] as any[], claims: [] as any[], documents: [] as any[],
  reads: [] as string[], writes: [] as { sql: string; args: any[] }[], committed: 0, rolledBack: 0,
}));
// This suite never loads a mysql driver connection: every statement is handled
// locally, unknown statements fail closed, and only synthetic fixtures are used.
vi.mock("mysql2/promise", () => ({ default: { createConnection: vi.fn(async () => ({
  beginTransaction: vi.fn(), end: vi.fn(),
  commit: async () => { h.committed++; }, rollback: async () => { h.rolledBack++; },
  execute: async (sql: string, args: any[] = []) => {
    if (sql.startsWith("SELECT")) {
      h.reads.push(sql);
      if (sql.includes("FROM klutch_signoff_settings")) return [[], []];
      if (sql.includes("FROM klutch_policies")) return [h.policy?.id === args[0] ? [h.policy] : [], []];
      if (sql.includes("FROM klutch_policy_terms")) {
        const rows = h.terms.filter(term => sql.includes("WHERE id =") ? term.id === args[0] && term.policy_id === args[1] : term.policy_id === args[0]);
        return [rows.sort((a, b) => b.term_number - a.term_number || b.revision_number - a.revision_number).slice(0, 1), []];
      }
      if (sql.includes("FROM klutch_claims")) return [h.claims.filter(claim => sql.includes("snapsheet_claim_number =") ? claim.snapsheet_claim_number === args[0] : sql.includes("klutch_claim_number =") ? claim.klutch_claim_number === args[0] : claim.id === args[0]), []];
      throw new Error(`Unexpected synthetic read: ${sql}`);
    }
    const id = 8000 + h.writes.length;
    h.writes.push({ sql, args: structuredClone(args) });
    if (sql.startsWith("INSERT INTO klutch_policy_documents")) h.documents.push({ id, policyId: args[0], claimId: args[1], termId: args[2], type: args[3], policyNumber: args[7], klutchClaimNumber: args[8], memberName: args[9], snapshot: JSON.parse(args[11]) });
    else if (sql.startsWith("INSERT INTO klutch_claims")) h.claims.push({ id, policy_id: args[0], klutch_claim_number: args[1], snapsheet_claim_number: args[2] });
    else if (!sql.startsWith("INSERT INTO klutch_policy_events")) throw new Error(`Unexpected synthetic write: ${sql}`);
    return [{ insertId: id, affectedRows: 1 }, []];
  },
})) } }));

import { recordKlutchDocument } from "./klutchPolicies";
import { klutchPoliciesRouter } from "./routers/klutchPolicies";
const actor = { userId: 999999, name: "SYNTHETIC operator" };
const policyId = 999998;
const issuedTerms = {
  leaseId: "SYNTHETIC RENTAL", memberName: "SYNTHETIC MEMBER", memberNumber: "SYNTHETIC MEMBER ID",
  vehicle: "SYNTHETIC VEHICLE", vin: "5YJ3E1EA1RF000001", state: "VA", effectiveOn: "2025-08-01", expiresOn: "2026-08-01",
  termMonths: 12, transactionType: "new", coverages: [{ label: "Bodily Injury Liability", limit: "$50,000 / $100,000", premium: 546 }],
  totalPremium: 1820, pipWaived: false, umRejected: false, hn: "Historical issued handler", ht: "Historical issued title",
};
const snapshot = () => ({ policyNumber: h.policy.policy_number, leaseId: issuedTerms.leaseId, memberName: issuedTerms.memberName, memberNumber: issuedTerms.memberNumber, vin: issuedTerms.vin, state: issuedTerms.state, effectiveOn: issuedTerms.effectiveOn, expiresOn: issuedTerms.expiresOn });
const input = (claimNumber = "SYNTHETIC FILE B") => ({ policyId, termId: 101, documentType: "declarations" as const, claimNumber, snapshot: snapshot() });
const noPolicyOrClaimWrites = () => expect(h.writes.every(write => write.sql.startsWith("INSERT INTO klutch_policy_documents") || write.sql.startsWith("INSERT INTO klutch_policy_events"))).toBe(true);

beforeEach(() => {
  // A dummy URL satisfies the service configuration guard only. mysql is mocked.
  vi.stubEnv("DATABASE_URL", "mysql://synthetic-never-connected.invalid/test");
  h.policy = { id: policyId, policy_number: "KIC-VA-999998", member_name: "SYNTHETIC CURRENT MEMBER", status: "active", state: "VA", terms: JSON.stringify({ ...issuedTerms, effectiveOn: "2026-08-01", expiresOn: "2027-08-01", transactionType: "renewal" }) };
  h.terms = [
    { id: 101, policy_id: policyId, term_number: 1, revision_number: 1, effective_on: issuedTerms.effectiveOn, expires_on: issuedTerms.expiresOn, terms: JSON.stringify(issuedTerms) },
    { id: 102, policy_id: policyId, term_number: 2, revision_number: 1, effective_on: "2026-08-01", expires_on: "2027-08-01", terms: h.policy.terms },
  ];
  h.claims = [
    { id: 201, policy_id: policyId, klutch_claim_number: "KC-AAAAAA", snapsheet_claim_number: "SYNTHETICFILEA" },
    { id: 202, policy_id: 999997, klutch_claim_number: "KC-BBBBBB", snapsheet_claim_number: "SYNTHETICFILEB" },
  ];
  h.documents = []; h.reads = []; h.writes = []; h.committed = 0; h.rolledBack = 0;
});
afterEach(() => vi.unstubAllEnvs());

describe("DEC copies belong to their issued policy term, not the requesting claim file", () => {
  it("obtains the same historical DEC for own, other-policy, unmapped and absent claim contexts without allocating or moving a claim", async () => {
    const before = JSON.stringify({ policy: h.policy, terms: h.terms, claims: h.claims });
    const results = [];
    for (const claimNumber of [" synthetic file a ", "SYNTHETIC FILE B", "SYNTHETIC NEW FILE", ""]) results.push(await recordKlutchDocument(input(claimNumber), actor));
    for (const result of results) {
      expect(result).toMatchObject({ klutchClaimNumber: null, deliveryStatus: "CREATED_NOT_SENT", declaration: { termId: 101, effectiveOn: issuedTerms.effectiveOn, expiresOn: issuedTerms.expiresOn, terms: issuedTerms }, signoff: { name: "Morgan Ellis", title: "Liability Claims Specialist" } });
    }
    expect(h.documents).toHaveLength(4);
    for (const document of h.documents) expect(document).toMatchObject({ policyId, claimId: null, termId: 101, type: "declarations", klutchClaimNumber: null, memberName: issuedTerms.memberName, snapshot: { documentScope: "policy", issuedDeclaration: { terms: issuedTerms } } });
    expect(h.documents.map(document => document.snapshot.sourceClaimNumber)).toEqual(["synthetic file a", "SYNTHETIC FILE B", "SYNTHETIC NEW FILE", null]);
    expect(h.reads.some(sql => sql.includes("FROM klutch_claims"))).toBe(false);
    expect(JSON.stringify({ policy: h.policy, terms: h.terms, claims: h.claims })).toBe(before);
    noPolicyOrClaimWrites(); expect(h.committed).toBe(4);
  });

  it("keeps stored term bytes and caller snapshot unchanged, including historic sign-off, premiums, elections and coverage", async () => {
    const request = input(), beforeRequest = JSON.stringify(request), beforeTerms = JSON.stringify(h.terms);
    const result = await recordKlutchDocument(request, actor);
    expect(result.declaration?.terms).toEqual(issuedTerms);
    expect(JSON.stringify(h.terms)).toBe(beforeTerms); expect(JSON.stringify(request)).toBe(beforeRequest);
    expect(h.documents[0].snapshot).toMatchObject({ hn: "Morgan Ellis", ht: "Liability Claims Specialist", issuedDeclaration: { terms: { hn: issuedTerms.hn, ht: issuedTerms.ht } } });
  });

  it("uses the latest issued term only when no historical term is requested", async () => {
    const result = await recordKlutchDocument({ policyId, documentType: "declarations", snapshot: {} }, actor);
    expect(result.declaration?.termId).toBe(102); expect(h.documents[0].termId).toBe(102);
  });

  it.each(["leaseId", "memberName", "memberNumber", "vin", "state", "effectiveOn", "expiresOn", "policyNumber"])("rejects an incompatible %s with actionable policy/member/rental guidance and no writes", async key => {
    await expect(recordKlutchDocument({ ...input(), snapshot: { ...snapshot(), [key]: "SYNTHETIC WRONG" } }, actor)).rejects.toThrow(/DEC.*does not match.*correct policy and term.*do not create a duplicate policy or move a claim/);
    expect(h.writes).toEqual([]); expect(h.rolledBack).toBe(1);
  });

  it.each(["member", "mno", "st", "eff", "exp", "pn"])("also validates printable-app %s aliases", async key => {
    await expect(recordKlutchDocument({ ...input(), termId: undefined, snapshot: { [key]: "SYNTHETIC WRONG" } }, actor)).rejects.toThrow(/DEC.*does not match/);
    expect(h.writes).toEqual([]);
  });

  it("retains automatic original-plus-renewal packets: explicit termId owns each term, not the original form's legacy dates", async () => {
    const result = await recordKlutchDocument({ ...input(), termId: 102, snapshot: { member: issuedTerms.memberName, mno: issuedTerms.memberNumber, vin: issuedTerms.vin, st: issuedTerms.state, eff: issuedTerms.effectiveOn, exp: issuedTerms.expiresOn } }, actor);
    expect(result.declaration).toMatchObject({ termId: 102, effectiveOn: "2026-08-01", expiresOn: "2027-08-01" });
    expect(h.documents[0].snapshot.issuedDeclaration).toMatchObject({ termId: 102, effectiveOn: "2026-08-01", expiresOn: "2027-08-01" });
    noPolicyOrClaimWrites();
  });

  it("rejects a term from another policy even with matching dates and a missing policy without writes", async () => {
    h.terms.push({ ...h.terms[0], id: 103, policy_id: 999997 });
    await expect(recordKlutchDocument({ ...input(), termId: 103 }, actor)).rejects.toThrow(/selected.*term.*not found/);
    await expect(recordKlutchDocument({ ...input(), policyId: 999996 }, actor)).rejects.toThrow(/policy not found/);
    expect(h.writes).toEqual([]);
  });

  it.each(["tnc_denial", "carrier_position", "direction_of_pay", "endorsement"] as const)("keeps %s guarded when the claim already belongs to another policy", async documentType => {
    const before = JSON.stringify(h.claims);
    await expect(recordKlutchDocument({ ...input(), documentType }, actor)).rejects.toThrow(/already mapped to another Klutch policy.*Claim-specific documents.*Check the member, rental, VIN and loss date/);
    expect(h.writes).toEqual([]); expect(JSON.stringify(h.claims)).toBe(before);
  });

  it("still reuses the correct mapping and allocates a unique claim only for claim-specific documents", async () => {
    const denial = await recordKlutchDocument({ ...input(" synthetic file a "), documentType: "tnc_denial" }, actor);
    expect(denial.klutchClaimNumber).toBe("KC-AAAAAA"); expect(h.documents[0].claimId).toBe(201);
    const carrier = await recordKlutchDocument({ ...input("SYNTHETIC NEW FILE"), documentType: "carrier_position" }, actor);
    expect(carrier.klutchClaimNumber).toMatch(/^KC-/); expect(h.claims).toHaveLength(3);
    expect(h.claims[1]).toMatchObject({ policy_id: 999997, klutch_claim_number: "KC-BBBBBB" });
  });

  it("keeps sign-off tamper checks and authentication mandatory", async () => {
    await expect(recordKlutchDocument({ ...input(), snapshot: { ...snapshot(), handlerName: "FORGED" } }, actor)).rejects.toMatchObject({ status: 403 });
    const caller = klutchPoliciesRouter.createCaller({ user: null, req: { headers: {} } as any, res: {} as any });
    await expect(caller.recordDocument(input())).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(h.writes).toEqual([]);
  });
});
