import { z } from "zod";
export const medicalDemandLineSchema = z.object({
  provider: z.string(),
  date: z.string(),
  cptCode: z.string(),
  description: z.string(),
  amount: z.number().nonnegative(),
  allowedAmount: z.number().nonnegative(),
  applicable: z.boolean(),
  reason: z.string(),
  revenueCode: z.string(),
  units: z.number().nullable(),
  benchmarkAmount: z.number().nullable(),
  benchmarkSource: z.string(),
  sourceReference: z.string(),
  sourceQuote: z.string(),
  rangeStatus: z.enum([
    "in_range",
    "out_of_range",
    "benchmark_unknown",
    "insufficient_source",
  ]),
  lossRelation: z.enum(["supported", "questioned", "insufficient_source"]),
  uncertainty: z.string(),
});
export type MedicalDemandLine = z.infer<typeof medicalDemandLineSchema>;
export const medicalDemandLineJson = {
  type: "object",
  additionalProperties: false,
  properties: {
    provider: { type: "string" },
    date: { type: "string" },
    cptCode: { type: "string" },
    description: { type: "string" },
    amount: { type: "number" },
    allowedAmount: { type: "number" },
    applicable: { type: "boolean" },
    reason: { type: "string" },
    revenueCode: { type: "string" },
    units: { type: ["number", "null"] },
    benchmarkAmount: { type: ["number", "null"] },
    benchmarkSource: { type: "string" },
    sourceReference: { type: "string" },
    sourceQuote: { type: "string" },
    rangeStatus: {
      type: "string",
      enum: [
        "in_range",
        "out_of_range",
        "benchmark_unknown",
        "insufficient_source",
      ],
    },
    lossRelation: {
      type: "string",
      enum: ["supported", "questioned", "insufficient_source"],
    },
    uncertainty: { type: "string" },
  },
  required: [
    "provider",
    "date",
    "cptCode",
    "description",
    "amount",
    "allowedAmount",
    "applicable",
    "reason",
    "revenueCode",
    "units",
    "benchmarkAmount",
    "benchmarkSource",
    "sourceReference",
    "sourceQuote",
    "rangeStatus",
    "lossRelation",
    "uncertainty",
  ],
};
export function validateMedicalDemandLines(value: unknown) {
  return z
    .array(medicalDemandLineSchema)
    .parse(value)
    .map(line => ({
      ...line,
      rangeStatus:
        !line.sourceQuote.trim() || !line.sourceReference.trim()
          ? ("insufficient_source" as const)
          : line.benchmarkAmount === null || !line.benchmarkSource.trim()
            ? ("benchmark_unknown" as const)
            : line.rangeStatus,
      lossRelation: !line.sourceQuote.trim()
        ? ("insufficient_source" as const)
        : line.lossRelation,
    }));
}
