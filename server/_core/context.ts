import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { parse as parseCookie } from "cookie";
import { COOKIE_NAME } from "@shared/const";
import { sdk } from "./sdk";
import { getUserByOpenId } from "../db";
import { getApplicationAccess } from "../avowWorkspaceAccess";
import { authenticateAvowGoogleRequest } from "../avowGoogleAuth";
import { authenticateClaimsGoogleRequest, hasClaimsGoogleSessionCookie } from "../claimsGoogleAuth";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
  userClaims: User | null;
  workspaceUser: (User & { avowGoogleVerified: true }) | null;
  resolveClaimsUser: () => Promise<User | null>;
  readClaimsUser?: () => Promise<User | null>;
};

export async function createContext(opts: CreateExpressContextOptions): Promise<TrpcContext> {
  const calls = opts.info?.calls;
  const needsGoogle = !Array.isArray(calls) || calls.length === 0 || calls.some(call => /^(avowWorkspace|avowprint|avowprintSigning)\./.test(call.path));
  const workspaceUser = needsGoogle ? await authenticateAvowGoogleRequest(opts.req).catch(() => null) : null;
  let claimsPromise: Promise<User | null> | undefined;
  const resolveClaimsUser = async () => {
    if (!claimsPromise) claimsPromise = sdk.authenticateRequest(opts.req).catch(() => null).then(async claims => {
      if (!claims || claims.role !== "admin") return claims;
      const impersonateId = opts.req.headers["x-impersonate-handler-id"];
      if (typeof impersonateId !== "string" || !/^[1-9]\d*$/.test(impersonateId)) return claims;
      const access = await getApplicationAccess(claims).catch(() => null);
      const parsed = Number(impersonateId);
      return access?.claimsDesk && Number.isSafeInteger(parsed) ? { ...claims, handlerProfileId: parsed } : claims;
    });
    return claimsPromise;
  };
  let readPromise: Promise<User | null> | undefined;
  const readClaimsUser = () => {
    if (!readPromise) readPromise = (async () => {
      try {
        if (hasClaimsGoogleSessionCookie(opts.req)) return await authenticateClaimsGoogleRequest(opts.req);
        const token = parseCookie(opts.req.headers.cookie ?? "")[COOKIE_NAME];
        if (!token) return null;
        const session = await sdk.verifySession(token);
        if (!session || session.openId.startsWith("cron_")) return null;
        return await getUserByOpenId(session.openId) ?? null;
      } catch { return null; }
    })();
    return readPromise;
  };
  // Company entry never performs SDK authentication, handler linking, or writes.
  return { req: opts.req, res: opts.res, user: null, userClaims: null, workspaceUser, resolveClaimsUser, readClaimsUser };
}
