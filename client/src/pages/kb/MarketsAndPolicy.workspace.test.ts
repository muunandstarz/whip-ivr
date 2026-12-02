// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findLiabilityJurisdiction } from "@shared/liabilityKnowledge";
import { matchesDirectoryQuery } from "./MarketsAndPolicy.helpers";

const fixture = vi.hoisted(() => ({ location: "/kb/markets-policy", success: vi.fn(), error: vi.fn(), map: vi.fn() }));
vi.mock("wouter", () => ({ useLocation: () => [fixture.location, vi.fn()], Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => React.createElement("div", { "data-whip-layout": true }, children) }));
vi.mock("@/components/Map", () => ({ MapView: () => { fixture.map(); return React.createElement("div", { "data-mock-map": true }); } }));
vi.mock("sonner", () => ({ toast: { success: fixture.success, error: fixture.error } }));
import MarketsAndPolicy from "./MarketsAndPolicy";

let root: Root;
let container: HTMLDivElement;
let clipboard: ReturnType<typeof vi.fn>;
const find = <T extends Element = HTMLElement>(selector: string): T => {
  const element = container.querySelector<T>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
};
const input = (label: string) => find<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[aria-label="${label}"]`);
const preview = () => (input("Total Recon claimant email preview") as HTMLTextAreaElement).value;
async function click(element: Element) { await act(async () => { element.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); }
async function button(text: string) {
  const element = [...container.querySelectorAll("button")].find(node => node.textContent?.trim() === text);
  if (!element) throw new Error(`Missing button: ${text}`);
  await click(element);
}
async function tab(id: string) { await click(find(`#market-tab-${id}`)); }
async function fill(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
async function lookup(value: string) { await fill(input("Claimant address"), value); await button("Find nearest"); }

beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.location = "/kb/markets-policy";
  fixture.success.mockClear(); fixture.error.mockClear(); fixture.map.mockClear();
  Object.defineProperty(window, "google", { configurable: true, value: undefined });
  clipboard = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: clipboard } });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  await act(async () => { root.render(React.createElement(MarketsAndPolicy)); });
});
afterEach(async () => { await act(async () => { root.unmount(); }); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Market and Policy Directory workspace", () => {
  it("uses one existing shell and the shared resource frame, without loading maps before visiting repairs", () => {
    expect(container.querySelectorAll("[data-whip-layout]")).toHaveLength(1);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent).toBe("Market and Policy Directory");
    expect(find('a[href="/reference-hub"]').textContent).toContain("Reference Hub");
    expect(fixture.map).not.toHaveBeenCalled();
    expect(find("#market-search-count").textContent).toContain("10 of 10");
  });
  it("matches whitespace-normalized multiple words, state abbreviations, addresses and hidden contacts", async () => {
    expect(matchesDirectoryQuery("  MD   rockville ", ["Maryland", "MD", "Rockville"])).toBe(true);
    expect(matchesDirectoryQuery("MD Chicago", ["Maryland", "MD", "Rockville"])).toBe(false);
    await fill(find<HTMLInputElement>("#market-search"), "  312  NADIA ");
    expect(container.querySelectorAll("#market-panel details")).toHaveLength(1);
    expect(find("#market-panel summary").textContent).toContain("Chicago");
    await fill(find<HTMLInputElement>("#market-search"), "MD 20850");
    expect(find("#market-panel summary").textContent).toContain("Rockville");
  });
  it("shows a readable empty state and clears search without losing the directory", async () => {
    await fill(find<HTMLInputElement>("#market-search"), "no-such-market");
    expect(find("#market-search-count").textContent).toContain("0 of 10");
    expect(container.textContent).toContain("No entries match");
    await button("Clear search");
    expect(find<HTMLInputElement>("#market-search").value).toBe("");
    expect(container.querySelectorAll("#market-panel details")).toHaveLength(10);
  });
  it("supports roving keyboard navigation and correctly labels the active panel", async () => {
    const first = find<HTMLButtonElement>("#market-tab-directory"); first.focus();
    await act(async () => { first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    expect(document.activeElement?.id).toBe("market-tab-repair");
    expect(find("#market-tab-repair").getAttribute("aria-selected")).toBe("true");
    expect(find("#market-panel").getAttribute("aria-labelledby")).toBe("market-tab-repair");
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })); });
    expect(document.activeElement?.id).toBe("market-tab-glossary");
    expect(container.querySelectorAll('[role="tab"][tabindex="0"]')).toHaveLength(1);
  });
  it("jumps from a market to only its matching coverage and exposes policy details", async () => {
    await click(find('[aria-label="View Rockville market coverage"]'));
    expect(find<HTMLInputElement>("#coverage-search").value).toBe("MARYLAND");
    expect(container.querySelectorAll("#market-panel details")).toHaveLength(1);
    expect(find<HTMLDetailsElement>("#market-panel details").open).toBe(true);
    expect(container.textContent).toContain("MD000S0137");
    expect(container.textContent).toContain("Full PIP $2,500 (default)");
  });
  it("searches coverage wording and policy prefixes without altering facts", async () => {
    await tab("coverage");
    await fill(find<HTMLInputElement>("#coverage-search"), "ga000s0137");
    expect(container.querySelectorAll("#market-panel details")).toHaveLength(1);
    expect(container.textContent).toContain("O.C.G.A. § 33-7-11");
    expect(container.textContent).toContain(findLiabilityJurisdiction("GA")!.negligence.thresholdSummary);
    await fill(find<HTMLInputElement>("#coverage-search"), "TX $1M");
    expect(find("#market-panel summary").textContent).toContain("Texas");
  });
  it("uses the sourced negligence rule and date applicability for every directory state, not stale duplicate law", async () => {
    await tab("coverage");
    for (const state of ["MD", "VA", "PA", "FL", "IL", "GA", "MA", "TX"]) {
      await fill(find<HTMLInputElement>("#coverage-search"), `${state}000S0137`);
      const law = findLiabilityJurisdiction(state)!;
      expect(container.textContent).toContain(law.negligence.thresholdSummary);
      expect(container.textContent).toContain(law.negligence.applicability);
      expect(find('a[href="/kb/liability-guide?reference=negligence#liability-state-rules"]').textContent).toContain("exceptions and dates");
      expect(container.textContent).not.toContain("Even 1% fault = no recovery");
      expect(container.textContent).not.toContain("Any claimant fault = no recovery");
      if (state === "FL") expect(container.textContent).not.toContain("Pure Comparative");
    }
  });
  it("searches dispatch notes and glossary definitions", async () => {
    await tab("tow"); await fill(find<HTMLInputElement>("#tow-search"), "$75 Darryl");
    expect(container.querySelectorAll("#market-panel article")).toHaveLength(1);
    expect(container.textContent).toContain("Bar Recovery LLC");
    expect(container.textContent).toContain("$75 hookup + $4/mi");
    await tab("glossary"); await fill(find<HTMLInputElement>("#glossary-search"), "calibration windshield");
    expect(container.querySelectorAll("#market-panel article")).toHaveLength(1);
    expect(container.textContent).toContain("ADAS");
  });
  it("opens matched Terms sections and puts copying outside disclosure controls", async () => {
    await tab("tos"); await fill(find<HTMLInputElement>("#tos-search"), "Telephone 855-861-9401");
    expect(container.querySelectorAll("#market-panel details")).toHaveLength(1);
    expect(find<HTMLDetailsElement>("#market-panel details").open).toBe(true);
    expect(container.querySelector("summary button")).toBeNull();
    await click(find('[aria-label="Copy 41. Contact Information"]'));
    expect(clipboard).toHaveBeenCalledWith("14670 Southlawn Lane Rockville, MD 20850 Telephone: 855-861-9401 Email: join@drivewhip.com");
  });
});

describe("Total Recon nearest-shop and claimant workflow (no live APIs)", () => {
  it("opens the preserved direct route on Total Recon", async () => {
    fixture.location = "/kb/total-recon";
    await act(async () => { root.render(React.createElement(MarketsAndPolicy)); });
    expect(find("#market-tab-repair").getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).toContain("Scheduling & claim-file safeguards");
    expect(container.querySelectorAll("[data-shop]")).toHaveLength(2);
    expect(find('a[aria-label="Call Total Recon — Laurel"]').getAttribute("href")).toBe("tel:3017622195");
  });
  it("ranks only Total Recon shops through local fallback, labels approximate distances, and includes full contact in email", async () => {
    await tab("repair"); await lookup("20850");
    expect(find("[data-shop]").getAttribute("data-shop")).toBe("rockville");
    expect(find("#finder-status").textContent).toContain("approximate ZIP/city location");
    expect(find("#finder-status").textContent).toContain("straight-line estimates");
    expect(preview()).toContain("Total Recon — Rockville\n627 Southlawn Lane, Rockville, MD 20850\nPhone: (301) 762-2195");
    expect(find('[data-shop="rockville"] a[aria-label^="Directions"]').getAttribute("href")).toContain("travelmode=driving");
    await click(find('[aria-label="Copy Total Recon — Rockville contact details"]'));
    expect(clipboard).toHaveBeenCalledWith(expect.stringContaining("Contact: Sebastian & Rafael via Slack"));
  });
  it("clears stale suggestions on edits or failed searches and keeps both contacts available", async () => {
    await tab("repair"); await lookup("20724"); expect(preview()).toContain("Suggested Total Recon location:");
    await fill(input("Claimant address"), "unknown-place");
    expect(preview()).not.toContain("Suggested Total Recon location:");
    await button("Find nearest");
    expect(find("#finder-status").textContent).toContain("could not match");
    expect(container.querySelectorAll("[data-shop]")).toHaveLength(2);
    expect(container.textContent).not.toContain("Nearest estimate");
    await fill(input("Claimant address"), " "); await button("Find nearest");
    expect(find("#finder-status").textContent).toContain("before searching");
  });
  it("ignores a late geocoder response after clearing the finder", async () => {
    let callback: any;
    Object.defineProperty(window, "google", { configurable: true, value: { maps: { Geocoder: class { geocode(_: any, cb: any) { callback = cb; } } } } });
    await tab("repair"); await lookup("complete address");
    expect(find<HTMLButtonElement>('button[type="submit"]').disabled).toBe(true);
    await button("Clear");
    await act(async () => { callback([{ formatted_address: "Stale Rockville", geometry: { location: { lat: () => 39.0855, lng: () => -77.1545 } } }], "OK"); });
    expect(preview()).not.toContain("Suggested Total Recon location:");
    expect(find("#finder-status").textContent).not.toContain("Stale Rockville");
    expect(find<HTMLButtonElement>('button[type="submit"]').disabled).toBe(false);
  });
  it("falls back if geocoding throws and recovers if the API never responds", async () => {
    await tab("repair");
    Object.defineProperty(window, "google", { configurable: true, value: { maps: { Geocoder: class { geocode() { throw new Error("mock unavailable"); } } } } });
    await lookup("20724"); expect(find("[data-shop]").getAttribute("data-shop")).toBe("laurel");
    vi.useFakeTimers();
    Object.defineProperty(window, "google", { configurable: true, value: { maps: { Geocoder: class { geocode() {} } } } });
    await lookup("20850");
    await act(async () => { vi.advanceTimersByTime(10000); });
    expect(find("[data-shop]").getAttribute("data-shop")).toBe("rockville");
    expect(find<HTMLButtonElement>('button[type="submit"]').disabled).toBe(false);
  });
  it("handles successful mocked geocoding and ignores earlier searches", async () => {
    const callbacks: any[] = [];
    Object.defineProperty(window, "google", { configurable: true, value: { maps: { Geocoder: class { geocode(_: any, cb: any) { callbacks.push(cb); } } } } });
    await tab("repair"); await lookup("first address"); await lookup("second address");
    const result = (label: string, lng: number) => [{ formatted_address: label, geometry: { location: { lat: () => 39.0855, lng: () => lng } } }];
    await act(async () => { callbacks[1](result("Current Laurel", -76.873), "OK"); callbacks[0](result("Old Rockville", -77.1545), "OK"); });
    expect(find("#finder-status").textContent).toContain("Google Maps found Current Laurel");
    expect(find("[data-shop]").getAttribute("data-shop")).toBe("laurel");
  });
  it("keeps custom location/address/phone details across new searches and section navigation", async () => {
    await tab("repair"); await click(find('[aria-label="Use Total Recon — Laurel in template"]'));
    await fill(input("Claimant name"), "Jamie"); await fill(input("Claim number"), "TEST-44");
    await fill(input("Total Recon location details"), "Total Recon — Laurel\n3521 Whiskey Bottom Rd, Laurel, MD 20724\nPhone: (301) 762-2195\nAppointment: Tuesday at 10 AM");
    await lookup("20850");
    expect(preview()).toContain("Total Recon location details:");
    expect(preview()).toContain("Appointment: Tuesday at 10 AM");
    expect(preview()).not.toContain("Suggested Total Recon location:");
    await tab("directory"); await tab("repair");
    expect(input("Claim number").value).toBe("TEST-44"); expect(preview()).toContain("Hello Jamie,");
    await button("Clear template");
    expect(preview()).toContain("[Claimant Name]"); expect(preview()).toContain("Suggested Total Recon location:");
  });
  it("preserves all three contact contexts without inventing acceptance of liability", async () => {
    await tab("repair"); await fill(input("Vehicle"), "2022 Tesla Model 3");
    expect(preview()).toContain("As discussed, Total Recon is a Maryland repair option");
    expect(preview()).toContain("If you would like us to make a referral");
    await fill(input("Total Recon message context"), "referral");
    expect(preview()).toContain("We have referred your 2022 Tesla Model 3");
    expect(preview()).toContain("Total Recon will reach out within 24–48 hours");
    await fill(input("Total Recon message context"), "voicemail");
    expect(preview()).toContain("We tried to reach you and left a voicemail");
    expect(preview()).toContain("Once referred, their team will reach out within 24–48 hours");
    expect(preview()).toContain("(855) 906-5949 | claims@drivewhip.com");
    expect(preview()).not.toContain("accepted liability");
  });
  it("keeps rental coverage verification conditional and resets verification when rental is cleared", async () => {
    await tab("repair");
    const checkboxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes[1].disabled).toBe(true);
    await click(checkboxes[0]);
    expect(preview()).toContain("You told us that you need a rental");
    expect(preview()).toContain("will need confirmation");
    await click(checkboxes[1]); expect(preview()).toContain("We confirmed comprehensive and collision coverage on the dec page");
    await click(checkboxes[0]); expect(checkboxes[1].checked).toBe(false); expect(checkboxes[1].disabled).toBe(true);
    expect(preview()).not.toContain("We confirmed");
  });
  it("copies the exact preview, resets stale success on edits, and recovers from blocked clipboard access", async () => {
    await tab("repair"); await button("Copy message"); expect(clipboard).toHaveBeenLastCalledWith(preview());
    await fill(input("Claimant name"), "Edited name");
    expect([...container.querySelectorAll("button")].some(node => node.textContent === "Copy message")).toBe(true);
    clipboard.mockRejectedValueOnce(new Error("mock denied")); await button("Copy message");
    expect(fixture.error).toHaveBeenCalledWith(expect.stringContaining("Select the email preview"));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    await click(find('[aria-label="Copy Total Recon — Laurel address"]'));
    expect(fixture.error).toHaveBeenLastCalledWith(expect.stringContaining("copy it manually"));
  });
});
