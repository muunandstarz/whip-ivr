import { z } from "zod";

export const CLAIMS_DESK_ASK_MAX_QUESTION = 2000;
export const CLAIMS_DESK_ASK_STATES = [
  "AL",
  "AK",
  "AZ",
  "AR",
  "CA",
  "CO",
  "CT",
  "DE",
  "DC",
  "FL",
  "GA",
  "HI",
  "ID",
  "IL",
  "IN",
  "IA",
  "KS",
  "KY",
  "LA",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MS",
  "MO",
  "MT",
  "NE",
  "NV",
  "NH",
  "NJ",
  "NM",
  "NY",
  "NC",
  "ND",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SC",
  "SD",
  "TN",
  "TX",
  "UT",
  "VT",
  "VA",
  "WA",
  "WV",
  "WI",
  "WY",
] as const;

/** No client records, scope, handler filter, chat history or reference facts accepted. */
export const claimsDeskAskInputSchema = z
  .object({
    question: z.string().trim().min(3).max(CLAIMS_DESK_ASK_MAX_QUESTION),
    state: z
      .string()
      .trim()
      .toUpperCase()
      .pipe(z.enum(CLAIMS_DESK_ASK_STATES))
      .optional(),
    period: z
      .enum([
        "today",
        "week",
        "7d",
        "30d",
        "month",
        "q1",
        "q2",
        "q3",
        "q4",
        "h1",
        "h2",
        "ytd",
        "all",
      ])
      .optional(),
    year: z.number().int().min(1900).max(9998).optional(),
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
  })
  .strict()
  .refine(
    input =>
      !input.month ||
      input.year === undefined ||
      Number(input.month.slice(0, 4)) === input.year,
    "Month and year must agree"
  );
export type ClaimsDeskAskInput = z.infer<typeof claimsDeskAskInputSchema>;

/** Claude emits IDs only. The server expands IDs using known supplied sources. */
export const claimsDeskAskModelAnswerSchema = z
  .object({
    answer: z.string().trim().min(1).max(6000),
    citations: z
      .array(z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/))
      .max(20),
    uncertainty: z.array(z.string().trim().min(1).max(800)).max(12),
    limitations: z.array(z.string().trim().min(1).max(800)).max(20),
  })
  .strict();
export type ClaimsDeskAskModelAnswer = z.infer<
  typeof claimsDeskAskModelAnswerSchema
>;
export type ClaimsDeskAskSourceKind =
  | "app_metrics"
  | "verified_reference"
  | "internal_resource";
export type ClaimsDeskAskCitation = {
  sourceId: string;
  title: string;
  url: string;
  kind: ClaimsDeskAskSourceKind;
  verifiedAt?: string;
};
export type ClaimsDeskAskResponse = {
  answer: string;
  citations: ClaimsDeskAskCitation[];
  uncertainty: string[];
  limitations: string[];
  provenance: {
    provider: "anthropic";
    model: string;
    sourceBasis: string;
    runAt: string;
    humanReviewRequired: true;
    /** Server-resolved reporting group only; never accepted as client input or sent to Claude. */
    scope: {
      kind: "all" | "handler";
      handlerId: number | null;
      sourceHandlerIds: number[];
    };
    snapshotAt: string;
    referenceDate: string;
    referenceStatus: "verified" | "partial" | "unavailable";
    state: string | null;
  };
};

/** Server-only dependency contract. Parent adapts the audit reader; never client input. */
export type ClaimsDeskAskVerifiedReferenceContext = {
  facts: {
    sourceId: string;
    text: string;
    state: string;
    verified: true;
    applicableFrom?: string;
    applicableThrough?: string;
  }[];
  sources: {
    sourceId: string;
    title: string;
    url: string;
    verified: true;
    verifiedAt: string;
  }[];
  limitations?: string[];
};
export type ClaimsDeskAskReferenceReader = (
  state: string,
  date: string
) =>
  | ClaimsDeskAskVerifiedReferenceContext
  | Promise<ClaimsDeskAskVerifiedReferenceContext>;

/** Explicit mutation only: trpc.claimsDeskAsk.ask.useMutation(); never an auto-run query. */
export const CLAIMS_DESK_ASK_EXAMPLE_QUESTIONS = [
  "What's the TL tax percentage for GA?",
  "How do recorded inbound calls compare with the previous period?",
  "Why can't we identify lunch or away intervals?",
  "Where are the Total Recon partner shops?",
] as const;
