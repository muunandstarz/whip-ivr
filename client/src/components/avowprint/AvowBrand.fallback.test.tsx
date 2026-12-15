// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AvowBrand, AVOWPRINT_LOGO } from "./AvowBrand";
import { AVOW_COMPANY_FAVICON } from "@shared/avowCompanyBrand";

let root: Root; let host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("No fixture network"))); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(publicMode = false) { await act(async () => root.render(<AvowBrand publicMode={publicMode} />)); }

describe("AvowPrint nonblocking official branding", () => {
  it.each([false, true])("immediately renders the existing local official A while the exact wordmark is unresolved (public=%s)", async publicMode => {
    await render(publicMode);
    const wordmark = host.querySelector<HTMLImageElement>('img[alt="AvowPrint"]')!;
    const fallback = host.querySelector('[data-avow-brand-fallback]')!;
    expect(wordmark.getAttribute("src")).toBe(AVOWPRINT_LOGO);
    expect(wordmark.classList.contains("opacity-0")).toBe(true);
    expect(wordmark.classList.contains("dark:invert")).toBe(!publicMode);
    expect(fallback.getAttribute("aria-hidden")).toBe("true");
    expect(fallback.querySelector("img")?.getAttribute("src")).toBe(AVOW_COMPANY_FAVICON);
    expect(fallback.textContent).toBe("AvowPrint");
    expect(host.textContent).toContain("Whip");
    expect(fetch).not.toHaveBeenCalled();
    const png = readFileSync(`client/public${AVOW_COMPANY_FAVICON}`);
    expect(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
  });
  it("shows the original on success and restores fallback on failure with no source swap, timer, reload or retry", async () => {
    await render(); const wordmark = host.querySelector<HTMLImageElement>('img[alt="AvowPrint"]')!;
    await act(async () => wordmark.dispatchEvent(new Event("error")));
    expect(host.querySelector('[data-avow-brand-fallback]')).not.toBeNull();
    await act(async () => wordmark.dispatchEvent(new Event("load")));
    expect(host.querySelector('[data-avow-brand-fallback]')).toBeNull(); expect(wordmark.classList.contains("opacity-0")).toBe(false);
    await act(async () => wordmark.dispatchEvent(new Event("error")));
    expect(host.querySelector('[data-avow-brand-fallback]')).not.toBeNull(); expect(wordmark.getAttribute("src")).toBe(AVOWPRINT_LOGO); expect(fetch).not.toHaveBeenCalled();
    expect(readFileSync("client/src/components/avowprint/AvowBrand.tsx", "utf8")).not.toMatch(/\b(?:fetch|setTimeout|setInterval|localStorage|sessionStorage|useQuery|location\.reload)\b/);
  });
});
