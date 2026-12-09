import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getClaimsDeskCallbackQueue,
  getClaimsDeskFocus,
  getClaimsDeskIntakeToReturnCount,
  getClaimsDeskSnapshot,
} from "../claimsDeskMetrics";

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
      .default("month"),
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
    year: z.number().int().min(1900).max(9998).optional(),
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
        "focus_overdue",
        "focus_due_soon",
        "focus_outside_hours",
        "focus_callbacks",
      ])
      .default("overdue"),
    day: calendarDay.optional(),
    hour: z.number().int().min(0).max(23).optional(),
    dayOfWeek: z.number().int().min(1).max(7).optional(),
    callStatus: z.string().min(1).max(40).optional(),
    timeWindow: z
      .enum(["business_hours", "before_hours", "after_hours", "weekend"])
      .optional(),
    week: calendarDay
      .refine(
        day => new Date(`${day}T12:00:00Z`).getUTCDay() === 1,
        "Week must start Monday"
      )
      .optional(),
    assignment: z.enum(["automatic", "manual", "unknown"]).optional(),
    waitBucket: z
      .enum([
        "under_15s",
        "15_29s",
        "30_59s",
        "60_119s",
        "120s_plus",
        "unknown",
      ])
      .optional(),
    receivedWithinHours: z.number().int().positive().max(8760).optional(),
    receivedAgeBucket: z.enum(["under_4h", "4_24h", "24_48h", "48h_plus"]).optional(),
    sort: z.enum(["oldest", "newest"]).optional(),
    offset: z.number().int().nonnegative().default(0),
    limit: z.number().int().min(1).max(100).default(5),
  })
  .strict()
  .refine(
    input =>
      !input.month ||
      input.year === undefined ||
      Number(input.month.slice(0, 4)) === input.year,
    "Month and year must agree"
  )
  .default({ period: "month", selection: "overdue", offset: 0, limit: 5 });

export const claimsDeskFocusInputSchema = z
  .object({
    previewHandlerId: z.number().int().positive().safe().nullable().optional(),
  })
  .strict()
  .default({});

export const claimsDeskRouter = router({
  intakeToReturnCount: protectedProcedure
    .input(z.object({ handlerId: z.number().int().positive().safe().optional() }).strict())
    .query(({ input, ctx }) =>
      getClaimsDeskIntakeToReturnCount(
        input,
        ctx.user,
        ctx.req.headers["x-impersonate-handler-id"]
      )
    ),
  callbackQueue: protectedProcedure
    .input(claimsDeskFocusInputSchema)
    .query(({ input, ctx }) =>
      getClaimsDeskCallbackQueue(
        input,
        ctx.user,
        ctx.req.headers["x-impersonate-handler-id"]
      )
    ),
  focus: protectedProcedure
    .input(claimsDeskFocusInputSchema)
    .query(({ input, ctx }) =>
      getClaimsDeskFocus(
        input,
        ctx.user,
        ctx.req.headers["x-impersonate-handler-id"]
      )
    ),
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
