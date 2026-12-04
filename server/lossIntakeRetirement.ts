import { TRPCError } from "@trpc/server";
import type { Request, Response } from "express";
import { protectedProcedure } from "./_core/trpc";

import { LOSS_INTAKE_DISPATCH_RETIRED, LOSS_INTAKE_DISPATCH_RETIRED_MESSAGE } from "../shared/lossIntakeLifecycle";
export { LOSS_INTAKE_DISPATCH_RETIRED, LOSS_INTAKE_DISPATCH_RETIRED_MESSAGE } from "../shared/lossIntakeLifecycle";

export function assertLossIntakeDispatchActive(): void {
  if (LOSS_INTAKE_DISPATCH_RETIRED) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: LOSS_INTAKE_DISPATCH_RETIRED_MESSAGE });
  }
}

/** Must run before feature resolvers, identity reloads, source reads or writes. */
export const retiredLossIntakeProcedure = protectedProcedure.use(({ next }) => {
  assertLossIntakeDispatchActive();
  return next();
});

export const lossIntakeRetiredResult = () => ({
  ok: true as const,
  retired: true as const,
  skipped: "retired" as const,
  message: LOSS_INTAKE_DISPATCH_RETIRED_MESSAGE,
});

/** Legacy callbacks are acknowledged without auth/DB/source work or retry storms. */
export function retiredLossIntakeHttpHandler(_req: Request, res: Response) {
  return res.status(200).json(lossIntakeRetiredResult());
}
