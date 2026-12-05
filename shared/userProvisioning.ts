import { z } from "zod";

/** Pending access only: no credentials, fabricated auth identity, or outbound invitation. */
export const userProvisioningSchema = z.object({
  name: z.string().trim().min(1).max(128),
  email: z.string().trim().toLowerCase().email().max(255),
  role: z.enum(["user", "admin"]).default("user"),
  createHandler: z.boolean().default(true),
  handlerRole: z.string().trim().min(1).max(64).optional(),
  extension: z.string().regex(/^\d{3}$/, "Enter exactly three digits.")
    .refine(value => value !== "000", "Extension 000 is reserved.").optional(),
}).strict().superRefine((input, ctx) => {
  if (input.createHandler && !input.handlerRole) {
    ctx.addIssue({ code: "custom", path: ["handlerRole"], message: "A handler role is required when creating a handler." });
  }
  if (!input.createHandler && (input.handlerRole !== undefined || input.extension !== undefined)) {
    ctx.addIssue({ code: "custom", path: ["createHandler"], message: "Handler role and extension require a handler profile." });
  }
});

export type UserProvisioningInput = z.input<typeof userProvisioningSchema>;
export type NormalizedUserProvisioningInput = z.output<typeof userProvisioningSchema>;
