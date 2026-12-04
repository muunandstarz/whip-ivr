import type { Request, Response } from "express";
import { retiredLossIntakeHttpHandler } from "./lossIntakeRetirement";

/** Retained for old platform task callbacks; never reads or writes data. */
export async function scheduledLossIntakeDispatchHandler(req: Request, res: Response) {
  return retiredLossIntakeHttpHandler(req, res);
}
