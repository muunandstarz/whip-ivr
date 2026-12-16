import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";
import type { TrpcContext } from "./_core/context";

type CookieCall = {
  name: string;
  options: Record<string, unknown>;
};

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAuthContext(): { ctx: TrpcContext; clearedCookies: CookieCall[]; appendedCookies: string[] } {
  const clearedCookies: CookieCall[] = [];
  const appendedCookies: string[] = [];

  const user: AuthenticatedUser = {
    id: 1,
    openId: "sample-user",
    email: "sample@example.com",
    name: "Sample User",
    loginMethod: "manus",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  const ctx: TrpcContext = {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: (name: string, options: Record<string, unknown>) => {
        clearedCookies.push({ name, options });
      },
      append: (name: string, value: string) => {
        expect(name).toBe("Set-Cookie");
        appendedCookies.push(value);
      },
    } as TrpcContext["res"],
  };

  return { ctx, clearedCookies, appendedCookies };
}

describe("auth.logout", () => {
  it("clears the session cookie and reports success", async () => {
    const { ctx, clearedCookies, appendedCookies } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.logout();

    expect(result).toEqual({ success: true });
    expect(clearedCookies).toHaveLength(1);
    expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
    expect(clearedCookies[0]?.options).toMatchObject({
      maxAge: -1,
      secure: true,
      sameSite: "none",
      httpOnly: true,
      path: "/",
    });
    expect(appendedCookies).toHaveLength(2);
    expect(appendedCookies[0]).toMatch(/^claims_google_session=; Max-Age=0;/);
    expect(appendedCookies[1]).toMatch(/^claims_google_oauth_state=; Max-Age=0;/);
    for (const cookie of appendedCookies) {
      expect(cookie).toContain("HttpOnly; Secure; SameSite=None");
      expect(cookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
      expect(cookie).not.toMatch(/avow_google_session|rental/);
    }
  });
});
