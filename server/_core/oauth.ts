import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import type { Express, Request, Response } from "express";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import { sdk } from "./sdk";
import { getApplicationAccess, type AppAccess } from "../avowWorkspaceAccess";

const WORKSPACE_PATH = "/avowprint/workspace";
export function oauthLandingPath(access: Pick<AppAccess, "claimsDesk"> | null, returnTo?: string): string {
  // Only these two fixed destinations exist. Query input is not a redirect URL.
  return !access?.claimsDesk || returnTo === WORKSPACE_PATH ? WORKSPACE_PATH : "/";
}

function getQueryParam(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
}

export function registerOAuthRoutes(app: Express) {
  app.get("/api/oauth/callback", async (req: Request, res: Response) => {
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");

    if (!code || !state) {
      res.status(400).json({ error: "code and state are required" });
      return;
    }

    try {
      const tokenResponse = await sdk.exchangeCodeForToken(code, state);
      const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);

      if (!userInfo.openId) {
        res.status(400).json({ error: "openId missing from user info" });
        return;
      }

      await db.upsertUser({
        openId: userInfo.openId,
        name: userInfo.name || null,
        email: userInfo.email ?? null,
        loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
        lastSignedIn: new Date(),
      });

      // Apply pre-authorization (role + handler link) if one exists for this email.
      // The database grants Claims access only from an approved pending authorization.
      let freshUser = await db.getUserByOpenId(userInfo.openId);
      if (freshUser) {
        await db.applyPreAuthorization(freshUser.id, userInfo.email ?? null);
        freshUser = await db.getUserByOpenId(userInfo.openId) ?? freshUser;
      }
      const access = await getApplicationAccess(freshUser).catch(() => null);
      if (freshUser && access?.claimsDesk && !freshUser.handlerProfileId) {
        await db.autoLinkHandlerProfile(freshUser.id, userInfo.email ?? null);
      }

      const sessionToken = await sdk.createSessionToken(userInfo.openId, {
        name: userInfo.name || "",
        expiresInMs: ONE_YEAR_MS,
      });

      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });

      res.redirect(302, oauthLandingPath(access, getQueryParam(req, "returnTo")));
    } catch (error) {
      console.error("[OAuth] Callback failed", error);
      res.status(500).json({ error: "OAuth callback failed" });
    }
  });
}
