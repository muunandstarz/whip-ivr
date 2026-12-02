// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import baseline from "./MarketsAndPolicy.totalRecon.email-baseline.json";
import { isTotalReconResourceRoute, selectTotalReconLocation, totalReconLocationText } from "./MarketsAndPolicy.helpers";
import { TOTAL_RECON_PITCH, TOTAL_RECON_SHOPS } from "@/lib/totalRecon";

const fixture = vi.hoisted(() => ({ location: "/kb/total-recon", success: vi.fn(), error: vi.fn(), mapAttempts: 0, mapReady: null as ((map: any) => void) | null }));
vi.mock("wouter", () => ({ useLocation: () => [fixture.location, vi.fn()], Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => React.createElement("div", { "data-whip-layout": true }, children) }));
vi.mock("@/components/Map", () => ({ MapView: ({ onMapReady }: any) => {
  fixture.mapReady = onMapReady;
  return React.createElement("div", { "data-mocked-map": true }, React.createElement("p", { role: "status" }, "Map unavailable. Mock only."), React.createElement("button", { onClick: () => { fixture.mapAttempts++; } }, "Retry map"));
} }));
vi.mock("sonner", () => ({ toast: { success: fixture.success, error: fixture.error } }));
import MarketsAndPolicy from "./MarketsAndPolicy";

let root: Root;
let container: HTMLDivElement;
let clipboard: ReturnType<typeof vi.fn>;
const find = <T extends Element = HTMLElement>(selector: string): T => {
  const node = container.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
};
const field = (label: string) => find<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[aria-label="${label}"]`);
const preview = () => field("Total Recon claimant email preview").value;
async function click(node: Element) { await act(async () => { node.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); }
async function button(label: string) {
  const node = [...container.querySelectorAll("button")].find(node => node.textContent?.trim() === label);
  if (!node) throw new Error(`Missing button ${label}`);
  await click(node);
}
async function fill(node: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const proto = node instanceof HTMLSelectElement ? HTMLSelectElement.prototype : node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(node, value);
    node.dispatchEvent(new Event(node instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
async function rerender() { await act(async () => { root.render(React.createElement(MarketsAndPolicy)); }); }
async function lookup(value: string) { await fill(field("Claimant address"), value); await button("Find nearest"); }

beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.location = "/kb/total-recon";
  fixture.success.mockClear(); fixture.error.mockClear(); fixture.mapAttempts = 0;
  Object.defineProperty(window, "google", { configurable: true, value: undefined });
  clipboard = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: clipboard } });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  await rerender();
});
afterEach(async () => { await act(async () => { root.unmount(); }); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Total Recon exact approved-email preservation", () => {
  const source = readFileSync(resolve(__dirname, "MarketsAndPolicy.tsx"), "utf8");
  const emailBlock = source.slice(source.indexOf("  const totalReconLocation ="), source.indexOf("\n\n  const selectedShop ="));
  // Trusted local source only; this executes the unchanged pure template expressions, not React or APIs.
  const generate = new Function("emailForm", "nearestShop", "origin", emailBlock + "\nreturn claimantEmail;");
  it("keeps exactly 96 frozen synthetic checkpoint cases with all contact and rental contexts", () => {
    expect(baseline.checkpoint).toBe("25e8f5ddd74ff07d630a77e40275a2f47c77c111");
    expect(baseline.cases).toHaveLength(96);
    expect(new Set(baseline.cases.map(row => row.id)).size).toBe(96);
    expect(new Set(baseline.cases.map(row => row.emailForm.messageContext)).size).toBe(3);
    expect(new Set(baseline.cases.map(row => `${row.emailForm.rentalNeeded}:${row.emailForm.coverageConfirmedOnDecPage}`)).size).toBe(3);
  });
  for (const row of baseline.cases) it(`preserves every byte: ${row.id}`, () => {
    expect(generate(row.emailForm, row.nearestShop, row.origin)).toBe(row.expected);
  });
  it("renders and copies the unchanged default approved message", async () => {
    const row = baseline.cases.find(row => row.id === "discussion-0-0")!;
    expect(preview()).toBe(row.expected);
    await button("Copy message");
    expect(clipboard).toHaveBeenLastCalledWith(row.expected);
  });
});

describe("Total Recon efficient, recoverable workflow", () => {
  it("normalizes retained direct deep links without broad route matching", () => {
    for (const path of ["/kb/total-recon", "/kb/total-recon/", "/kb/total-recon?entry=reference", "/kb/total-recon/#finder"]) expect(isTotalReconResourceRoute(path)).toBe(true);
    for (const path of ["/kb/markets-policy", "/kb/total-recon-extra", "/kb/total-recon/other"]) expect(isTotalReconResourceRoute(path)).toBe(false);
    expect(find("h1").textContent).toBe("Total Recon Repairs");
    expect(find("#market-tab-repair").getAttribute("aria-selected")).toBe("true");
    expect(container.querySelectorAll("[data-whip-layout]")).toHaveLength(1);
  });
  it("does not reset a chosen section or draft on unrelated rerenders or equivalent URL suffix changes", async () => {
    await fill(field("Claim number"), "SYN-KEEP");
    await click(find("#market-tab-coverage"));
    await rerender();
    fixture.location = "/kb/total-recon/?entry=reference";
    await rerender();
    expect(find("#market-tab-coverage").getAttribute("aria-selected")).toBe("true");
    await click(find("#market-tab-repair"));
    expect(field("Claim number").value).toBe("SYN-KEEP");
  });
  it("re-enters the direct resource when navigation genuinely changes from the directory", async () => {
    fixture.location = "/kb/markets-policy"; await rerender();
    await click(find("#market-tab-glossary"));
    fixture.location = "/kb/total-recon"; await rerender();
    expect(find("#market-tab-repair").getAttribute("aria-selected")).toBe("true");
  });
  it("preserves exact appointment notes when switching a recognized location", async () => {
    await click(find('[aria-label="Use Total Recon — Laurel in template"]'));
    const notes = "\nAppointment: synthetic Tuesday 10 AM\nVIN: verify in file";
    await fill(field("Total Recon location details"), totalReconLocationText(TOTAL_RECON_SHOPS[0]) + notes);
    await click(find('[aria-label="Use Total Recon — Rockville in template"]'));
    expect(field("Total Recon location details").value).toBe(totalReconLocationText(TOTAL_RECON_SHOPS[1]) + notes);
    expect(find('[aria-label="Use Total Recon — Rockville in template"]').getAttribute("aria-pressed")).toBe("true");
    expect(preview()).toContain(notes);
    expect(selectTotalReconLocation("Unrecognized custom location", TOTAL_RECON_SHOPS[0])).toBeNull();
  });
  it("never silently overwrites unrecognized custom details and supports both explicit choices", async () => {
    await fill(field("Total Recon location details"), "Synthetic custom notes; do not discard");
    await click(find('[aria-label="Use Total Recon — Laurel in template"]'));
    expect(field("Total Recon location details").value).toBe("Synthetic custom notes; do not discard");
    expect(find('[aria-label="Review location replacement"]').textContent).toContain("have not been changed");
    expect(document.activeElement).toBe(find('[aria-label="Review location replacement"]'));
    await button("Keep my details");
    expect(document.activeElement).toBe(field("Total Recon location details"));
    await click(find('[aria-label="Use Total Recon — Laurel in template"]'));
    await button("Replace location details");
    expect(field("Total Recon location details").value).toBe(totalReconLocationText(TOTAL_RECON_SHOPS[0]));
  });
  it("returns to the finder suggestion without retyping or clearing the rest of the draft", async () => {
    await lookup("20850");
    await fill(field("Claim number"), "SYN-KEEP");
    await click(find('[aria-label="Use Total Recon — Laurel in template"]'));
    expect(preview()).toContain("Total Recon location details:");
    await button("Use finder suggestion instead");
    expect(field("Claim number").value).toBe("SYN-KEEP");
    expect(preview()).toContain("Suggested Total Recon location:\n\nTotal Recon — Rockville");
    expect(document.activeElement).toBe(field("Total Recon location details"));
  });
  it("copies the approved claimant pitch exactly and makes a blocked contact selectable", async () => {
    await button("Copy pitch");
    expect(clipboard).toHaveBeenLastCalledWith(TOTAL_RECON_PITCH);
    clipboard.mockRejectedValueOnce(new Error("Mock permission denied"));
    await click(find('[aria-label="Copy Total Recon — Laurel contact details"]'));
    const manual = field("Manual copy: Copy Total Recon — Laurel contact details") as HTMLTextAreaElement;
    expect(manual.value).toBe(`${TOTAL_RECON_SHOPS[0].name}\n${TOTAL_RECON_SHOPS[0].address}\nPhone: ${TOTAL_RECON_SHOPS[0].phone}\n${TOTAL_RECON_SHOPS[0].hours}\nContact: ${TOTAL_RECON_SHOPS[0].contact}`);
    expect(document.activeElement).toBe(manual);
    expect(manual.selectionEnd).toBe(manual.value.length);
    await click(find('[aria-label="Copy Total Recon — Laurel contact details"]'));
    expect(container.querySelector('[aria-label="Manual copy: Copy Total Recon — Laurel contact details"]')).toBeNull();
  });
  it("selects the existing email preview on clipboard failure, retaining retry and manual keyboard controls", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    await button("Copy message");
    const email = field("Total Recon claimant email preview") as HTMLTextAreaElement;
    expect(document.activeElement).toBe(email);
    expect(email.selectionStart).toBe(0); expect(email.selectionEnd).toBe(email.value.length);
    await button("Select message text");
    expect(email.selectionEnd).toBe(email.value.length);
    expect(container.querySelector('[aria-label="Manual copy: Copy Total Recon claimant message"]')).toBeNull();
    expect(container.textContent).toContain("Clipboard unavailable");
  });
  it("ignores stale clipboard success after the message is edited", async () => {
    let finish!: () => void;
    clipboard.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    await button("Copy message");
    expect(find<HTMLButtonElement>('[aria-label="Copy Total Recon claimant message"]').disabled).toBe(true);
    await fill(field("Claimant name"), "Synthetic newer draft");
    await act(async () => { finish(); });
    expect(find('[aria-label="Copy Total Recon claimant message"]').textContent).toBe("Copy message");
    expect(fixture.success).not.toHaveBeenCalled();
  });
  it("recovers from a clipboard permission request that never resolves", async () => {
    vi.useFakeTimers();
    clipboard.mockImplementationOnce(() => new Promise<void>(() => {}));
    await button("Copy message");
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(find<HTMLButtonElement>('[aria-label="Copy Total Recon claimant message"]').disabled).toBe(false);
    expect(document.activeElement).toBe(field("Total Recon claimant email preview"));
    expect(container.textContent).toContain("Clipboard unavailable");
    await button("Copy message");
    expect(clipboard).toHaveBeenLastCalledWith(preview());
    expect(find('[aria-label="Copy Total Recon claimant message"]').textContent).toBe("Copied");
  });
  it("shows retry after an unmatched lookup and supports a later successful mocked response", async () => {
    await lookup("Synthetic unknown location");
    expect(find("#finder-status").textContent).toContain("could not match");
    expect(container.querySelectorAll("[data-shop]")).toHaveLength(2);
    let response: any;
    Object.defineProperty(window, "google", { configurable: true, value: { maps: { Geocoder: class { geocode(_: any, callback: any) { response = callback; } } } } });
    await button("Retry address lookup");
    expect(find<HTMLButtonElement>('button[type="submit"]').disabled).toBe(true);
    await act(async () => { response([{ formatted_address: "Synthetic resolved location", geometry: { location: { lat: () => 39.0855, lng: () => -77.1545 } } }], "OK"); });
    expect(find("#finder-status").textContent).toContain("Synthetic resolved location");
    expect(find("[data-shop]").getAttribute("data-shop")).toBe("rockville");
    expect([...container.querySelectorAll("button")].some(node => node.textContent === "Retry address lookup")).toBe(false);
  });
  it("times out to approximate local fallback and ignores a late response after fallback completes", async () => {
    vi.useFakeTimers();
    let response: any;
    Object.defineProperty(window, "google", { configurable: true, value: { maps: { Geocoder: class { geocode(_: any, callback: any) { response = callback; } } } } });
    await lookup("20724");
    await act(async () => { vi.advanceTimersByTime(10000); });
    expect(find("#finder-status").textContent).toContain("approximate ZIP/city");
    const oldPreview = preview();
    await act(async () => { response([{ formatted_address: "Synthetic stale result", geometry: { location: { lat: () => 39.0855, lng: () => -77.1545 } } }], "OK"); });
    expect(preview()).toBe(oldPreview);
    await button("Retry address lookup");
    await button("Clear");
    await act(async () => { response([], "ZERO_RESULTS"); });
    expect(preview()).not.toContain("Suggested Total Recon location:");
  });
  it("leaves the shared map retry reachable without a competing Total Recon overlay", async () => {
    const retry = [...container.querySelectorAll("button")].find(node => node.textContent === "Retry map")!;
    expect(retry).toBeTruthy();
    await click(retry); expect(fixture.mapAttempts).toBe(1);
    const source = readFileSync(resolve(__dirname, "MarketsAndPolicy.tsx"), "utf8");
    expect(source).not.toContain("Interactive map not ready");
    expect(container.textContent).toContain("available without the map");
  });
  it("does not let a map marker failure interrupt text recommendations or lookup completion", async () => {
    Object.defineProperty(window, "google", { configurable: true, value: { maps: {
      marker: { AdvancedMarkerElement: class { constructor() { throw new Error("Synthetic marker unavailable"); } } },
      LatLngBounds: class { extend() {} },
      Geocoder: class { geocode(_: any, response: any) { response([{ formatted_address: "Synthetic map-independent location", geometry: { location: { lat: () => 39.0855, lng: () => -77.1545 } } }], "OK"); } },
    } } });
    await act(async () => { fixture.mapReady!({ fitBounds: vi.fn() }); });
    await lookup("Synthetic address");
    expect(find("#finder-status").textContent).toContain("Synthetic map-independent location");
    expect(find("[data-shop]").getAttribute("data-shop")).toBe("rockville");
    expect(find<HTMLButtonElement>('button[type="submit"]').disabled).toBe(false);
    expect(preview()).toContain("Phone: (301) 762-2195");
  });
  it("keeps readiness honest and conditional without blocking approved template defaults", async () => {
    expect(find("#total-recon-readiness").textContent).toContain("not a referral or appointment confirmation");
    await fill(field("Total Recon message context"), "referral");
    expect(find("#total-recon-readiness").textContent).toContain("use only if the referral is documented");
    const rental = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    await click(rental[0]);
    expect(find("#total-recon-readiness").textContent).toContain("still needs verification");
    await click(rental[1]);
    expect(find("#total-recon-readiness").textContent).toContain("verify the dec page and rental availability");
    await click(rental[0]); expect(rental[1].checked).toBe(false); expect(rental[1].disabled).toBe(true);
    expect(find<HTMLButtonElement>('[aria-label="Copy Total Recon claimant message"]').disabled).toBe(false);
  });
});
