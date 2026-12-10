// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { companyGoogleError, getCompanyGoogleLoginUrl } from "@/lib/avowGoogle";
import { AVOWPRINT_LOGO } from "./AvowBrand";
import { CompanyAvowIntro } from "./CompanyAvowIntro";

const loginUrl = "/api/company/google/login?returnTo=%2Favowprint%2Fcompany";

afterEach(() => vi.restoreAllMocks());

function markup(
  props: Partial<React.ComponentProps<typeof CompanyAvowIntro>> = {}
) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <CompanyAvowIntro loginUrl={loginUrl} {...props} />
  );
  return host;
}

describe("Company AvowPrint public intro", () => {
  it("uses one native Google sign-in link with the exact supplied URL", () => {
    const host = markup();
    const links = host.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(loginUrl);
    expect(links[0].textContent).toBe("Continue with Google");
    expect(links[0].hasAttribute("target")).toBe(false);
    expect(links[0].hasAttribute("tabindex")).toBe(false);
    expect(links[0].hasAttribute("aria-disabled")).toBe(false);
    expect(host.querySelectorAll("form, input, button, iframe")).toHaveLength(
      0
    );
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(host.querySelector("main")?.getAttribute("aria-labelledby")).toBe(
      host.querySelector("h1")?.id
    );
  });

  it("uses the separate fixed Google start link only on the exact branded host", () => {
    vi.spyOn(window.location, "hostname", "get").mockReturnValue(
      "avowprint.drivewhip.com"
    );
    const host = markup({ loginUrl: getCompanyGoogleLoginUrl() });
    expect(host.querySelectorAll("a")).toHaveLength(1);
    expect(host.querySelector("a")?.getAttribute("href")).toBe(
      "/api/avowprint/google/company-start"
    );
    expect(markup({ busy: true }).querySelector("a")?.hasAttribute("href")).toBe(false);
  });

  it.each([
    "whipclaimsivr.com",
    "unknown.example.test",
    "avowprint.drivewhip.com.",
    "avowprint.drivewhip.com.evil.test",
    "notavowprint.drivewhip.com",
  ])("preserves the existing Google start URL on %s", hostname => {
    vi.spyOn(window.location, "hostname", "get").mockReturnValue(hostname);
    expect(
      markup({ loginUrl: getCompanyGoogleLoginUrl() }).querySelector("a")?.getAttribute("href")
    ).toBe("https://whipclaimsivr.com/api/avowprint/google/start");
  });

  it.each(["denied", "invalid", "link_required"])(
    "preserves the mapped %s query error with branded Google sign-in",
    code => {
      vi.spyOn(window.location, "hostname", "get").mockReturnValue(
        "avowprint.drivewhip.com"
      );
      const error = companyGoogleError(`?googleError=${code}&other=synthetic`);
      const host = markup({ loginUrl: getCompanyGoogleLoginUrl(), error });
      expect(error).not.toBeNull();
      expect(host.querySelector('[role="alert"]')?.textContent).toBe(error);
      expect(host.querySelector("a")?.getAttribute("href")).toBe(
        "/api/avowprint/google/company-start"
      );
    }
  );

  it("keeps the approved headline without tiny domain instructions or extra slogans", () => {
    const host = markup();
    expect(host.querySelector("h1")?.textContent).toBe("Big plans.Neat paperwork.");
    expect(host.querySelector(".company-avow-intro__description")?.textContent).toBe(
      "Create, sign, and manage company documents."
    );
    expect(host.textContent).not.toMatch(
      /drivewhip\.com|drivewhip\.page|admitted automatically|invitation or administrator approval|little less paperwork|make it official|Made for the Whip team/i
    );
    expect(host.querySelectorAll(
      ".company-avow-intro__account, .company-avow-intro__invitation, .company-avow-intro__eyebrow, .company-avow-intro__art-note"
    )).toHaveLength(0);
    expect(host.querySelector("a")!.hasAttribute("aria-describedby")).toBe(false);
  });

  it("describes only rendered error and busy messages on the sign-in link", () => {
    const host = markup({ error: "Sign-in failed. Please try again.", busy: true });
    const ids = host.querySelector("a")!.getAttribute("aria-describedby")!.split(" ");
    expect(ids).toHaveLength(2);
    expect(ids).toEqual([
      host.querySelector('[role="alert"]')!.id,
      host.querySelector('[role="status"]')!.id,
    ]);
    for (const id of ids) {
      expect(Array.from(host.querySelectorAll("[id]")).some(element => element.id === id)).toBe(true);
    }
  });

  it("reuses the real AvowBrand and Whip PNG without dark-theme inversion", () => {
    const host = markup();
    expect(host.querySelector(".avow-brand img")?.getAttribute("src")).toBe(
      AVOWPRINT_LOGO
    );
    expect(
      host.querySelector(".avow-brand img")?.classList.contains("dark:invert")
    ).toBe(false);
    const whip = host.querySelector<HTMLImageElement>("img[alt='Whip']")!;
    expect(whip.getAttribute("src")).toBe(
      "/manus-storage/public/whip-official-email_e2c32253.png"
    );
    expect(whip.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(whip.getAttribute("draggable")).toBe("false");
    const google = host.querySelector(".company-avow-intro__google-mark")!;
    expect(google.getAttribute("aria-hidden")).toBe("true");
    expect(google.getAttribute("viewBox")).toBe("0 0 48 48");
    expect(
      Array.from(google.querySelectorAll("path"), path =>
        path.getAttribute("fill")
      )
    ).toEqual(["#EA4335", "#4285F4", "#FBBC05", "#34A853"]);
  });

  it("shows a small accessible Beta pill beside the public company logo", () => {
    const host = markup();
    const badges = host.querySelectorAll('[role="note"]');
    expect(badges).toHaveLength(1);
    const badge = badges[0];
    expect(badge.textContent).toBe("Beta");
    expect(badge.getAttribute("aria-label")).toBe("Beta — pilot testing");
    expect(badge.getAttribute("title")).toBe("Beta — pilot testing");
    expect(badge.closest("header")).not.toBeNull();
    expect(badge.previousElementSibling?.classList.contains("avow-brand")).toBe(true);
    expect(badge.closest("a")).toBeNull();
    expect(badge.hasAttribute("hidden")).toBe(false);
    expect(badge.hasAttribute("aria-hidden")).toBe(false);
    expect(badge.className).toContain("rounded-full");
    expect(badge.className).not.toMatch(/dark:|animate-|transition/);
  });

  it("keeps stationery decorative rather than presenting fabricated company records", () => {
    const host = markup();
    const art = host.querySelector(".company-avow-intro__art")!;
    expect(art.getAttribute("aria-hidden")).toBe("true");
    expect(art.querySelectorAll("a, button, input, [tabindex]")).toHaveLength(
      0
    );
    expect(host.textContent).not.toMatch(
      /eNotary|notari[sz]|100% secure|files signed/i
    );
  });

  it("renders and escapes the provided error as an accessible alert without changing sign-in", () => {
    const error = "Synthetic sign-in error <script>doNotRun()</script>";
    const host = markup({ error });
    const alert = host.querySelector("[role='alert']")!;
    expect(alert.textContent).toBe(error);
    expect(host.querySelector("script")).toBeNull();
    expect(
      host.querySelector("a")!.getAttribute("aria-describedby")!.split(" ")
    ).toContain(alert.id);
    expect(host.querySelector("a")!.getAttribute("href")).toBe(loginUrl);
    expect(markup({ error: null }).querySelector("[role='alert']")).toBeNull();
  });

  it("announces busy state, prevents navigation, and restores the direct link when ready", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(<CompanyAvowIntro loginUrl={loginUrl} busy />)
      );
      const link = host.querySelector("a")!;
      expect(link.textContent).toBe("Continue with Google");
      expect(link.hasAttribute("href")).toBe(false);
      expect(link.getAttribute("role")).toBe("link");
      expect(link.getAttribute("aria-disabled")).toBe("true");
      expect(link.getAttribute("aria-busy")).toBe("true");
      expect(link.tabIndex).toBe(-1);
      const status = host.querySelector("[role='status']")!;
      expect(status.textContent).toBe("Preparing Google sign-in…");
      expect(link.getAttribute("aria-describedby")!.split(" ")).toContain(
        status.id
      );
      const click = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        link.dispatchEvent(click);
      });
      expect(click.defaultPrevented).toBe(true);
      await act(async () =>
        root.render(<CompanyAvowIntro loginUrl={loginUrl} />)
      );
      expect(link.getAttribute("href")).toBe(loginUrl);
      expect(link.hasAttribute("aria-disabled")).toBe(false);
      expect(link.hasAttribute("tabindex")).toBe(false);
      expect(host.querySelector("[role='status']")).toBeNull();
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  });

  it("provides scoped small-screen, keyboard focus, and reduced-motion styles with a fixed light palette", () => {
    const css = readFileSync(
      "client/src/components/avowprint/CompanyAvowIntro.css",
      "utf8"
    );
    expect(css).toContain("width: min(100%, 1180px)");
    expect(css).toContain("@media (max-width: 700px)");
    expect(css).toContain("@media (max-width: 360px)");
    expect(css).toContain(".company-avow-intro__google-link:focus-visible");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("transition: none");
    expect(css).toContain("color-scheme: light");
    expect(css).toContain("background: #ffffff");
    expect(css).not.toMatch(/(?:^|\n)(?:body|:root|\.dark)\s*\{/);
  });
});
