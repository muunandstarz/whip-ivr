import { parseMarylandPipHistory, validateMarylandPipHistory, pipSelectionAt } from "@shared/klutchMarylandPip";
import type { MarylandPipHistory } from "@shared/klutchMarylandPip";
import crypto from "node:crypto";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { assertCanonicalKlutchSignoff, getKlutchSignoff, normalizeKlutchSignoffAliases } from "./klutchSignoff";
import {
  addKlutchTermMonths,
  calculateKlutchPremium,
  calculateKlutchModelPremium,
  KLUTCH_DECLARATION_MODEL,
  KLUTCH_CLAIM_ALPHABET,
  KLUTCH_COVERAGE_RULES,
  KLUTCH_CREATED_NOT_SENT,
  KLUTCH_DOCUMENT_TYPES,
  KLUTCH_FIRST_POLICY_SEQUENCE,
  KLUTCH_STATES,
  canonicalizeSnapSheetClaim,
  formatKlutchClaimNumber,
  formatKlutchPolicyNumber,
  normalizeKlutchVin,
  normalizeKlutchVehicleSchedule,
  planKlutchTermsThrough,
  type KlutchDocumentType,
  type KlutchPolicyTerms,
  type KlutchPolicyTransactionType,
  type KlutchState,
} from "@shared/klutchPolicy";

export type KlutchActor = {
  userId: number;
  name: string;
  handlerName?: string;
  handlerTitle?: string;
};

type DbPolicy = RowDataPacket & {
  id: number;
  policy_number: string;
  policy_sequence: number;
  issue_request_key: string;
  initial_issue_fingerprint: string;
  lease_id: string;
  member_name: string;
  member_number: string;
  vin_normalized: string;
  vehicle: string;
  previous_policy_id: number | null;
  new_lease_confirmed: number;
  state: KlutchState;
  effective_on: string | Date;
  expires_on: string | Date;
  initial_issue_reference_on: string | Date | null;
  initial_issue_term_count: number;
  status: "active" | "cancelled" | "expired";
  cancelled_on: string | Date | null;
  cancellation_reason: string | null;
  terms: string | KlutchPolicyTerms;
  created_by_name: string;
  created_at: string;
  updated_at: string;
};

type DbClaim = RowDataPacket & {
  id: number;
  policy_id: number;
  klutch_claim_number: string;
  claim_sequence: number | null;
  snapsheet_claim_number: string;
  created_at: string;
};

type DbTerm = RowDataPacket & {
  id: number;
  policy_id: number;
  term_number: number;
  revision_number: number;
  term_months: number;
  transaction_type: KlutchPolicyTransactionType;
  effective_on: string | Date;
  expires_on: string | Date;
  terms: string | KlutchPolicyTerms;
  created_at: string;
};

export type KlutchIssuedDeclarationTerm = {
  termId: number;
  termNumber: number;
  revisionNumber: number;
  policyNumber: string;
  transactionType: KlutchPolicyTransactionType;
  effectiveOn: string;
  expiresOn: string;
  terms: KlutchPolicyTerms;
};

const POLICY_DOCUMENT_VERSION = "KIC-2026.10";

function databaseUrl() {
  if (!process.env.DATABASE_URL) throw new Error("Database is not available");
  return process.env.DATABASE_URL;
}

export function toDateOnly(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const stringValue = String(value ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(stringValue) ? stringValue : "";
}

function parseTerms(value: DbPolicy["terms"] | DbTerm["terms"]): KlutchPolicyTerms {
  if (typeof value === "string") return JSON.parse(value) as KlutchPolicyTerms;
  return value as KlutchPolicyTerms;
}

function handlerFor(actor: KlutchActor) {
  return {
    name: actor.handlerName!,
    title: actor.handlerTitle!,
  };
}

async function canonicalPersistence(conn: mysql.Connection, payload: unknown, actor: KlutchActor) {
  const signoff = await getKlutchSignoff(conn, true);
  assertCanonicalKlutchSignoff(payload, signoff);
  assertCanonicalKlutchSignoff({ ...(actor.handlerName !== undefined ? { handlerName: actor.handlerName } : {}), ...(actor.handlerTitle !== undefined ? { handlerTitle: actor.handlerTitle } : {}) }, signoff);
  return { signoff, actor: { ...actor, handlerName: signoff.name, handlerTitle: signoff.title } };
}

function publicPolicy(row: DbPolicy) {
  return {
    id: Number(row.id),
    policyNumber: row.policy_number,
    policySequence: Number(row.policy_sequence),
    issueRequestKey: row.issue_request_key,
    leaseId: row.lease_id,
    memberName: row.member_name,
    memberNumber: row.member_number,
    vin: row.vin_normalized,
    vehicle: row.vehicle,
    previousPolicyId: row.previous_policy_id ? Number(row.previous_policy_id) : null,
    newLeaseConfirmed: Boolean(row.new_lease_confirmed),
    state: row.state,
    effectiveOn: toDateOnly(row.effective_on),
    expiresOn: toDateOnly(row.expires_on),
    status: row.status,
    cancelledOn: row.cancelled_on ? toDateOnly(row.cancelled_on) : null,
    cancellationReason: row.cancellation_reason,
    terms: parseTerms(row.terms),
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function declarationTerm(policyNumber: string, row: DbTerm): KlutchIssuedDeclarationTerm {
  return {
    termId: Number(row.id),
    termNumber: Number(row.term_number),
    revisionNumber: Number(row.revision_number),
    policyNumber,
    transactionType: row.transaction_type,
    effectiveOn: toDateOnly(row.effective_on),
    expiresOn: toDateOnly(row.expires_on),
    terms: parseTerms(row.terms),
  };
}

function issueFingerprint(input: { leaseId: string; state: string; effectiveOn: string; expiresOn: string; referenceOn: string; terms: KlutchPolicyTerms }) {
  const payload = JSON.stringify({
    leaseId: input.leaseId.trim(),
    state: input.state,
    effectiveOn: input.effectiveOn,
    expiresOn: input.expiresOn,
    referenceOn: input.referenceOn,
    terms: input.terms,
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function assertState(state: string): asserts state is KlutchState {
  if (!(KLUTCH_STATES as readonly string[]).includes(state)) {
    throw new Error("Klutch policies can only be issued for MD, VA, PA, FL, IL, GA, MA, or TX.");
  }
}

function assertTerm(effectiveOn: string, expiresOn: string) {
  if (!toDateOnly(effectiveOn) || !toDateOnly(expiresOn) || effectiveOn >= expiresOn) {
    throw new Error("A valid effective date and later expiration date are required.");
  }
}

function assertPolicyTerms(terms: KlutchPolicyTerms) {
  if (!terms.leaseId.trim() || !terms.memberName.trim() || !terms.memberNumber.trim() || !terms.vehicle.trim()) {
    throw new Error("Lease ID, member name, member number, and vehicle are required.");
  }
  if (!normalizeKlutchVin(terms.vin)) throw new Error("A vehicle VIN is required before a policy can be issued.");
  if (![6, 12].includes(Number(terms.termMonths))) throw new Error("Choose a 6- or 12-month policy term.");
  if (addKlutchTermMonths(terms.effectiveOn, terms.termMonths) !== terms.expiresOn) {
    throw new Error("The expiration date must match the selected 6- or 12-month term.");
  }
  if (terms.declarationModel !== undefined || terms.vehicles !== undefined) assertEnhancedTerms(terms);
}

function assertEnhancedTerms(terms: KlutchPolicyTerms) {
  if (terms.declarationModel !== KLUTCH_DECLARATION_MODEL) throw new Error("An explicit vehicle schedule requires declaration model model-2026-12.");
  const schedule = normalizeKlutchVehicleSchedule(terms.vehicles!);
  if (schedule[0].vin !== normalizeKlutchVin(terms.vin) || schedule[0].vehicle !== terms.vehicle.trim()) throw new Error("The primary vehicle and VIN must match the first scheduled vehicle.");
  // Validate fallback deductibles too; premiums and coverage allocations are never trusted.
  normalizeKlutchVehicleSchedule(schedule.map(vehicle => ({ ...vehicle,
    comprehensiveDeductible: vehicle.comprehensiveDeductible ?? terms.comprehensiveDeductible,
    collisionDeductible: vehicle.collisionDeductible ?? terms.collisionDeductible,
  })));
  if (terms.lessor !== undefined && terms.lessor !== "metrocars" && terms.lessor !== "sunbeam") throw new Error("Choose Metrocars or Sunbeam as the lessor.");
  if (terms.dateIssued !== undefined && !isCancellationCalendarDate(terms.dateIssued)) throw new Error("Date issued must be a valid calendar date.");
  if (terms.garagingSameAsMailing !== undefined && typeof terms.garagingSameAsMailing !== "boolean") throw new Error("Choose whether garaging matches the mailing address.");
  const text = (value: unknown) => typeof value === "string" && Boolean(value.trim()) && value.length <= 255 && !/[\u0000-\u001f\u007f]/.test(value);
  if (terms.garagingSameAsMailing === false && !terms.garagingAddress) throw new Error("A separate garaging address is required.");
  if (terms.garagingAddress !== undefined) {
    const address = terms.garagingAddress;
    if (!address || !text(address.street) || !text(address.city) || !text(address.zip) || !(KLUTCH_STATES as readonly string[]).includes(address.state)) throw new Error("A complete, valid garaging address is required.");
    if (address.state !== terms.state) throw new Error("Garaging address state must match the confirmed policy state.");
  }
  if (terms.operators !== undefined && (!Array.isArray(terms.operators) || terms.operators.length > 20 || terms.operators.some(operator => !operator || !text(operator.name)))) throw new Error("List at most 20 operators with valid names.");
}

async function allocatePolicySequence(conn: mysql.Connection) {
  await conn.execute(
    "INSERT INTO klutch_number_sequences (sequence_key, last_issued) VALUES ('policy', ?) ON DUPLICATE KEY UPDATE last_issued = GREATEST(last_issued, VALUES(last_issued))",
    [KLUTCH_FIRST_POLICY_SEQUENCE - 1],
  );
  const [sequenceRows] = await conn.execute<RowDataPacket[]>(
    "SELECT last_issued FROM klutch_number_sequences WHERE sequence_key = 'policy' FOR UPDATE",
  );
  const next = Math.max(Number(sequenceRows[0]?.last_issued ?? KLUTCH_FIRST_POLICY_SEQUENCE - 1) + 1, KLUTCH_FIRST_POLICY_SEQUENCE);
  if (!Number.isSafeInteger(next) || next > 999999) throw new Error("Klutch policy sequence has reached its safe limit.");
  await conn.execute("UPDATE klutch_number_sequences SET last_issued = ? WHERE sequence_key = 'policy'", [next]);
  return next;
}

async function lockVinRegister(conn: mysql.Connection, vin: string) {
  await conn.execute("INSERT IGNORE INTO klutch_vin_register (vin_normalized) VALUES (?)", [vin]);
  await conn.execute<RowDataPacket[]>("SELECT vin_normalized FROM klutch_vin_register WHERE vin_normalized = ? FOR UPDATE", [vin]);
  const [policies] = await conn.execute<DbPolicy[]>(
    "SELECT * FROM klutch_policies WHERE (vin_normalized = ? OR JSON_CONTAINS(JSON_EXTRACT(terms, '$.vehicles[*].vin'), JSON_QUOTE(?))) AND status = 'active' ORDER BY updated_at DESC FOR UPDATE",
    [vin, vin],
  );
  return policies;
}

/** Existing register rows serialize every VIN; JSON is the schedule source of truth. */
async function lockVehicleSchedule(conn: mysql.Connection, terms: KlutchPolicyTerms) {
  const conflicts = new Map<string, DbPolicy[]>();
  for (const vin of terms.vehicles!.map(vehicle => vehicle.vin).sort()) {
    conflicts.set(vin, await lockVinRegister(conn, vin));
  }
  return conflicts;
}

function retainEnhancedTerms(terms: KlutchPolicyTerms, policy: DbPolicy): KlutchPolicyTerms {
  const previous = parseTerms(policy.terms);
  if (!previous.vehicles?.length) return terms;
  const retained = { ...previous, ...terms,
    declarationModel: terms.declarationModel ?? previous.declarationModel,
    vehicles: terms.vehicles ?? previous.vehicles,
  };
  const oldIds = new Map(previous.vehicles.map(vehicle => [vehicle.vin, vehicle.id]));
  const oldVins = new Map(previous.vehicles.map(vehicle => [vehicle.id, vehicle.vin]));
  for (const vehicle of retained.vehicles!) {
    const oldId = oldIds.get(normalizeKlutchVin(vehicle.vin));
    if (oldId !== undefined && oldId !== vehicle.id) throw new Error("Existing scheduled vehicles must retain their stable IDs.");
    const oldVin = oldVins.get(vehicle.id);
    if (oldVin !== undefined && oldVin !== normalizeKlutchVin(vehicle.vin)) throw new Error("A stable vehicle ID cannot be reused for a different VIN.");
  }
  return retained;
}

async function checkUpdatedSchedule(conn: mysql.Connection, policyId: number, terms: KlutchPolicyTerms) {
  if (!terms.vehicles) return;
  const conflicts = await lockVehicleSchedule(conn, terms);
  for (const [vin, policies] of Array.from(conflicts.entries())) {
    // A confirmed new primary lease may intentionally retain its predecessor.
    // Keep that legacy rule; secondary vehicles may never duplicate a policy.
    if (vin === normalizeKlutchVin(terms.vin)) continue;
    const other = policies.find(policy => Number(policy.id) !== policyId);
    if (other) throw new Error(`VIN ${vin} already has active policy ${other.policy_number}. A renewal or correction cannot add a vehicle from another active policy.`);
  }
}

async function registerSchedule(conn: mysql.Connection, policyId: number, terms: KlutchPolicyTerms) {
  for (const vehicle of terms.vehicles ?? []) await conn.execute("UPDATE klutch_vin_register SET latest_policy_id = ? WHERE vin_normalized = ?", [policyId, vehicle.vin]);
}

function randomKlutchClaimSuffix() {
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, byte => KLUTCH_CLAIM_ALPHABET[byte % KLUTCH_CLAIM_ALPHABET.length]).join("");
}

async function getClaimForPolicy(conn: mysql.Connection, policyId: number, snapsheetClaimNumber: string, actor: KlutchActor) {
  const canonical = canonicalizeSnapSheetClaim(snapsheetClaimNumber);
  if (!canonical) throw new Error("A Whip / SnapSheet claim number is required to save this claim document.");
  const [existingRows] = await conn.execute<DbClaim[]>(
    "SELECT * FROM klutch_claims WHERE snapsheet_claim_number = ? FOR UPDATE",
    [canonical],
  );
  if (existingRows[0]) {
    if (Number(existingRows[0].policy_id) !== policyId) throw new Error("This SnapSheet claim is already mapped to another Klutch policy. Claim-specific documents must use that claim's correct policy. Check the member, rental, VIN and loss date with your team before correcting a record. For a DEC copy only, open the matching issued policy and term; do not create a new policy or move the claim.");
    return existingRows[0];
  }
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const klutchClaimNumber = formatKlutchClaimNumber(randomKlutchClaimSuffix());
    const [taken] = await conn.execute<RowDataPacket[]>(
      "SELECT id FROM klutch_claims WHERE klutch_claim_number = ? FOR UPDATE",
      [klutchClaimNumber],
    );
    if (taken[0]) continue;
    const [result] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO klutch_claims
        (policy_id, klutch_claim_number, claim_sequence, snapsheet_claim_number, created_by_user_id, created_by_name)
       VALUES (?, ?, NULL, ?, ?, ?)`,
      [policyId, klutchClaimNumber, canonical, actor.userId, actor.name],
    );
    await conn.execute(
      `INSERT INTO klutch_policy_events (policy_id, event_type, actor_user_id, actor_name, metadata)
       VALUES (?, 'claim_mapped', ?, ?, ?)`,
      [policyId, actor.userId, actor.name, JSON.stringify({ klutchClaimNumber, snapsheetClaimNumber: canonical })],
    );
    const [created] = await conn.execute<DbClaim[]>("SELECT * FROM klutch_claims WHERE id = ?", [Number(result.insertId)]);
    return created[0];
  }
  throw new Error("Unable to allocate a unique Klutch claim number. Please try again.");
}

async function latestTerm(conn: mysql.Connection, policyId: number) {
  const [terms] = await conn.execute<DbTerm[]>(
    "SELECT * FROM klutch_policy_terms WHERE policy_id = ? ORDER BY term_number DESC, revision_number DESC LIMIT 1 FOR UPDATE",
    [policyId],
  );
  if (!terms[0]) throw new Error("Klutch policy term history is unavailable.");
  return terms[0];
}

async function latestTermsForPolicy(conn: mysql.Connection, policyId: number) {
  const [terms] = await conn.execute<DbTerm[]>(
    "SELECT * FROM klutch_policy_terms WHERE policy_id = ? ORDER BY term_number DESC, revision_number DESC",
    [policyId],
  );
  return terms;
}

function claimsCalendarToday() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (key: string) => parts.find(p => p.type === key)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function assertMarylandHistory(state: KlutchState, terms: KlutchPolicyTerms, expiresOn = terms.expiresOn, referenceOn = claimsCalendarToday()) {
  if (terms.pipSelection === "limited" && (state !== "MD" || !terms.pipSelectionDetails?.trim())) throw new Error("A limited PIP election requires a Maryland policy and confirmed signed scope.");
  if (terms.marylandPipHistory === undefined) return;
  const history = parseMarylandPipHistory(terms.marylandPipHistory);
  const errors = validateMarylandPipHistory(state, history, { effectiveOn: terms.effectiveOn, expiresOn, referenceOn, cancelledOn: terms.leaseStatus === "terminated" ? terms.cancellationDate : undefined });
  if (errors.length) throw new Error(errors.join("; "));
  if (!history?.changes.length) throw new Error("At least one documented PIP change is required.");
}
function selectionDetails(history: MarylandPipHistory, on: string) {
  let details = history.initialElectionDetails || "";
  for (const change of history.changes) if (change.effectiveOn <= on) details = change.electionDetails || "";
  return details;
}

function normalizedTerms(input: { terms: KlutchPolicyTerms; state: KlutchState; effectiveOn: string; expiresOn: string; leaseId: string; type: KlutchPolicyTransactionType }) {
  const history = input.terms.marylandPipHistory === undefined ? undefined : parseMarylandPipHistory(input.terms.marylandPipHistory);
  if (history?.initialSelection === "unconfirmed" && input.effectiveOn < history.changes[0].effectiveOn) throw new Error("The earlier PIP status is unconfirmed. Retain existing issued declarations; do not create a new original declaration until its PIP status is verified.");
  const selection = history ? pipSelectionAt(history, input.effectiveOn, input.terms.pipWaived ? "waived" : "elected") : input.terms.pipSelection || (input.terms.pipWaived ? "waived" : "elected");
  const details = history ? selectionDetails(history, input.effectiveOn) : input.terms.pipSelectionDetails;
  let premium = calculateKlutchPremium({
    state: input.state,
    effectiveOn: input.effectiveOn,
    expiresOn: input.expiresOn,
    pipWaived: selection === "waived",
    umRejected: input.terms.umRejected,
    comprehensiveDeductible: input.terms.comprehensiveDeductible,
    collisionDeductible: input.terms.collisionDeductible,
  });
  let enhanced: Partial<KlutchPolicyTerms> = {};
  if (input.terms.declarationModel === "model-2026-12") {
    assertEnhancedTerms(input.terms);
    const model = calculateKlutchModelPremium({
      state: input.state, effectiveOn: input.effectiveOn, expiresOn: input.expiresOn,
      pipWaived: selection === "waived", umRejected: input.terms.umRejected,
      comprehensiveDeductible: input.terms.comprehensiveDeductible,
      collisionDeductible: input.terms.collisionDeductible, vehicles: input.terms.vehicles!,
    });
    premium = model;
    enhanced = {
      vehicles: model.vehicles.map(vehicle => ({ ...vehicle, coverages: vehicle.coverages.map(c => c.label === "Personal Injury Protection" && input.state === "MD" && selection === "limited" ? { ...c, limit: `Limited election — ${details || "see signed source form"}` } : c) })),
      vehicle: model.vehicles[0].vehicle, vin: model.vehicles[0].vin,
      ...(input.terms.operators ? { operators: input.terms.operators.map(operator => ({ name: operator.name.trim() })) } : {}),
      ...(input.terms.garagingAddress ? { garagingAddress: { ...input.terms.garagingAddress, street: input.terms.garagingAddress.street.trim(), city: input.terms.garagingAddress.city.trim(), zip: input.terms.garagingAddress.zip.trim() } } : {}),
    };
  }
  return {
    ...input.terms,
    ...enhanced,
    leaseId: input.leaseId.trim(),
    state: input.state,
    effectiveOn: input.effectiveOn,
    expiresOn: input.expiresOn,
    transactionType: input.type,
    pipSelection: input.state === "MD" ? selection : undefined,
    ...(history ? { marylandPipHistory: history } : {}),
    coverages: premium.coverages.map(c => c.label === "Personal Injury Protection" && input.state === "MD" && selection === "limited" ? { ...c, limit: `Limited election — ${details || "see signed source form"}` } : c),
    totalPremium: premium.totalPremium,
    weeklyMembershipFee: premium.weeklyMembershipFee,
    coverageWeeks: premium.coverageWeeks,
    pipWaived: Boolean(KLUTCH_COVERAGE_RULES[input.state].pip?.waivable && selection === "waived"),
    ...(KLUTCH_COVERAGE_RULES[input.state].umIncluded === false ? { umRejected: false } : {}),
  } satisfies KlutchPolicyTerms;
}

export async function issueKlutchPolicy(input: {
  issueRequestKey: string;
  leaseId: string;
  state: string;
  effectiveOn: string;
  expiresOn: string;
  referenceOn?: string;
  terms: KlutchPolicyTerms;
  newLeaseConfirmed?: boolean;
}, actor: KlutchActor) {
  assertState(input.state);
  const state = input.state as KlutchState;
  assertTerm(input.effectiveOn, input.expiresOn);
  assertPolicyTerms(input.terms);
  if (!input.issueRequestKey.trim()) throw new Error("An idempotency key is required to issue a policy.");
  const referenceOn = toDateOnly(input.referenceOn || input.effectiveOn);
  if (!referenceOn || referenceOn < input.effectiveOn) throw new Error("The issuance reference date must be on or after the policy effective date.");
  const annualPlan = planKlutchTermsThrough(input.effectiveOn, referenceOn, input.terms.termMonths);
  if (!annualPlan.length || annualPlan[0].expiresOn !== input.expiresOn) throw new Error("The original declaration must use its selected calendar term before automatic renewals can be planned.");
  assertMarylandHistory(state, input.terms, annualPlan[annualPlan.length - 1].expiresOn, referenceOn < claimsCalendarToday() ? referenceOn : claimsCalendarToday());
  const fingerprintTerms = input.terms.vehicles ? normalizedTerms({ terms: input.terms, state, effectiveOn: input.effectiveOn, expiresOn: input.expiresOn, leaseId: input.leaseId, type: "new" }) : input.terms;
  const fingerprint = issueFingerprint({ ...input, terms: fingerprintTerms, referenceOn, state });
  const conn = await mysql.createConnection(databaseUrl());
  try {
    await conn.beginTransaction();
    const canonical = await canonicalPersistence(conn, input, actor);
    actor = canonical.actor;
    const [replayed] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE issue_request_key = ? FOR UPDATE", [input.issueRequestKey]);
    if (replayed[0]) {
      if (replayed[0].initial_issue_fingerprint && replayed[0].initial_issue_fingerprint !== fingerprint) throw new Error("This issuance request was already used with different policy inputs.");
      const replayTerms = await latestTermsForPolicy(conn, Number(replayed[0].id));
      await conn.commit();
      return { policy: publicPolicy(replayed[0]), declarationTerms: replayTerms.map(term => declarationTerm(replayed[0].policy_number, term)), replayed: true, signoff: canonical.signoff };
    }
    const vin = normalizeKlutchVin(input.terms.vin);
    const scheduleConflicts = fingerprintTerms.vehicles ? await lockVehicleSchedule(conn, fingerprintTerms) : undefined;
    const activeForVin = scheduleConflicts?.get(vin) ?? await lockVinRegister(conn, vin);
    if (activeForVin[0] && !input.newLeaseConfirmed) {
      throw new Error(`VIN ${vin} already has active policy ${activeForVin[0].policy_number}. Use Renewal or Correction, or confirm a new lease.`);
    }
    for (const [scheduledVin, active] of scheduleConflicts ? Array.from(scheduleConflicts.entries()) : []) {
      if (scheduledVin !== vin && active[0]) throw new Error(`VIN ${scheduledVin} already has active policy ${active[0].policy_number}. A secondary vehicle cannot duplicate another active policy.`);
    }
    const sequence = await allocatePolicySequence(conn);
    const policyNumber = formatKlutchPolicyNumber(state, sequence);
    const approvedTerms = normalizeKlutchSignoffAliases(input.terms as unknown as Record<string, unknown>, canonical.signoff, false) as unknown as KlutchPolicyTerms;
    const plannedTerms = annualPlan.map(plan => normalizedTerms({ terms: approvedTerms, state, effectiveOn: plan.effectiveOn, expiresOn: plan.expiresOn, leaseId: input.leaseId, type: plan.transactionType }));
    const currentTerms = plannedTerms[plannedTerms.length - 1];
    const [result] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO klutch_policies
        (policy_number, policy_sequence, issue_request_key, initial_issue_fingerprint, lease_id, member_name, member_number, vin_normalized, vehicle, previous_policy_id, new_lease_confirmed,
         state, effective_on, expires_on, initial_issue_reference_on, initial_issue_term_count, terms, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [policyNumber, sequence, input.issueRequestKey.trim(), fingerprint, input.leaseId.trim(), currentTerms.memberName.trim(), currentTerms.memberNumber.trim(), vin, currentTerms.vehicle.trim(),
       activeForVin[0]?.id ?? null, input.newLeaseConfirmed ? 1 : 0, state, currentTerms.effectiveOn, currentTerms.expiresOn, referenceOn, plannedTerms.length, JSON.stringify(currentTerms),
       actor.userId, actor.name, actor.userId, actor.name],
    );
    const policyId = Number(result.insertId);
    const termIds: number[] = [];
    for (let index = 0; index < plannedTerms.length; index += 1) {
      const term = plannedTerms[index];
      const plan = annualPlan[index];
      const [termResult] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO klutch_policy_terms (policy_id, term_number, revision_number, term_months, transaction_type, effective_on, expires_on, terms, created_by_user_id, created_by_name)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
        [policyId, plan.termNumber, term.termMonths, plan.transactionType, term.effectiveOn, term.expiresOn, JSON.stringify(term), actor.userId, actor.name],
      );
      termIds.push(Number(termResult.insertId));
      await conn.execute(
        `INSERT INTO klutch_policy_events (policy_id, event_type, actor_user_id, actor_name, metadata)
         VALUES (?, ?, ?, ?, ?)`,
        [policyId, plan.transactionType === "new" ? "issued" : "renewed", actor.userId, actor.name, JSON.stringify({ policyNumber, policySequence: sequence, termId: Number(termResult.insertId), termNumber: plan.termNumber, transactionType: plan.transactionType, automaticAtInitialIssuance: plan.termNumber > 1, handler: handlerFor(actor) })],
      );
    }
    await conn.execute("UPDATE klutch_vin_register SET latest_policy_id = ? WHERE vin_normalized = ?", [policyId, vin]);
    await registerSchedule(conn, policyId, { ...currentTerms, vehicles: currentTerms.vehicles?.filter(vehicle => vehicle.vin !== vin) });
    const [created] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE id = ?", [policyId]);
    const createdTerms = await latestTermsForPolicy(conn, policyId);
    await conn.commit();
    return { policy: publicPolicy(created[0]), declarationTerms: createdTerms.map(term => declarationTerm(policyNumber, term)), replayed: false, signoff: canonical.signoff };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    await conn.end();
  }
}

export async function renewKlutchPolicy(policyId: number, effectiveOn: string, expiresOn: string, termsInput: KlutchPolicyTerms, actor: KlutchActor) {
  assertTerm(effectiveOn, expiresOn);
  assertPolicyTerms(termsInput);
  const conn = await mysql.createConnection(databaseUrl());
  try {
    await conn.beginTransaction();
    const canonical = await canonicalPersistence(conn, termsInput, actor);
    actor = canonical.actor;
    termsInput = normalizeKlutchSignoffAliases(termsInput as unknown as Record<string, unknown>, canonical.signoff, false) as unknown as KlutchPolicyTerms;
    const [policies] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE id = ? FOR UPDATE", [policyId]);
    const policy = policies[0];
    if (!policy || policy.status !== "active") throw new Error("Only an active Klutch policy can be renewed.");
    if (normalizeKlutchVin(termsInput.vin) !== policy.vin_normalized) throw new Error("A renewal must keep the same VIN. Use New for a new lease.");
    const prior = await latestTerm(conn, policyId);
    if (effectiveOn !== toDateOnly(prior.expires_on)) throw new Error("A renewal must begin on the immediately prior term's expiration date.");
    termsInput = retainEnhancedTerms(termsInput, policy);
    assertPolicyTerms(termsInput);
    assertMarylandHistory(policy.state, termsInput);
    const terms = normalizedTerms({ terms: termsInput, state: policy.state, effectiveOn, expiresOn, leaseId: policy.lease_id, type: "renewal" });
    await checkUpdatedSchedule(conn, policyId, terms);
    const [term] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO klutch_policy_terms (policy_id, term_number, revision_number, term_months, transaction_type, effective_on, expires_on, terms, created_by_user_id, created_by_name)
       VALUES (?, ?, 1, ?, 'renewal', ?, ?, ?, ?, ?)`,
      [policyId, Number(prior.term_number) + 1, terms.termMonths, effectiveOn, expiresOn, JSON.stringify(terms), actor.userId, actor.name],
    );
    await conn.execute(
      `UPDATE klutch_policies SET effective_on = ?, expires_on = ?, terms = ?, member_name = ?, member_number = ?, vehicle = ?, updated_by_user_id = ?, updated_by_name = ? WHERE id = ?`,
      [effectiveOn, expiresOn, JSON.stringify(terms), terms.memberName, terms.memberNumber, terms.vehicle, actor.userId, actor.name, policyId],
    );
    await conn.execute(
      `INSERT INTO klutch_policy_events (policy_id, event_type, actor_user_id, actor_name, metadata)
       VALUES (?, 'renewed', ?, ?, ?)`,
      [policyId, actor.userId, actor.name, JSON.stringify({ termId: Number(term.insertId), effectiveOn, expiresOn, handler: handlerFor(actor) })],
    );
    await registerSchedule(conn, policyId, terms);
    const [updated] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE id = ?", [policyId]);
    await conn.commit();
    return publicPolicy(updated[0]);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    await conn.end();
  }
}

export async function correctKlutchPolicy(policyId: number, termsInput: KlutchPolicyTerms, actor: KlutchActor) {
  assertTerm(termsInput.effectiveOn, termsInput.expiresOn);
  assertPolicyTerms(termsInput);
  const conn = await mysql.createConnection(databaseUrl());
  try {
    await conn.beginTransaction();
    const canonical = await canonicalPersistence(conn, termsInput, actor);
    actor = canonical.actor;
    termsInput = normalizeKlutchSignoffAliases(termsInput as unknown as Record<string, unknown>, canonical.signoff, false) as unknown as KlutchPolicyTerms;
    const [policies] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE id = ? FOR UPDATE", [policyId]);
    const policy = policies[0];
    if (!policy || policy.status !== "active") throw new Error("Only an active Klutch policy can be corrected.");
    if (normalizeKlutchVin(termsInput.vin) !== policy.vin_normalized) throw new Error("A correction must keep the same VIN. Use New for a new lease.");
    const prior = await latestTerm(conn, policyId);
    termsInput = retainEnhancedTerms(termsInput, policy);
    assertPolicyTerms(termsInput);
    assertMarylandHistory(policy.state, termsInput);
    const terms = normalizedTerms({ terms: termsInput, state: policy.state, effectiveOn: termsInput.effectiveOn, expiresOn: termsInput.expiresOn, leaseId: policy.lease_id, type: "correction" });
    await checkUpdatedSchedule(conn, policyId, terms);
    const [term] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO klutch_policy_terms (policy_id, term_number, revision_number, term_months, transaction_type, effective_on, expires_on, terms, created_by_user_id, created_by_name)
       VALUES (?, ?, ?, ?, 'correction', ?, ?, ?, ?, ?)`,
      [policyId, prior.term_number, Number(prior.revision_number) + 1, terms.termMonths, terms.effectiveOn, terms.expiresOn, JSON.stringify(terms), actor.userId, actor.name],
    );
    await conn.execute(
      `UPDATE klutch_policies SET effective_on = ?, expires_on = ?, terms = ?, member_name = ?, member_number = ?, vehicle = ?, updated_by_user_id = ?, updated_by_name = ? WHERE id = ?`,
      [terms.effectiveOn, terms.expiresOn, JSON.stringify(terms), terms.memberName, terms.memberNumber, terms.vehicle, actor.userId, actor.name, policyId],
    );
    await conn.execute(
      `INSERT INTO klutch_policy_events (policy_id, event_type, actor_user_id, actor_name, metadata)
       VALUES (?, 'corrected', ?, ?, ?)`,
      [policyId, actor.userId, actor.name, JSON.stringify({ termId: Number(term.insertId), handler: handlerFor(actor) })],
    );
    await registerSchedule(conn, policyId, terms);
    const [updated] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE id = ?", [policyId]);
    await conn.commit();
    return publicPolicy(updated[0]);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    await conn.end();
  }
}

export async function documentMarylandPipHistory(policyId: number, rawHistory: unknown, actor: KlutchActor) {
  const history = parseMarylandPipHistory(rawHistory);
  if (!history || !history.changes.length) throw new Error("At least one confirmed Maryland PIP change is required.");
  const conn = await mysql.createConnection(databaseUrl());
  try {
    await conn.beginTransaction();
    actor = (await canonicalPersistence(conn, rawHistory, actor)).actor;
    const [rows] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE id = ? FOR UPDATE", [policyId]);
    const policy = rows[0];
    if (!policy || policy.state !== "MD") throw new Error("PIP change history is available only for an existing Maryland policy.");
    const [terms] = await conn.execute<DbTerm[]>("SELECT * FROM klutch_policy_terms WHERE policy_id = ? ORDER BY term_number, revision_number DESC", [policyId]);
    if (!terms.length) throw new Error("The issued rental / policy term history is required.");
    const first = terms[0], last = terms.reduce((a, b) => toDateOnly(a.expires_on) >= toDateOnly(b.expires_on) ? a : b);
    const errors = validateMarylandPipHistory(policy.state, history, { effectiveOn: toDateOnly(first.effective_on), expiresOn: toDateOnly(last.expires_on), referenceOn: claimsCalendarToday(), cancelledOn: policy.cancelled_on ? toDateOnly(policy.cancelled_on) : undefined });
    if (errors.length) throw new Error(errors.join("; "));
    if (history.rentalEffectiveOn !== toDateOnly(first.effective_on)) throw new Error("The PIP history must use this policy's original issued rental / policy start date.");
    const current = parseTerms(policy.terms), prior = current.marylandPipHistory;
    if (prior) {
      const canonical = parseMarylandPipHistory(prior)!;
      if (JSON.stringify(canonical) === JSON.stringify(history)) { await conn.commit(); return publicPolicy(policy); }
      if (canonical.initialSelection !== history.initialSelection || (canonical.initialElectionDetails || "") !== (history.initialElectionDetails || "") || canonical.changes.some((c, i) => JSON.stringify(c) !== JSON.stringify(history.changes[i]))) throw new Error("Previously documented PIP changes cannot be replaced or removed. Use a policy correction for a verified record error.");
    }
    const updatedTerms = { ...current, marylandPipHistory: history };
    await conn.execute("UPDATE klutch_policies SET terms = ?, updated_by_user_id = ?, updated_by_name = ? WHERE id = ?", [JSON.stringify(updatedTerms), actor.userId, actor.name, policyId]);
    await conn.execute("INSERT INTO klutch_policy_events (policy_id, event_type, actor_user_id, actor_name, metadata) VALUES (?, 'terms_amended', ?, ?, ?)", [policyId, actor.userId, actor.name, JSON.stringify({ formId: "MD-PIP-HISTORY", purpose: "documented_signed_election_or_waiver", history, previousHistory: prior || null, issuedDeclarationsUnchanged: true })]);
    await conn.commit();
    return publicPolicy({ ...policy, terms: updatedTerms });
  } catch (error) { await conn.rollback(); throw error; } finally { await conn.end(); }
}

export async function cancelKlutchPolicy(input: { policyId: number; cancelledOn: string; claimNumber?: string; documentSnapshot: Record<string, unknown> }, actor: KlutchActor) {
  if (!isCancellationCalendarDate(input.cancelledOn)) throw new Error("A valid lease-termination effective date is required.");
  const conn = await mysql.createConnection(databaseUrl());
  try {
    await conn.beginTransaction();
    const canonical = await canonicalPersistence(conn, input, actor);
    actor = canonical.actor;
    const approvedSnapshot = normalizeKlutchSignoffAliases(input.documentSnapshot, canonical.signoff);
    const [policies] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE id = ? FOR UPDATE", [input.policyId]);
    const policy = policies[0];
    if (!policy) throw new Error("Klutch policy not found.");
    const replayed = policy.status === "cancelled";
    if (!replayed && policy.status !== "active") throw new Error("Only an active Klutch policy can be cancelled.");
    if (replayed && (!isCancellationCalendarDate(toDateOnly(policy.cancelled_on)) || input.cancelledOn !== toDateOnly(policy.cancelled_on))) {
      throw new Error("The cancellation date must match the policy's recorded cancellation date.");
    }
    assertCancellationSnapshot(input.documentSnapshot, input.cancelledOn);
    const term = await cancellationTerm(conn, input.policyId, input.cancelledOn);
    const claim = input.claimNumber?.trim() ? await getClaimForPolicy(conn, input.policyId, input.claimNumber, actor) : null;
    // The locked policy row serializes stale-tab retries. A replay records only
    // a fresh notice, never changes the original cancellation or issued terms.
    if (!replayed) {
      await conn.execute(
        `UPDATE klutch_policies SET status = 'cancelled', cancelled_on = ?, cancellation_reason = 'Lease terminated', updated_by_user_id = ?, updated_by_name = ? WHERE id = ?`,
        [input.cancelledOn, actor.userId, actor.name, input.policyId],
      );
      await conn.execute(
        `INSERT INTO klutch_policy_events (policy_id, event_type, actor_user_id, actor_name, metadata)
         VALUES (?, 'cancelled', ?, ?, ?)`,
        [input.policyId, actor.userId, actor.name, JSON.stringify({ cancelledOn: input.cancelledOn, reason: "Lease terminated", handler: handlerFor(actor) })],
      );
    }
    const handler = handlerFor(actor);
    const [doc] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO klutch_policy_documents
       (policy_id, claim_id, term_id, document_type, document_version, delivery_status, policy_transaction_type, policy_number, klutch_claim_number, member_name, handler_title, input_snapshot, created_by_user_id, created_by_name)
       VALUES (?, ?, ?, 'cancellation_notice', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.policyId, claim?.id ?? null, term.id, POLICY_DOCUMENT_VERSION, KLUTCH_CREATED_NOT_SENT, "correction", policy.policy_number, claim?.klutch_claim_number ?? null,
       policy.member_name, handler.title, JSON.stringify(approvedSnapshot), actor.userId, actor.name],
    );
    await conn.execute(
      `INSERT INTO klutch_policy_events (policy_id, event_type, actor_user_id, actor_name, metadata)
       VALUES (?, 'document_created', ?, ?, ?)`,
      [input.policyId, actor.userId, actor.name, JSON.stringify({ documentType: "cancellation_notice", documentId: Number(doc.insertId), deliveryStatus: KLUTCH_CREATED_NOT_SENT })],
    );
    await conn.commit();
    return { documentId: Number(doc.insertId), klutchClaimNumber: claim?.klutch_claim_number ?? null, deliveryStatus: KLUTCH_CREATED_NOT_SENT, replayed };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    await conn.end();
  }
}

// Cancellation inputs must be exact calendar dates, unlike DATE/timestamp
// display normalization in toDateOnly. Keep unrelated term workflows unchanged.
function isCancellationCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function assertCancellationSnapshot(snapshot: Record<string, unknown>, cancelledOn: string) {
  if (!isCancellationCalendarDate(snapshot.cdate) || snapshot.cdate !== cancelledOn) {
    throw new Error("The cancellation notice date must match the policy's recorded cancellation date.");
  }
}

function assertCancellationTerm(term: DbTerm | undefined, cancelledOn: string): asserts term is DbTerm {
  if (!term || !isCancellationCalendarDate(toDateOnly(term.effective_on)) || !isCancellationCalendarDate(toDateOnly(term.expires_on))
    || cancelledOn < toDateOnly(term.effective_on) || cancelledOn >= toDateOnly(term.expires_on)) {
    throw new Error("An issued Klutch policy term containing the cancellation date is required.");
  }
}

async function cancellationTerm(conn: mysql.Connection, policyId: number, cancelledOn: string) {
  const [terms] = await conn.execute<DbTerm[]>(
    "SELECT * FROM klutch_policy_terms WHERE policy_id = ? AND effective_on <= ? AND expires_on > ? ORDER BY term_number DESC, revision_number DESC LIMIT 1 FOR UPDATE",
    [policyId, cancelledOn, cancelledOn],
  );
  assertCancellationTerm(terms[0], cancelledOn);
  return terms[0];
}

// A DEC is a copy of an issued policy term, not a claim determination. Source
// claim numbers are context only; never allocate, move, or borrow their mapping.
// Both UIs may supply policy facts. Reject a conflicting fact rather than record
// an unrelated member/rental or silently replace a requested historical term.
function assertDeclarationSnapshot(snapshot: Record<string, unknown>, policy: DbPolicy, term: DbTerm, explicitTerm: boolean) {
  const terms = parseTerms(term.terms);
  const normalize = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  const facts: Array<[string[], unknown, string]> = [
    [["policyNumber", "pn"], policy.policy_number, "policy number"],
    [["leaseId"], terms.leaseId, "rental / lease"],
    [["memberName", "member"], terms.memberName, "member name"],
    [["memberNumber", "mno"], terms.memberNumber, "member number"],
    [["vin"], terms.vin, "VIN"],
    [["state", "st"], terms.state, "garaging state"],
    // The printable app's automatic multi-term packet retains the original
    // form eff/exp for every item; its explicit termId chooses each issued term.
    // Canonical dates, when supplied, must always match the selected term.
    [["effectiveOn", ...(!explicitTerm ? ["eff"] : [])], toDateOnly(term.effective_on), "effective date"],
    [["expiresOn", ...(!explicitTerm ? ["exp"] : [])], toDateOnly(term.expires_on), "expiration date"],
  ];
  for (const [aliases, expected, label] of facts) {
    for (const alias of aliases) {
      if (snapshot[alias] !== undefined && normalize(snapshot[alias]) !== normalize(expected)) {
        throw new Error(`The DEC ${label} does not match the selected issued policy term. Open the correct policy and term for this member, rental and VIN, then try again. If the issued record is incorrect, ask your team to review it; do not create a duplicate policy or move a claim to get a copy.`);
      }
    }
  }
  if (snapshot.vehicles !== undefined) {
    const supplied = snapshot.vehicles;
    const expected = terms.vehicles;
    const stable = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(stable);
      if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stable(item)]));
      return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : value;
    };
    if (!Array.isArray(supplied) || !expected || supplied.length !== expected.length || supplied.some((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return true;
      const vehicle = item as Record<string, unknown>;
      if (typeof vehicle.vin !== "string" || normalizeKlutchVin(vehicle.vin) !== expected[index].vin) return true;
      return Object.entries(vehicle).some(([key, value]) => value !== undefined && key !== "vin" && JSON.stringify(stable(value)) !== JSON.stringify(stable((expected[index] as unknown as Record<string, unknown>)[key])));
    })) throw new Error("The DEC vehicle schedule does not match the selected issued policy term. Open the correct policy and term; do not copy a foreign vehicle schedule.");
  }
}

export async function recordKlutchDocument(input: {
  policyId: number;
  documentType: KlutchDocumentType;
  termId?: number;
  claimNumber?: string;
  snapshot: Record<string, unknown>;
}, actor: KlutchActor) {
  if (!(KLUTCH_DOCUMENT_TYPES as readonly string[]).includes(input.documentType)) throw new Error("Unsupported Klutch document type.");
  const conn = await mysql.createConnection(databaseUrl());
  try {
    await conn.beginTransaction();
    const canonical = await canonicalPersistence(conn, input, actor);
    actor = canonical.actor;
    const approvedSnapshot = normalizeKlutchSignoffAliases(input.snapshot, canonical.signoff);
    const [policies] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE id = ? FOR UPDATE", [input.policyId]);
    const policy = policies[0];
    if (!policy) throw new Error("Klutch policy not found.");
    const cancellationDate = input.documentType === "cancellation_notice" ? toDateOnly(policy.cancelled_on) : undefined;
    if (cancellationDate !== undefined) {
      if (policy.status !== "cancelled" || !isCancellationCalendarDate(cancellationDate)) {
        throw new Error("A cancellation notice requires an already cancelled Klutch policy with a recorded cancellation date.");
      }
      assertCancellationSnapshot(input.snapshot, cancellationDate);
    }
    if (input.snapshot.formId === "MD-PIP-HISTORY") {
      if (input.documentType !== "endorsement" || policy.state !== "MD") throw new Error("Maryland PIP history must be recorded as a Maryland endorsement.");
      const recorded = parseTerms(policy.terms).marylandPipHistory;
      if (!recorded || JSON.stringify(parseMarylandPipHistory(recorded)) !== JSON.stringify(parseMarylandPipHistory(input.snapshot.marylandPipHistory))) throw new Error("Confirm and save the matching Maryland PIP history before creating this endorsement.");
    }
    const term = input.termId
      ? (await conn.execute<DbTerm[]>("SELECT * FROM klutch_policy_terms WHERE id = ? AND policy_id = ? FOR UPDATE", [input.termId, input.policyId]))[0][0]
      : cancellationDate !== undefined ? await cancellationTerm(conn, input.policyId, cancellationDate) : await latestTerm(conn, input.policyId);
    if (!term) throw new Error("The selected Klutch policy term was not found.");
    if (cancellationDate !== undefined) assertCancellationTerm(term, cancellationDate);
    const isDeclaration = input.documentType === "declarations";
    if (isDeclaration) {
      assertDeclarationSnapshot(input.snapshot, policy, term, input.termId !== undefined);
      Object.assign(approvedSnapshot, {
        documentScope: "policy",
        ...(input.snapshot.vehicles !== undefined ? { vehicles: parseTerms(term.terms).vehicles } : {}),
        sourceClaimNumber: input.claimNumber?.trim() || input.snapshot.sourceClaimNumber || null,
        issuedDeclaration: declarationTerm(policy.policy_number, term),
      });
    }
    const claim = !isDeclaration && input.claimNumber?.trim() ? await getClaimForPolicy(conn, input.policyId, input.claimNumber, actor) : null;
    const handler = handlerFor(actor);
    const transactionType = String(parseTerms(term.terms).transactionType ?? "new");
    const [result] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO klutch_policy_documents
       (policy_id, claim_id, term_id, document_type, document_version, delivery_status, policy_transaction_type, policy_number, klutch_claim_number, member_name, handler_title, input_snapshot, created_by_user_id, created_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.policyId, claim?.id ?? null, term.id, input.documentType, input.snapshot.formId === "MD-PIP-HISTORY" ? "MD-PIP-HISTORY-2026.11" : POLICY_DOCUMENT_VERSION, KLUTCH_CREATED_NOT_SENT, transactionType, policy.policy_number,
       claim?.klutch_claim_number ?? null, isDeclaration ? parseTerms(term.terms).memberName : policy.member_name, handler.title, JSON.stringify(approvedSnapshot), actor.userId, actor.name],
    );
    await conn.execute(
      `INSERT INTO klutch_policy_events (policy_id, event_type, actor_user_id, actor_name, metadata)
       VALUES (?, 'document_created', ?, ?, ?)`,
      [input.policyId, actor.userId, actor.name, JSON.stringify({ documentType: input.documentType, documentId: Number(result.insertId), klutchClaimNumber: claim?.klutch_claim_number ?? null, deliveryStatus: KLUTCH_CREATED_NOT_SENT, handler })],
    );
    await conn.commit();
    return { documentId: Number(result.insertId), klutchClaimNumber: claim?.klutch_claim_number ?? null, deliveryStatus: KLUTCH_CREATED_NOT_SENT,
      ...(isDeclaration ? { declaration: declarationTerm(policy.policy_number, term), signoff: canonical.signoff } : {}) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    await conn.end();
  }
}

export async function getKlutchPolicy(policyId: number) {
  const conn = await mysql.createConnection(databaseUrl());
  try {
    const [policies] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE id = ?", [policyId]);
    if (!policies[0]) return null;
    const [terms] = await conn.execute<DbTerm[]>("SELECT * FROM klutch_policy_terms WHERE policy_id = ? ORDER BY term_number DESC, revision_number DESC", [policyId]);
    const [claims] = await conn.execute<DbClaim[]>("SELECT * FROM klutch_claims WHERE policy_id = ? ORDER BY created_at DESC", [policyId]);
    const [documents] = await conn.execute<RowDataPacket[]>("SELECT * FROM klutch_policy_documents WHERE policy_id = ? ORDER BY created_at DESC", [policyId]);
    const [events] = await conn.execute<RowDataPacket[]>("SELECT * FROM klutch_policy_events WHERE policy_id = ? ORDER BY occurred_at DESC", [policyId]);
    return {
      ...publicPolicy(policies[0]),
      termsHistory: terms.map((term) => ({ id: Number(term.id), termNumber: Number(term.term_number), revisionNumber: Number(term.revision_number), termMonths: Number(term.term_months), transactionType: term.transaction_type, effectiveOn: toDateOnly(term.effective_on), expiresOn: toDateOnly(term.expires_on), terms: parseTerms(term.terms), createdAt: term.created_at })),
      claims: claims.map((claim) => ({ id: Number(claim.id), klutchClaimNumber: claim.klutch_claim_number, snapsheetClaimNumber: claim.snapsheet_claim_number, createdAt: claim.created_at })),
      documents: documents.map((document) => ({ id: Number(document.id), documentType: document.document_type, documentVersion: document.document_version, deliveryStatus: document.delivery_status, policyNumber: document.policy_number, klutchClaimNumber: document.klutch_claim_number, transactionType: document.policy_transaction_type, handlerTitle: document.handler_title, claimId: document.claim_id ? Number(document.claim_id) : null, createdAt: document.created_at })),
      events: events.map((event) => ({ id: Number(event.id), eventType: event.event_type, actorName: event.actor_name, metadata: typeof event.metadata === "string" ? JSON.parse(event.metadata) : event.metadata, occurredAt: event.occurred_at })),
    };
  } finally {
    await conn.end();
  }
}

/** Exact lookup only; never allocates, registers, renews or cancels a policy. */
export async function getKlutchPolicyByExactNumber(policyNumber: string) {
  const conn = await mysql.createConnection(databaseUrl());
  let id: number | undefined;
  try {
    const [rows] = await conn.execute<RowDataPacket[]>("SELECT id FROM klutch_policies WHERE BINARY policy_number = BINARY ? LIMIT 1", [policyNumber]);
    id = rows[0] ? Number(rows[0].id) : undefined;
  } finally { await conn.end(); }
  return id === undefined ? null : getKlutchPolicy(id);
}

export async function listKlutchPolicies(limit = 100, search = "") {
  const conn = await mysql.createConnection(databaseUrl());
  try {
    const boundedLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
    const query = search.trim();
    const needle = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
    const [rows] = query
      ? await conn.execute<DbPolicy[]>(
        `SELECT * FROM klutch_policies WHERE policy_number LIKE ? ESCAPE '\\\\' OR member_name LIKE ? ESCAPE '\\\\' OR member_number LIKE ? ESCAPE '\\\\' OR vin_normalized LIKE ? ESCAPE '\\\\' OR lease_id LIKE ? ESCAPE '\\\\' ORDER BY updated_at DESC LIMIT ${boundedLimit}`,
        [needle, needle, needle, needle, needle],
      )
      : await conn.query<DbPolicy[]>(`SELECT * FROM klutch_policies ORDER BY updated_at DESC LIMIT ${boundedLimit}`);
    return rows.map(publicPolicy);
  } finally {
    await conn.end();
  }
}

export async function findKlutchPoliciesByVin(vinInput: string) {
  const vin = normalizeKlutchVin(vinInput);
  if (!vin) return [];
  const conn = await mysql.createConnection(databaseUrl());
  try {
    const [rows] = await conn.execute<DbPolicy[]>("SELECT * FROM klutch_policies WHERE vin_normalized = ? OR JSON_CONTAINS(JSON_EXTRACT(terms, '$.vehicles[*].vin'), JSON_QUOTE(?)) ORDER BY updated_at DESC", [vin, vin]);
    return rows.map(publicPolicy);
  } finally {
    await conn.end();
  }
}

export async function loadKlutchDraft(userId: number) {
  const conn = await mysql.createConnection(databaseUrl());
  try {
    const [rows] = await conn.execute<RowDataPacket[]>("SELECT handler_name, handler_title, draft, updated_at FROM klutch_policy_drafts WHERE user_id = ?", [userId]);
    const row = rows[0];
    if (!row) return null;
    const signoff = await getKlutchSignoff(conn);
    const draft = normalizeKlutchSignoffAliases(typeof row.draft === "string" ? JSON.parse(row.draft) : row.draft, signoff);
    return { handlerName: signoff.name, handlerTitle: signoff.title, draft, signoff, updatedAt: row.updated_at };
  } finally {
    await conn.end();
  }
}

export async function saveKlutchDraft(userId: number, handlerName: string | undefined, handlerTitle: string | undefined, draft: Record<string, unknown>) {
  const conn = await mysql.createConnection(databaseUrl());
  try {
    await conn.beginTransaction();
    const canonical = await canonicalPersistence(conn, draft, { userId, name: "Draft operator", handlerName, handlerTitle });
    const approvedDraft = normalizeKlutchSignoffAliases(draft, canonical.signoff);
    await conn.execute(
      `INSERT INTO klutch_policy_drafts (user_id, handler_name, handler_title, draft)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE handler_name = VALUES(handler_name), handler_title = VALUES(handler_title), draft = VALUES(draft)`,
      [userId, canonical.signoff.name, canonical.signoff.title, JSON.stringify(approvedDraft)],
    );
    await conn.commit();
    return { ok: true as const, signoff: canonical.signoff };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    await conn.end();
  }
}
