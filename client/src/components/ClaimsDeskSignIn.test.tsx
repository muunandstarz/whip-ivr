// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClaimsDeskSignIn, getClaimsGoogleError } from "./ClaimsDeskSignIn";
import { readFileSync } from "node:fs";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(error?: string, loginUrl = "/api/claims/google/start") {
  await act(async () => root.render(<ClaimsDeskSignIn loginUrl={loginUrl} error={error} />));
}

describe("Claims Desk public sign-in presentation", () => {
  it("has a named main landmark, one main heading and preserved Claims branding", async () => {
    await render();
    const main = host.querySelector("main")!;
    expect(main.getAttribute("aria-labelledby")).toBe("claims-signin-title");
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(host.querySelector("h1")!.textContent).toBe("Sign in to continue");
    expect(host.textContent).toContain("Claims Desk");
    expect(host.textContent).toContain("by Whip");
    expect(host.querySelector('img[alt="AvowPrint"]')).toBeNull();
  });
  it("uses the exact owner-approved Claims Desk headline and tagline", async () => {
    await render();
    const intro = host.querySelector("#claims-signin-intro")!;
    expect(intro.childNodes[0].textContent).toBe("Claims Desk.");
    expect(intro.querySelectorAll("br")).toHaveLength(1);
    expect(intro.textContent).toBe("Claims Desk.Built to move claims forward.");
    expect(intro.querySelector("span")!.textContent).toBe("claims forward.");
    expect(host.textContent).not.toMatch(/A fresh start\.|A clearer claims day\./);
  });
  it("exposes exactly one direct Google action without a Manus/password form", async () => {
    await render();
    const actions = host.querySelectorAll("a[href]");
    expect(actions).toHaveLength(1);
    expect(actions[0].getAttribute("href")).toBe("/api/claims/google/start");
    expect(actions[0].getAttribute("aria-label")).toBe("Sign in with Google");
    expect(actions[0].getAttribute("target")).toBe("_blank");
    expect(actions[0].getAttribute("rel")).toBe("noopener noreferrer");
    expect(host.querySelectorAll("input, form, iframe")).toHaveLength(0);
    expect(host.innerHTML).not.toMatch(/app-auth|Manus sign|accounts\.google.*script/);
  });
  it("passes through the server-owned login destination without rewriting it", async () => {
    await render(undefined, "/synthetic-exact-login");
    expect(host.querySelector("a")!.getAttribute("href")).toBe("/synthetic-exact-login");
  });
  it("retains organizational-account guidance without the removed access note", async () => {
    await render();
    expect(host.textContent).toContain("@drivewhip.com or @drivewhip.page");
    expect(host.textContent).not.toContain("Your existing Claims access stays with your account");
    expect(host.textContent).not.toContain("Company AvowPrint access is separate");
    expect(host.querySelector(".claims-signin__access-note")).toBeNull();
    expect(host.textContent).toContain("Need Claims access? Contact your administrator.");
    expect(host.querySelector("a")!.getAttribute("aria-describedby")).toBe("claims-signin-account-help");
  });
  it("keeps generic product descriptions noninteractive and free of fake metrics", async () => {
    await render();
    expect(host.querySelectorAll("li")).toHaveLength(3);
    expect(host.querySelectorAll("li a, li button, [role=button]")).toHaveLength(0);
    expect(host.textContent).not.toMatch(/\$\d|\d+ pending|\d+ claims|99\.9%/);
  });
  it("uses a small local official image rather than another font or Google script", async () => {
    await render();
    expect(host.querySelector('a[aria-label="Sign in with Google"] img')!.getAttribute("src")).toBe("/google-signin-light.png");
    const asset = readFileSync("client/public/google-signin-light.png");
    expect(asset.length).toBeLessThan(10_000);
    expect(asset.subarray(1, 4).toString()).toBe("PNG");
    expect(host.querySelectorAll("script, link[rel=stylesheet]")).toHaveLength(0);
  });
  it("uses the owner-supplied transparent Claims logo locally", async () => {
    await render();
    expect(host.querySelector('img[alt="Claims Desk by Whip"]')?.getAttribute("src")).toBe("/claims-desk/logo.png");
    expect(host.querySelector('a[aria-label="Sign in with Google"] img')?.getAttribute("src")).toBe("/google-signin-light.png");
  });
  it("shows an optional error as escaped text with an accessible alert", async () => {
    await render('<script>not executable</script> Synthetic authentication error');
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Synthetic authentication error");
    expect(host.querySelector("script")).toBeNull();
    expect(host.querySelectorAll("a[href]")).toHaveLength(1);
  });
  it("removes a resolved error without replacing the login control", async () => {
    await render("Synthetic error"); const link = host.querySelector("a");
    await render(); expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector("a")).toBe(link);
  });
  it.each(["invalid", "denied", "account_conflict", "not_authorized", "unavailable"])("maps the fixed %s recovery code to safe readable text", async (code) => {
    const message = getClaimsGoogleError(`?claimsGoogleError=${code}`);
    expect(typeof message).toBe("string");
    await render(message);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(message);
    expect(host.querySelectorAll("a[href]")).toHaveLength(1);
  });
  it("distinguishes a verified duplicate account from an expired attempt without exposing staff identifiers", () => {
    const message = getClaimsGoogleError("?claimsGoogleError=account_conflict")!;
    expect(message).toContain("matches more than one Claims Desk account");
    expect(message).not.toContain("expired");
    expect(message).not.toMatch(/tim|1020487|197460014|@drivewhip/i);
  });
  it.each(["", "?claimsGoogleError=unknown", "?claimsGoogleError=__proto__", "?claimsGoogleError=toString", "?claimsGoogleError=%3Cscript%3E", "?claimsGoogleError=denied&claimsGoogleError=invalid", "?error=denied"])("ignores untrusted or ambiguous status %s", (search) => {
    expect(getClaimsGoogleError(search)).toBeUndefined();
  });
});
