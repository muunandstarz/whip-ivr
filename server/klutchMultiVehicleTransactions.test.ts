import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KlutchPolicyTerms } from "@shared/klutchPolicy";

const h = vi.hoisted(() => ({
  store: { policies: [] as any[], terms: [] as any[], documents: [] as any[], events: [] as any[], register: {} as Record<string, number | null>, sequence: 100099 },
  before: null as any, reads: [] as { sql: string; args: any[] }[], writes: [] as { sql: string; args: any[] }[],
  commits: 0, rollbacks: 0, ends: 0, connections: 0, failTerms: false,
}));
// The real mysql module is replaced before service import. Unknown SQL fails
// closed; rollback restores the whole synthetic transaction, not only a counter.
vi.mock("mysql2/promise", () => ({ default: { createConnection: async (url: string) => {
  if (url !== "mysql://synthetic-never-connected.invalid/multi-vehicle") throw new Error("No live database access is permitted");
  h.connections++;
  return {
    beginTransaction: async () => { h.before = structuredClone(h.store); },
    commit: async () => { h.commits++; h.before = null; },
    rollback: async () => { h.rollbacks++; if (h.before) h.store = h.before; h.before = null; },
    end: async () => { h.ends++; },
    execute: async (rawSql: string, args: any[] = []) => {
      const sql = rawSql.replace(/\s+/g, " ").trim();
      if (sql.startsWith("SELECT")) {
        h.reads.push({ sql, args: structuredClone(args) });
        if (sql.includes("FROM klutch_signoff_settings")) return [[], []];
        if (sql.includes("FROM klutch_vin_register")) return [[{ vin_normalized: args[0] }], []];
        if (sql.includes("FROM klutch_number_sequences")) return [[{ last_issued: h.store.sequence }], []];
        if (sql.includes("FROM klutch_policies")) {
          const policies = h.store.policies.filter(policy => {
            if (sql.includes("issue_request_key =")) return policy.issue_request_key === args[0];
            if (sql.includes("vin_normalized =")) {
              const terms = typeof policy.terms === "string" ? JSON.parse(policy.terms) : policy.terms;
              return (!sql.includes("status = 'active'") || policy.status === "active") && (policy.vin_normalized === args[0] || terms.vehicles?.some((vehicle: any) => vehicle.vin === args[0]));
            }
            return policy.id === args[0];
          });
          return [policies, []];
        }
        if (sql.includes("FROM klutch_policy_terms")) {
          const terms = h.store.terms.filter(term => sql.includes("WHERE id =") ? term.id === args[0] && term.policy_id === args[1] : term.policy_id === args[0]).sort((a, b) => b.term_number - a.term_number || b.revision_number - a.revision_number);
          return [sql.includes("LIMIT 1") ? terms.slice(0, 1) : terms, []];
        }
        throw new Error(`Unexpected synthetic read: ${sql}`);
      }
      h.writes.push({ sql, args: structuredClone(args) });
      if (sql.startsWith("INSERT IGNORE INTO klutch_vin_register")) {
        if (!(args[0] in h.store.register)) h.store.register[args[0]] = null;
      } else if (sql.startsWith("UPDATE klutch_vin_register")) h.store.register[args[1]] = args[0];
      else if (sql.startsWith("INSERT INTO klutch_number_sequences")) h.store.sequence = Math.max(h.store.sequence, args[0]);
      else if (sql.startsWith("UPDATE klutch_number_sequences")) h.store.sequence = args[0];
      else if (sql.startsWith("INSERT INTO klutch_policies")) {
        const id = 9000 + h.store.policies.length;
        h.store.policies.push({ id, policy_number: args[0], policy_sequence: args[1], issue_request_key: args[2], initial_issue_fingerprint: args[3], lease_id: args[4], member_name: args[5], member_number: args[6], vin_normalized: args[7], vehicle: args[8], previous_policy_id: args[9], new_lease_confirmed: args[10], state: args[11], effective_on: args[12], expires_on: args[13], initial_issue_reference_on: args[14], initial_issue_term_count: args[15], terms: args[16], status: "active", cancelled_on: null });
        return [{ insertId: id, affectedRows: 1 }, []];
      } else if (sql.startsWith("INSERT INTO klutch_policy_terms")) {
        if (h.failTerms) throw new Error("SYNTHETIC term insert failure");
        const id = 10000 + h.store.terms.length;
        const correction = sql.includes("'correction'");
        const renewal = sql.includes("'renewal'");
        h.store.terms.push({ id, policy_id: args[0], term_number: args[1], revision_number: correction ? args[2] : 1, term_months: correction ? args[3] : args[2], transaction_type: correction ? "correction" : renewal ? "renewal" : args[3], effective_on: args[4], expires_on: args[5], terms: args[6] });
        return [{ insertId: id, affectedRows: 1 }, []];
      } else if (sql.startsWith("UPDATE klutch_policies SET effective_on")) {
        const policy = h.store.policies.find(policy => policy.id === args[8]);
        Object.assign(policy, { effective_on: args[0], expires_on: args[1], terms: args[2], member_name: args[3], member_number: args[4], vehicle: args[5] });
      } else if (sql.startsWith("INSERT INTO klutch_policy_events")) h.store.events.push({ sql, args: structuredClone(args) });
      else if (sql.startsWith("INSERT INTO klutch_policy_documents")) {
        const id = 11000 + h.store.documents.length;
        h.store.documents.push({ id, claimId: args[1], termId: args[2], documentType: args[3], version: args[4], status: args[5], snapshot: JSON.parse(args[11]) });
        return [{ insertId: id, affectedRows: 1 }, []];
      } else throw new Error(`Unexpected synthetic write: ${sql}`);
      return [{ insertId: 0, affectedRows: 1 }, []];
    },
  };
} } }));

import { issueKlutchPolicy, renewKlutchPolicy, correctKlutchPolicy, recordKlutchDocument, findKlutchPoliciesByVin } from "./klutchPolicies";
const actor = { userId: 999999, name: "SYNTHETIC policy operator" };
const primaryVin = "5YJ3E1EA1RF000002", secondaryVin = "5YJ3E1EA1RF000001";
function modelTerms(): KlutchPolicyTerms {
  return {
    leaseId: "SYNTHETIC lease", memberName: "SYNTHETIC member", memberNumber: "SYNTHETIC member ID",
    vehicle: "2026 SYNTHETIC Turbo", vin: primaryVin,
    state: "FL", effectiveOn: "2026-12-12", expiresOn: "2027-12-12", termMonths: 12, transactionType: "new",
    declarationModel: "model-2026-12", lessor: "sunbeam", dateIssued: "2026-12-08",
    garagingSameAsMailing: false, garagingAddress: { street: "1 SYNTHETIC Street", city: "SYNTHETIC City", state: "FL", zip: "00000" }, operators: [{ name: "SYNTHETIC operator" }],
    vehicles: [
      { id: "synthetic-turbo", vehicle: "2026 SYNTHETIC Turbo", vin: primaryVin, valueBasis: "stated", statedValue: 270300, baseMsrp: 270300, comprehensiveDeductible: "$1,000", collisionDeductible: "$1,000", bodyStyle: "Coupe", use: "Personal use", totalPremium: 1 },
      { id: "synthetic-gt3", vehicle: "2026 SYNTHETIC GT3", vin: secondaryVin, valueBasis: "stated", statedValue: 235800, baseMsrp: 235800, comprehensiveDeductible: "$1,000", collisionDeductible: "$1,000", totalPremium: 1 },
    ], coverages: [{ label: "Forged coverage", limit: "Forged", premium: 1 }], totalPremium: 1, tncUseNote: "",
  };
}
const issueInput = (terms = modelTerms()) => ({ issueRequestKey: "synthetic-multivehicle-request", leaseId: terms.leaseId, state: terms.state, effectiveOn: terms.effectiveOn, expiresOn: terms.expiresOn, terms });
const termJSON = (term: any) => typeof term.terms === "string" ? JSON.parse(term.terms) : term.terms;
const currentTerms = () => termJSON(h.store.policies[0]) as KlutchPolicyTerms;
function otherPolicy(vin: string, asSecondary = false) {
  const terms = modelTerms();
  h.store.policies.push({ id: 8999, policy_number: "KIC-FL-899999", status: "active", vin_normalized: asSecondary ? "5YJ3E1EA1RF000003" : vin, terms: JSON.stringify({ ...terms, vehicles: asSecondary ? [{ ...terms.vehicles![1], vin }] : undefined }) });
}

beforeEach(() => {
  // DATABASE_URL is explicitly blank on the command line. This value exists
  // only to pass the guard in a driver-mocked, synthetic transaction test.
  vi.stubEnv("DATABASE_URL", "mysql://synthetic-never-connected.invalid/multi-vehicle");
  h.store = { policies: [], terms: [], documents: [], events: [], register: {}, sequence: 100099 };
  h.before = null; h.reads = []; h.writes = []; h.commits = 0; h.rollbacks = 0; h.ends = 0; h.connections = 0; h.failTerms = false;
});
afterEach(() => vi.unstubAllEnvs());

describe("multi-vehicle policy transactions with synthetic rollback", () => {
  it("issues one policy, locks all VINs in sorted order, mirrors the first vehicle and registers every VIN", async () => {
    const input = issueInput(), before = JSON.stringify(input);
    const result = await issueKlutchPolicy(input, actor);
    expect(result.replayed).toBe(false);
    expect(result.policy).toMatchObject({ vin: primaryVin, vehicle: "2026 SYNTHETIC Turbo", terms: { declarationModel: "model-2026-12", totalPremium: 19120.66, lessor: "sunbeam", dateIssued: "2026-12-08", garagingSameAsMailing: false, operators: [{ name: "SYNTHETIC operator" }] } });
    expect(result.policy.terms.vehicles!.map(vehicle => vehicle.totalPremium)).toEqual([10141.55, 8979.11]);
    expect(result.policy.terms.vehicles!.every(vehicle => vehicle.coverages!.length >= 7)).toBe(true);
    expect(result.declarationTerms).toHaveLength(1);
    expect(result.declarationTerms[0].terms).toEqual(result.policy.terms);
    expect(h.reads.filter(read => read.sql.includes("FROM klutch_vin_register")).map(read => read.args[0])).toEqual([secondaryVin, primaryVin]);
    expect(h.reads.filter(read => read.sql.includes("status = 'active'")).every(read => read.sql.includes("JSON_CONTAINS"))).toBe(true);
    expect(h.store.register).toEqual({ [primaryVin]: result.policy.id, [secondaryVin]: result.policy.id });
    expect(h.store.policies).toHaveLength(1); expect(h.store.terms).toHaveLength(1);
    expect(h.commits).toBe(1); expect(h.rollbacks).toBe(0); expect(h.ends).toBe(1);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("issues an explicit ACV/MSRP schedule with no personal use or stated value and retains ACV limits", async () => {
    const terms = modelTerms();
    terms.vehicles = terms.vehicles!.map(vehicle => ({ ...vehicle, valueBasis: "acv", statedValue: undefined, use: undefined }));
    const result = await issueKlutchPolicy(issueInput(terms), actor);
    expect(result.policy.terms.totalPremium).toBe(19120.66);
    expect(result.policy.terms.vehicles!.every(vehicle => vehicle.valueBasis === "acv" && vehicle.statedValue === undefined && vehicle.use === undefined)).toBe(true);
    expect(result.policy.terms.coverages.find(coverage => coverage.label === "Comprehensive")?.limit).toBe("Actual Cash Value");
  });

  it.each(["acv", "stated"] as const)("issues and replays blank/omitted %s MSRP with the existing per-vehicle weekly allocation", async valueBasis => {
    const terms = modelTerms();
    terms.vehicles = terms.vehicles!.map((vehicle, index) => ({ ...vehicle, valueBasis, baseMsrp: index ? "" : undefined })) as KlutchPolicyTerms["vehicles"];
    const input = issueInput(terms), before = JSON.stringify(input);
    const issued = await issueKlutchPolicy(input, actor);
    expect(issued.policy.terms.totalPremium).toBe(3640);
    expect(issued.policy.terms.vehicles!.map(vehicle => vehicle.totalPremium)).toEqual([1820, 1820]);
    expect(issued.policy.terms.vehicles!.every(vehicle => vehicle.baseMsrp === undefined && vehicle.valueBasis === valueBasis)).toBe(true);
    expect(issued.policy.terms.vehicles!.map(vehicle => vehicle.statedValue)).toEqual([270300, 235800]);
    expect(issued.declarationTerms[0].terms).toEqual(issued.policy.terms);
    expect(termJSON(h.store.terms[0])).toEqual(issued.policy.terms);
    expect(h.reads.filter(read => read.sql.includes("FROM klutch_vin_register")).map(read => read.args[0])).toEqual([secondaryVin, primaryVin]);
    expect(h.store.register).toEqual({ [primaryVin]: issued.policy.id, [secondaryVin]: issued.policy.id });
    const stored = JSON.stringify(h.store), writes = h.writes.length;
    expect(JSON.stringify(input)).toBe(before);
    terms.vehicles!.forEach(vehicle => { delete vehicle.baseMsrp; });
    const replay = await issueKlutchPolicy(issueInput(terms), actor);
    expect(replay.replayed).toBe(true);
    expect(replay.policy).toEqual(issued.policy);
    expect(JSON.stringify(h.store)).toBe(stored); expect(h.writes).toHaveLength(writes);
  });

  it.each(["renewal", "correction"] as const)("retains mixed optional and positive MSRP on %s without rewriting issued history", async type => {
    const terms = modelTerms(); delete terms.vehicles![0].baseMsrp;
    const issued = await issueKlutchPolicy(issueInput(terms), actor);
    expect(issued.policy.terms.vehicles!.map(vehicle => vehicle.totalPremium)).toEqual([1820, 8979.11]);
    expect(issued.policy.terms.vehicles![1].baseMsrp).toBe(235800);
    const before = JSON.stringify(h.store.terms);
    const update = { ...currentTerms(), transactionType: type };
    delete update.vehicles; delete update.declarationModel;
    if (type === "renewal") { update.effectiveOn = "2027-12-12"; update.expiresOn = "2028-12-12"; }
    const result = type === "renewal" ? await renewKlutchPolicy(issued.policy.id, update.effectiveOn, update.expiresOn, update, actor) : await correctKlutchPolicy(issued.policy.id, update, actor);
    expect(result.terms.totalPremium).toBe(10799.11);
    expect(result.terms.vehicles!.map(vehicle => [vehicle.id, vehicle.baseMsrp])).toEqual([["synthetic-turbo", undefined], ["synthetic-gt3", 235800]]);
    expect(JSON.stringify(h.store.terms.slice(0, 1))).toBe(before);
    expect(h.store.register).toEqual({ [primaryVin]: issued.policy.id, [secondaryVin]: issued.policy.id });
  });

  it.each([0, -1, NaN, Infinity, -Infinity, "bad", " ", null, 100000001])("rejects actually supplied invalid MSRP %s before persistence", async baseMsrp => {
    const terms = modelTerms(); (terms.vehicles![0] as any).baseMsrp = baseMsrp;
    await expect(issueKlutchPolicy(issueInput(terms), actor)).rejects.toThrow(/base MSRP/);
    expect(h.connections).toBe(0); expect(h.writes).toEqual([]);
  });

  it("rejects a separate garaging address in a different policy state before persistence", async () => {
    const terms = modelTerms(); terms.garagingAddress!.state = "MD";
    await expect(issueKlutchPolicy(issueInput(terms), actor)).rejects.toThrow(/Garaging address state must match/);
    expect(h.connections).toBe(0); expect(h.writes).toEqual([]);
  });

  it.each([false, true])("rejects an active secondary VIN conflict (stored as secondary=%s), even with new-lease confirmation, and rolls back", async asSecondary => {
    otherPolicy(secondaryVin, asSecondary);
    const before = JSON.stringify(h.store);
    await expect(issueKlutchPolicy({ ...issueInput(), newLeaseConfirmed: true }, actor)).rejects.toThrow(/secondary vehicle.*duplicate another active policy/);
    expect(JSON.stringify(h.store)).toBe(before);
    expect(h.rollbacks).toBe(1); expect(h.commits).toBe(0);
    expect(h.writes.some(write => write.sql.startsWith("INSERT INTO klutch_policies"))).toBe(false);
  });

  it("preserves the existing primary new-lease confirmation rule", async () => {
    otherPolicy(primaryVin);
    await expect(issueKlutchPolicy(issueInput(), actor)).rejects.toThrow(/already has active policy.*confirm a new lease/);
    const result = await issueKlutchPolicy({ ...issueInput(), newLeaseConfirmed: true }, actor);
    expect(result.policy.previousPolicyId).toBe(8999);
    expect(result.policy.newLeaseConfirmed).toBe(true);
  });

  it("retains confirmed-primary new-lease behavior when correcting its multi-vehicle term", async () => {
    otherPolicy(primaryVin);
    const issued = await issueKlutchPolicy({ ...issueInput(), newLeaseConfirmed: true }, actor);
    const terms = termJSON(h.store.policies.find(policy => policy.id === issued.policy.id));
    const result = await correctKlutchPolicy(issued.policy.id, { ...terms, transactionType: "correction" }, actor);
    expect(result.previousPolicyId).toBe(8999);
    expect(result.terms.totalPremium).toBe(19120.66);
  });

  it("rolls back sequence allocation, policy insert and VIN register writes when the term insert fails", async () => {
    h.failTerms = true;
    const before = JSON.stringify(h.store);
    await expect(issueKlutchPolicy(issueInput(), actor)).rejects.toThrow("SYNTHETIC term insert failure");
    expect(JSON.stringify(h.store)).toBe(before);
    expect(h.writes.some(write => write.sql.startsWith("INSERT INTO klutch_policies"))).toBe(true);
    expect(h.rollbacks).toBe(1); expect(h.ends).toBe(1);
    h.failTerms = false;
    const retry = await issueKlutchPolicy(issueInput(), actor);
    expect(retry.policy.policyNumber).toBe("KIC-FL-100100");
  });

  it("replays the same immutable issued terms without new writes, including when client premium fields change", async () => {
    const input = issueInput();
    const first = await issueKlutchPolicy(input, actor);
    const before = JSON.stringify(h.store), writes = h.writes.length;
    const retryTerms = modelTerms(); retryTerms.totalPremium = 999999; retryTerms.vehicles![0].totalPremium = 999;
    retryTerms.coverages = [{ label: "Another untrusted premium", limit: "ignored", premium: 100 }];
    const replay = await issueKlutchPolicy(issueInput(retryTerms), actor);
    expect(replay.replayed).toBe(true); expect(replay.policy).toEqual(first.policy);
    expect(replay.declarationTerms).toEqual(first.declarationTerms);
    expect(JSON.stringify(h.store)).toBe(before); expect(h.writes).toHaveLength(writes);
    await expect(issueKlutchPolicy(issueInput({ ...modelTerms(), vehicles: modelTerms().vehicles!.map((vehicle, index) => index === 1 ? { ...vehicle, baseMsrp: 230000 } : vehicle) }), actor)).rejects.toThrow(/already used with different policy inputs/);
    expect(JSON.stringify(h.store)).toBe(before);
  });

  it("automatically issues calendar-contiguous model terms without rewriting earlier terms", async () => {
    const result = await issueKlutchPolicy({ ...issueInput(), referenceOn: "2028-12-12" }, actor);
    expect(result.declarationTerms).toHaveLength(3);
    expect(result.declarationTerms.map(term => [term.termNumber, term.effectiveOn, term.expiresOn])).toEqual([
      [3, "2028-12-12", "2029-12-12"], [2, "2027-12-12", "2028-12-12"], [1, "2026-12-12", "2027-12-12"],
    ]);
    expect(result.declarationTerms.every(term => term.terms.totalPremium === 19120.66)).toBe(true);
    expect(result.declarationTerms.every(term => term.terms.vehicles?.[1].id === "synthetic-gt3")).toBe(true);
  });

  it("retains an old single-VIN legacy policy's calculation and permissive legacy VIN format", async () => {
    const terms = modelTerms();
    delete terms.declarationModel; delete terms.vehicles; delete terms.lessor; delete terms.garagingAddress; delete terms.operators;
    terms.vin = "OLD-123";
    const result = await issueKlutchPolicy(issueInput(terms), actor);
    expect(result.policy.terms.totalPremium).toBe(1820);
    expect(result.policy.terms.vehicles).toBeUndefined();
    expect(result.policy.terms.coverages.find(coverage => coverage.label === "Comprehensive")?.limit).toBe("Actual Cash Value");
    expect(h.store.register).toEqual({ OLD123: result.policy.id });
  });

  it.each([
    ["missing model", { declarationModel: undefined }], ["unsupported model", { declarationModel: "invalid" }],
    ["primary mismatch", { vin: "5YJ3E1EA1RF000003" }], ["invalid lessor", { lessor: "foreign" }],
    ["invalid date issued", { dateIssued: "2026-02-30" }], ["invalid garage", { garagingAddress: undefined }],
    ["invalid operator", { operators: [{ name: "" }] }], ["invalid deductible", { comprehensiveDeductible: "Not money", vehicles: modelTerms().vehicles!.map(vehicle => ({ ...vehicle, comprehensiveDeductible: undefined })) }],
  ])("rejects %s before any transaction", async (_label, change) => {
    await expect(issueKlutchPolicy(issueInput({ ...modelTerms(), ...change } as KlutchPolicyTerms), actor)).rejects.toThrow();
    expect(h.connections).toBe(0); expect(h.writes).toEqual([]);
  });

  it.each(["renewal", "correction"] as const)("keeps secondary schedules and stable IDs for %s without rewriting history", async type => {
    const issued = await issueKlutchPolicy(issueInput(), actor), policyId = issued.policy.id;
    const before = JSON.stringify(h.store.terms);
    const terms = { ...currentTerms(), transactionType: type };
    delete terms.vehicles; delete terms.declarationModel;
    if (type === "renewal") { terms.effectiveOn = "2027-12-12"; terms.expiresOn = "2028-12-12"; }
    const result = type === "renewal" ? await renewKlutchPolicy(policyId, terms.effectiveOn, terms.expiresOn, terms, actor) : await correctKlutchPolicy(policyId, terms, actor);
    expect(result.id).toBe(policyId); expect(result.vin).toBe(primaryVin);
    expect(result.terms.vehicles!.map(vehicle => vehicle.id)).toEqual(["synthetic-turbo", "synthetic-gt3"]);
    expect(result.terms.totalPremium).toBe(19120.66);
    expect(JSON.stringify(h.store.terms.slice(0, 1))).toBe(before);
    expect(h.store.terms[1].revision_number).toBe(type === "renewal" ? 1 : 2);
    expect(h.store.register).toEqual({ [primaryVin]: policyId, [secondaryVin]: policyId });
  });

  it.each(["renewal", "correction"] as const)("locks additions and rejects another policy's secondary VIN on %s", async type => {
    const issued = await issueKlutchPolicy(issueInput(), actor), policyId = issued.policy.id;
    const extraVin = "5YJ3E1EA1RF000003";
    otherPolicy(extraVin, true);
    const terms = { ...currentTerms(), transactionType: type };
    terms.vehicles = [...terms.vehicles!, { ...terms.vehicles![1], id: "synthetic-third", vin: extraVin }];
    if (type === "renewal") { terms.effectiveOn = "2027-12-12"; terms.expiresOn = "2028-12-12"; }
    const before = JSON.stringify(h.store);
    const operation = type === "renewal" ? renewKlutchPolicy(policyId, terms.effectiveOn, terms.expiresOn, terms, actor) : correctKlutchPolicy(policyId, terms, actor);
    await expect(operation).rejects.toThrow(/cannot add a vehicle from another active policy/);
    expect(JSON.stringify(h.store)).toBe(before); expect(h.rollbacks).toBe(1);
    expect(h.reads.filter(read => read.sql.includes("FROM klutch_vin_register")).slice(-3).map(read => read.args[0])).toEqual([secondaryVin, primaryVin, extraVin]);
  });

  it("adds and registers a secondary VIN through correction while retaining the immutable prior term", async () => {
    const issued = await issueKlutchPolicy(issueInput(), actor), policyId = issued.policy.id;
    const before = JSON.stringify(h.store.terms);
    const terms = { ...currentTerms(), transactionType: "correction" as const };
    terms.vehicles!.push({ id: "synthetic-third", vehicle: "SYNTHETIC ACV", vin: "5YJ3E1EA1RF000003", valueBasis: "acv" });
    const result = await correctKlutchPolicy(policyId, terms, actor);
    expect(result.terms.totalPremium).toBe(20940.66);
    expect(h.store.register["5YJ3E1EA1RF000003"]).toBe(policyId);
    expect(JSON.stringify(h.store.terms.slice(0, 1))).toBe(before);
  });

  it("rejects changing a stable ID or the primary VIN during correction", async () => {
    const issued = await issueKlutchPolicy(issueInput(), actor), policyId = issued.policy.id;
    const terms = currentTerms(); terms.vehicles![1].id = "changed";
    await expect(correctKlutchPolicy(policyId, terms, actor)).rejects.toThrow(/retain their stable IDs/);
    const shifted = modelTerms(); shifted.vehicles!.reverse(); shifted.vin = secondaryVin; shifted.vehicle = shifted.vehicles![0].vehicle;
    await expect(correctKlutchPolicy(policyId, shifted, actor)).rejects.toThrow(/keep the same VIN/);
    expect(h.store.terms).toHaveLength(1);
  });

  it("requires a new stable ID when replacing a secondary VIN", async () => {
    const issued = await issueKlutchPolicy(issueInput(), actor), policyId = issued.policy.id;
    const terms = currentTerms(); terms.vehicles![1].vin = "5YJ3E1EA1RF000003";
    await expect(correctKlutchPolicy(policyId, terms, actor)).rejects.toThrow(/stable vehicle ID cannot be reused/);
    expect(h.store.terms).toHaveLength(1);
  });

  it("copies an immutable schedule without claim mapping, even in a foreign claim context", async () => {
    const issued = await issueKlutchPolicy(issueInput(), actor);
    const before = JSON.stringify({ policies: h.store.policies, terms: h.store.terms });
    const result = await recordKlutchDocument({ policyId: issued.policy.id, termId: issued.declarationTerms[0].termId, documentType: "declarations", claimNumber: "SYNTHETIC foreign claim", snapshot: { vehicles: currentTerms().vehicles } }, actor);
    expect(result.klutchClaimNumber).toBeNull(); expect(result.declaration?.terms.totalPremium).toBe(19120.66);
    expect(h.store.documents[0]).toMatchObject({ claimId: null, status: "CREATED_NOT_SENT", snapshot: { documentScope: "policy", issuedDeclaration: { terms: { totalPremium: 19120.66 } } } });
    expect(JSON.stringify({ policies: h.store.policies, terms: h.store.terms })).toBe(before);
    expect(h.reads.some(read => read.sql.includes("FROM klutch_claims"))).toBe(false);
  });

  it.each(["vin", "statedValue", "totalPremium", "bodyStyle", "extra", "reorder", "removed"])("rejects a foreign DEC schedule change (%s) with rollback", async change => {
    const issued = await issueKlutchPolicy(issueInput(), actor);
    const vehicles = currentTerms().vehicles!;
    if (change === "reorder") vehicles.reverse();
    else if (change === "removed") vehicles.pop();
    else (vehicles[1] as any)[change] = change === "statedValue" || change === "totalPremium" ? 1 : "FOREIGN";
    const before = JSON.stringify(h.store);
    await expect(recordKlutchDocument({ policyId: issued.policy.id, documentType: "declarations", snapshot: { vehicles } }, actor)).rejects.toThrow(/DEC vehicle schedule does not match/);
    expect(JSON.stringify(h.store)).toBe(before); expect(h.store.documents).toHaveLength(0);
  });

  it("rejects a foreign schedule for a historical legacy term, not merely the policy's current schedule", async () => {
    const issued = await issueKlutchPolicy(issueInput(), actor);
    const legacy = { ...currentTerms() }; delete legacy.vehicles; delete legacy.declarationModel;
    h.store.terms[0].terms = JSON.stringify(legacy);
    await expect(recordKlutchDocument({ policyId: issued.policy.id, termId: h.store.terms[0].id, documentType: "declarations", snapshot: { vehicles: currentTerms().vehicles } }, actor)).rejects.toThrow(/DEC vehicle schedule does not match/);
    expect(h.store.documents).toHaveLength(0);
  });

  it("finds the policy by a secondary VIN without writes", async () => {
    const issued = await issueKlutchPolicy(issueInput(), actor), writes = h.writes.length;
    const results = await findKlutchPoliciesByVin(secondaryVin);
    expect(results.map(policy => policy.id)).toEqual([issued.policy.id]);
    expect(h.writes).toHaveLength(writes);
  });
});
