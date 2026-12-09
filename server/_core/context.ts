import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { sdk } from "./sdk";
import { getApplicationAccess } from "../avowWorkspaceAccess";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  let user: User | null = null;

  try {
    user = await sdk.authenticateRequest(opts.req);
  } catch (error) {
    // Authentication is optional for public procedures.
    user = null;
  }

  // Impersonation: admins may send x-impersonate-handler-id to scope
  // handler-specific procedures (myMailroom, myPendingCount) to a specific handler.
  if (user && user.role === 'admin') {
    const impersonateId = opts.req.headers['x-impersonate-handler-id'];
    if (typeof impersonateId === 'string' && /^[1-9]\d*$/.test(impersonateId)) {
      const access = await getApplicationAccess(user).catch(() => null);
      const parsed = Number(impersonateId);
      if (access?.claimsDesk && Number.isSafeInteger(parsed)) {
        user = { ...user, handlerProfileId: parsed };
      }
    }
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
  };
}
