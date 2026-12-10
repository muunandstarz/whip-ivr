import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  cancelKlutchPolicy, correctKlutchPolicy, findKlutchPoliciesByVin, getKlutchPolicy,
  issueKlutchPolicy, listKlutchPolicies, loadKlutchDraft, recordKlutchDocument,
  renewKlutchPolicy, saveKlutchDraft,
} from "../klutchPolicies";
import { assertCanonicalKlutchSignoff, getKlutchSignoff, klutchSignoffInfo, klutchSignoffInputSchema, KlutchSignoffError, updateKlutchSignoff } from "../klutchSignoff";
import { KLUTCH_DOCUMENT_TYPES, KLUTCH_STATES, type KlutchPolicyTerms } from "@shared/klutchPolicy";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a calendar date.");
const shortText = z.string().trim().max(255);
const requiredText = shortText.min(1, "This field is required.");
const termsSchema = z.object({
  leaseId: requiredText.max(128), memberName: requiredText, memberNumber: requiredText.max(128),
  memberAddress: z.string().trim().max(700).optional().default(""),
  memberStreet: z.string().trim().max(255).optional().default(""),
  memberCity: z.string().trim().max(120).optional().default(""), memberState: z.enum(KLUTCH_STATES).optional(),
  memberZip: z.string().trim().max(20).optional().default(""), memberEmail: z.string().trim().max(320).optional().default(""),
  vehicle: requiredText, vin: requiredText.max(40), effectiveOn: dateSchema, expiresOn: dateSchema,
  declarationModel: z.literal("model-2026-12").optional(),
  vehicles: z.array(z.object({
    id: requiredText, vehicle: requiredText, vin: requiredText.max(17),
    valueBasis: z.enum(["acv", "stated"]), bodyStyle: shortText.optional(), use: shortText.optional(),
    baseMsrp: z.union([z.number().finite().positive().max(100000000), z.literal("")]).optional().transform(value => value === "" ? undefined : value),
    statedValue: z.number().finite().positive().max(100000000).optional(),
    comprehensiveDeductible: z.string().trim().max(80).optional(), collisionDeductible: z.string().trim().max(80).optional(),
  })).min(1).max(10).optional(),
  lessor: z.enum(["metrocars", "sunbeam"]).optional(), dateIssued: dateSchema.optional(),
  garagingSameAsMailing: z.boolean().optional(),
  garagingAddress: z.object({ street: requiredText, city: requiredText, state: z.enum(KLUTCH_STATES), zip: requiredText.max(20) }).optional(),
  operators: z.array(z.object({ name: requiredText })).min(1).max(10).optional(),
  state: z.enum(KLUTCH_STATES), termMonths: z.union([z.literal(6), z.literal(12)]),
  transactionType: z.enum(["new", "renewal", "correction"]),
  coverages: z.array(z.object({ label: requiredText, limit: requiredText, deductible: z.string().trim().max(80).optional(), premium: z.number().finite().min(0).max(100000) })).min(1).max(20),
  totalPremium: z.number().finite().min(0).max(1000000),
  weeklyMembershipFee: z.number().finite().min(0).max(1000).optional(), coverageWeeks: z.number().int().min(0).max(60).optional(),
  marylandPipHistory: z.unknown().optional(), pipSelection: z.enum(["elected", "limited", "waived"]).optional(),
  pipSelectionDetails: z.string().trim().max(1000).optional(), pipWaived: z.boolean().optional(), umRejected: z.boolean().optional(),
  comprehensiveDeductible: z.string().trim().max(80).optional(), collisionDeductible: z.string().trim().max(80).optional(),
  leaseStatus: z.enum(["active", "terminated"]).optional(), cancellationDate: dateSchema.optional(),
  tncUseNote: z.string().trim().max(1000).default(""),
  hn: shortText.optional(), ht: shortText.optional(), handlerName: shortText.optional(), handlerTitle: shortText.optional(),
});
const actorFor = (user: { id: number; name?: string | null; email?: string | null }, handler?: { name?: string; title?: string }) => ({
  userId: user.id, name: user.name?.trim() || user.email?.trim() || "Whip Claims Handler",
  handlerName: handler?.name, handlerTitle: handler?.title,
});
function asTrpcError(error: unknown): never {
  if (error instanceof TRPCError) throw error;
  const code = error instanceof KlutchSignoffError ? error.status === 403 ? "FORBIDDEN" : error.status === 409 ? "CONFLICT" : "BAD_REQUEST" : "BAD_REQUEST";
  throw new TRPCError({ code, message: error instanceof Error ? error.message : "Unable to complete the Klutch policy action." });
}
const handlerSchema = z.object({ name: shortText.optional(), title: shortText.optional() }).optional();
const snapshotSchema = z.record(z.string(), z.unknown()).refine(value => JSON.stringify(value).length <= 100000, "Document inputs are too large to save.");
// Inspect RAW input before Zod strips unknown top-level/term aliases. This is a
// sign-off integrity gate only: every authenticated handler may generate forms.
const canonicalProcedure = protectedProcedure.use(async ({ getRawInput, next }) => {
  try { assertCanonicalKlutchSignoff(await getRawInput(), await getKlutchSignoff()); }
  catch (error) { asTrpcError(error); }
  return next();
});
export const klutchPoliciesRouter = router({
  signoff: protectedProcedure.query(async ({ ctx }) => {
    try { return await klutchSignoffInfo(ctx.user, ctx.req); } catch (error) { asTrpcError(error); }
  }),
  updateSignoff: protectedProcedure.input(klutchSignoffInputSchema).mutation(async ({ input, ctx }) => {
    try { return await updateKlutchSignoff(ctx.user, ctx.req, input); } catch (error) { asTrpcError(error); }
  }),
  list: protectedProcedure.input(z.object({ limit: z.number().int().min(1).max(100).default(100), search: z.string().trim().max(255).optional() }).optional()).query(async ({ input }) => {
    try { return await listKlutchPolicies(input?.limit ?? 100, input?.search ?? ""); } catch (error) { asTrpcError(error); }
  }),
  byVin: protectedProcedure.input(z.object({ vin: z.string().trim().max(40) })).query(async ({ input }) => {
    try { return await findKlutchPoliciesByVin(input.vin); } catch (error) { asTrpcError(error); }
  }),
  get: protectedProcedure.input(z.object({ policyId: z.number().int().positive() })).query(async ({ input }) => {
    try { return await getKlutchPolicy(input.policyId); } catch (error) { asTrpcError(error); }
  }),
  draft: protectedProcedure.query(async ({ ctx }) => {
    try { return await loadKlutchDraft(ctx.user.id); } catch (error) { asTrpcError(error); }
  }),
  saveDraft: canonicalProcedure.input(z.object({ handlerName: shortText.optional(), handlerTitle: shortText.optional(), draft: snapshotSchema })).mutation(async ({ input, ctx }) => {
    try { return await saveKlutchDraft(ctx.user.id, input.handlerName, input.handlerTitle, input.draft); } catch (error) { asTrpcError(error); }
  }),
  issue: canonicalProcedure.input(z.object({ issueRequestKey: z.string().trim().min(12).max(96), leaseId: requiredText.max(128), state: z.enum(KLUTCH_STATES), effectiveOn: dateSchema, expiresOn: dateSchema, referenceOn: dateSchema.optional(), terms: termsSchema, newLeaseConfirmed: z.boolean().optional(), handler: handlerSchema })).mutation(async ({ input, ctx }) => {
    if (input.terms.transactionType !== "new") throw new TRPCError({ code: "BAD_REQUEST", message: "Use renewal or correction for an existing policy." });
    if (input.terms.state !== input.state || input.terms.leaseId !== input.leaseId || input.terms.effectiveOn !== input.effectiveOn || input.terms.expiresOn !== input.expiresOn) throw new TRPCError({ code: "BAD_REQUEST", message: "Issued policy terms must match the policy state, lease, and term dates." });
    try { return await issueKlutchPolicy(input as Omit<typeof input, "state"> & { state: typeof input.state; terms: KlutchPolicyTerms }, actorFor(ctx.user, input.handler)); } catch (error) { asTrpcError(error); }
  }),
  renew: canonicalProcedure.input(z.object({ policyId: z.number().int().positive(), effectiveOn: dateSchema, expiresOn: dateSchema, terms: termsSchema, handler: handlerSchema })).mutation(async ({ input, ctx }) => {
    if (input.terms.transactionType !== "renewal") throw new TRPCError({ code: "BAD_REQUEST", message: "Select Renewal before renewing a policy." });
    try { return await renewKlutchPolicy(input.policyId, input.effectiveOn, input.expiresOn, input.terms as KlutchPolicyTerms, actorFor(ctx.user, input.handler)); } catch (error) { asTrpcError(error); }
  }),
  correct: canonicalProcedure.input(z.object({ policyId: z.number().int().positive(), terms: termsSchema, handler: handlerSchema })).mutation(async ({ input, ctx }) => {
    if (input.terms.transactionType !== "correction") throw new TRPCError({ code: "BAD_REQUEST", message: "Select Correction before correcting a policy." });
    try { return await correctKlutchPolicy(input.policyId, input.terms as KlutchPolicyTerms, actorFor(ctx.user, input.handler)); } catch (error) { asTrpcError(error); }
  }),
  recordDocument: canonicalProcedure.input(z.object({ policyId: z.number().int().positive(), documentType: z.enum(KLUTCH_DOCUMENT_TYPES), termId: z.number().int().positive().optional(), claimNumber: z.string().trim().max(128).optional(), snapshot: snapshotSchema, handler: handlerSchema })).mutation(async ({ input, ctx }) => {
    try { return await recordKlutchDocument(input, actorFor(ctx.user, input.handler)); } catch (error) { asTrpcError(error); }
  }),
  cancelAndRecord: canonicalProcedure.input(z.object({ policyId: z.number().int().positive(), cancelledOn: dateSchema, claimNumber: z.string().trim().max(128).optional(), documentSnapshot: snapshotSchema, handler: handlerSchema })).mutation(async ({ input, ctx }) => {
    try { return await cancelKlutchPolicy(input, actorFor(ctx.user, input.handler)); } catch (error) { asTrpcError(error); }
  }),
});
