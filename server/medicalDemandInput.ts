import { z } from "zod";
import { medicalEvidencePacketSchema, medicalSourceCitationSchema } from "../shared/medicalEvidence";

export const PIP_REVIEW_STATES = ["PA", "MD", "FL", "MA"] as const;
export type PipReviewState = typeof PIP_REVIEW_STATES[number];

/** BI transcription is not a PIP calculation and may use any named jurisdiction. */
export const medicalUploadContextSchema = z.object({
  mode: z.enum(["PIP", "BI"]).default("PIP"),
  state: z.string().trim().min(1).max(60),
}).superRefine((input, ctx) => {
  if (input.mode === "PIP" && !PIP_REVIEW_STATES.includes(input.state as PipReviewState)) {
    ctx.addIssue({ code: "custom", path: ["state"], message: "Choose PA, MD, FL, or MA for PIP calculation. BI evidence review supports other jurisdictions." });
  }
});

export const medicalDemandReviewInputSchema = z.object({
  mode: z.enum(["PIP", "BI"]).default("PIP"),
  demandEvidence: medicalEvidencePacketSchema.optional(),
  state: z.string().trim().min(1).max(60),
  // These fields are optional only for BI. PIP requires every calculation input below.
  locality: z.string().max(20).optional(),
  pipLimit: z.number().finite().nonnegative().optional(),
  pipUsed: z.number().finite().nonnegative().optional(),
  emcStatus: z.enum(["yes", "no", "unknown"]).optional(),
  cobStatus: z.enum(["none", "primary"]).optional(),
  dateOfLoss: z.string().max(40).optional(),
  injuryDescription: z.string().max(10000),
  mechanism: z.string().max(10000),
  factsOfLoss: z.string().max(20000),
  lines: z.array(z.object({
    id: z.string().min(1).max(200), provider: z.string().max(1000),
    providerType: z.enum(["medical", "chiro", "therapy", "imaging", "hospital", "other"]),
    dos: z.string().max(40), pos: z.string().max(40), cpt: z.string().max(100),
    modifier: z.string().max(100), units: z.number().finite().positive(),
    billed: z.number().finite(), dxPointer: z.string().max(1000),
    description: z.string().max(10000).optional(),
  })).max(1000),
  evidence: z.array(z.object({
    lineId: z.string().min(1).max(200), source: z.string().max(1000), quote: z.string().max(10000),
    revenueCode: z.string().max(20).optional(), citation: medicalSourceCitationSchema.optional(),
  })).max(1000),
}).strict().superRefine((input, ctx) => {
  if (input.mode === "PIP") {
    if (!PIP_REVIEW_STATES.includes(input.state as PipReviewState)) ctx.addIssue({ code: "custom", path: ["state"], message: "PIP calculation supports PA, MD, FL, and MA only." });
    for (const key of ["locality", "pipLimit", "pipUsed", "emcStatus", "cobStatus"] as const) {
      if (input[key] === undefined) ctx.addIssue({ code: "custom", path: [key], message: "Required for PIP calculation; no benefit input is assumed." });
    }
    if (!input.lines.length) ctx.addIssue({ code: "custom", path: ["lines"], message: "PIP payment review requires at least one billed service line." });
  } else if (!input.lines.length && !input.demandEvidence?.pages.length) {
    ctx.addIssue({ code: "custom", path: ["demandEvidence"], message: "Clinical-only BI review requires extracted source pages. No bill or injury is fabricated." });
  }
  const ids = new Set(input.lines.map(line => line.id));
  if (ids.size !== input.lines.length) ctx.addIssue({ code: "custom", path: ["lines"], message: "Each bill line must have a unique identity." });
  if (input.evidence.some(item => !ids.has(item.lineId))) ctx.addIssue({ code: "custom", path: ["evidence"], message: "Evidence must refer to a submitted bill line." });
});
