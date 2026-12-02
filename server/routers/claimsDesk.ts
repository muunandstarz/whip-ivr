import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getClaimsDeskSnapshot } from "../claimsDeskMetrics";

const calendarDay = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/)
  .refine(day => {
    const date = new Date(`${day}T12:00:00Z`);
    return (
      Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day
    );
  }, "Invalid calendar day");
export const claimsDeskSnapshotInputSchema = z
  .object({
    period: z.enum(["today", "7d", "30d", "month", "all"]).default("month"),
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
    handlerId: z.number().int().positive().optional(),
    selection: z
      .enum([
        "answered",
        "voicemails",
        "overdue",
        "no_note",
        "inbound",
        "inbound_missed",
        "callbacks",
        "callbacks_on_time",
        "intake_to_return",
        "voicemail_received",
        "intake_received",
        "business_inbound",
        "business_answered",
      ])
      .default("overdue"),
    day: calendarDay.optional(),
    hour: z.number().int().min(0).max(23).optional(),
    dayOfWeek: z.number().int().min(1).max(7).optional(),
    callStatus: z.string().min(1).max(40).optional(),
    timeWindow: z.enum(["business_hours", "before_hours", "after_hours", "weekend"]).optional(),
    week: calendarDay
      .refine(
        day => new Date(`${day}T12:00:00Z`).getUTCDay() === 1,
        "Week must start Monday"
      )
      .optional(),
    assignment: z.enum(["automatic", "manual", "unknown"]).optional(),
    offset: z.number().int().nonnegative().default(0),
    limit: z.number().int().min(1).max(100).default(5),
  })
  .strict()
  .default({ period: "month", selection: "overdue", offset: 0, limit: 5 });

export const claimsDeskRouter = router({
  snapshot: protectedProcedure
    .input(claimsDeskSnapshotInputSchema)
    .query(({ input, ctx }) =>
      getClaimsDeskSnapshot(
        input,
        ctx.user,
        ctx.req.headers["x-impersonate-handler-id"]
      )
    ),
});
