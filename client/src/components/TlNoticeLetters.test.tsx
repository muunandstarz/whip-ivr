// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ pdf: vi.fn(), append: vi.fn(), download: vi.fn(), draft: vi.fn(), copy: vi.fn(), toast: vi.fn(), viewer: null as any, autoRender: true }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: { name: "Sample Handler" } }) }));
vi.mock("@/lib/tlNoticePdf", () => ({ createTlNoticePdf: mocks.pdf, appendTlNoticeAttachments: mocks.append }));
vi.mock("@/lib/receiptBrowser", () => ({ downloadReceipt: mocks.download }));
vi.mock("sonner", () => ({ toast: { success: mocks.toast } }));
vi.mock("@/components/DocgenPdfPreview", () => ({ default: (props: any) => {
  mocks.viewer = props;
  React.useEffect(() => { if (mocks.autoRender) props.onFirstPageRendered?.(); }, [props.src]);
  return React.createElement("section", { "data-docgen-pdf-preview": "", "aria-label": props.title });
} }));
import TlNoticeLetters from "./TlNoticeLetters";
import { emptyTlNoticeDraft, buildTlNoticeText, type TlNoticeDraft } from "@shared/tlNoticeLetters";
const complete: TlNoticeDraft = { ...emptyTlNoticeDraft("Sample Handler", new Date(2026, 11, 14)), state: "MD", claimantType: "third-party", claimantName: "Sample Claimant", mailingAddress: "100 Example St\nRockville, MD 20850", claimNumber: "TST-12345-678901-234567", memberName: "Sample Member", dateOfLoss: "2026-12-01", vehicleYear: "2024", vehicleMake: "Toyota", vehicleModel: "Corolla", vin: "1HGBH41JXMN109186", valuationIncluded: false };
let root: Root, container: HTMLDivElement;
const button = (name: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(element => element.textContent === name)!;
const review = () => Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(element => element.parentElement?.textContent?.includes("I reviewed"))!;
async function click(element: HTMLElement) { await act(async () => { element.click(); }); }
async function change(id: string, value: string) {
  await act(async () => {
    const element = container.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`#tl-notice-${id}`)!;
    const prototype = element.tagName === "SELECT" ? HTMLSelectElement.prototype : element.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
}
async function mount(fields: unknown = complete, key = "one", extra = {}) {
  await act(async () => { root.render(React.createElement(TlNoticeLetters, { key, initialDraft: { tlNoticeDraft: fields, ...extra }, onDraftChange: mocks.draft, logoBase64: "real-logo-prop" })); });
}
async function upload(kind: "valuation" | "illinois", name = "enclosure.pdf", bytes = "%PDF-1.7 synthetic enclosure", options: { size?: number; type?: string; promise?: Promise<ArrayBuffer> } = {}) {
  const file = { name, size: options.size ?? bytes.length, type: options.type ?? "application/pdf", arrayBuffer: () => options.promise ?? Promise.resolve(new TextEncoder().encode(bytes).buffer) };
  await act(async () => {
    const input = container.querySelector<HTMLInputElement>(`#tl-notice-${kind}`)!;
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
beforeEach(() => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const mock of [mocks.pdf, mocks.append, mocks.download, mocks.draft, mocks.copy, mocks.toast]) mock.mockReset();
  mocks.viewer = null; mocks.autoRender = true;
  mocks.pdf.mockReturnValue(new Uint8Array([1, 2, 3])); mocks.append.mockResolvedValue(new Uint8Array([4, 5, 6]));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:tl-notice-one");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: mocks.copy.mockResolvedValue(undefined) } });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => { root.unmount(); }); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Claims TL Notice Letters form", () => {
  it("starts with blank identities, nine states and the authenticated editable handler name", async () => {
    await mount({});
    expect(container.querySelector<HTMLInputElement>("#tl-notice-claimantName")!.value).toBe("");
    expect(container.querySelector<HTMLSelectElement>("#tl-notice-state")!.value).toBe("");
    expect(container.querySelectorAll("#tl-notice-state option")).toHaveLength(10);
    expect(container.querySelector<HTMLInputElement>("#tl-notice-handlerName")!.value).toBe("Sample Handler");
    expect(container.querySelector("pre")!.textContent).toContain("[Claimant name]");
  });
  it("shows the actual state notes internally and copies recipient-only source text", async () => {
    await mount(); await click(button("Copy text"));
    expect(container.querySelector('[aria-label="Handler notes — internal only"]')!.textContent).toContain("COMAR 31.15.12.05");
    expect(mocks.copy).toHaveBeenCalledWith(buildTlNoticeText(complete));
    expect(mocks.copy.mock.calls[0][0]).not.toMatch(/HANDLER NOTES|COMAR|· Internal/);
    await change("state", "FL"); expect(container.querySelector('[aria-label="Handler notes — internal only"]')!.textContent).toContain("Verify the 2026 amendment bill (SB 1268)");
  });
  it("blocks incomplete PDFs and missing actual valuations restored as selected", async () => {
    await mount({ ...complete, valuationIncluded: true }); await click(button("Preview PDF"));
    expect(mocks.pdf).not.toHaveBeenCalled(); expect(container.querySelector('[role="alert"]')!.textContent).toContain("Attach the CCC valuation");
    await change("claimantName", ""); await click(button("Preview PDF"));
    expect(mocks.pdf).not.toHaveBeenCalled(); expect(button("Download notice PDF").disabled).toBe(true);
  });
  it("uses the supplied logo and downloads only the exact rendered, reviewed PDF", async () => {
    await mount(); await click(button("Preview PDF"));
    expect(mocks.pdf).toHaveBeenCalledWith(complete, "real-logo-prop");
    expect(mocks.append).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), []);
    expect(mocks.viewer.allowDownload).toBe(false); expect(button("Download notice PDF").disabled).toBe(true);
    await click(review()); await click(button("Download notice PDF"));
    expect(mocks.download).toHaveBeenCalledWith("blob:tl-notice-one", "Whip_TLNotice_MD_TST-12345-678901-234567_2026-12-14.pdf");
  });
  it("requires successful current PDF rendering and revokes review on a render failure", async () => {
    mocks.autoRender = false; await mount(); await click(button("Preview PDF"));
    expect(review().disabled).toBe(true);
    await act(async () => { mocks.viewer.onFirstPageRendered(); }); await click(review());
    expect(button("Download notice PDF").disabled).toBe(false);
    await act(async () => { mocks.viewer.onPreviewError(); });
    expect(review().checked).toBe(false); expect(button("Download notice PDF").disabled).toBe(true);
  });
  it("retires an old PDF immediately on field changes and ignores retired viewer callbacks", async () => {
    await mount(); await click(button("Preview PDF")); await click(review()); const old = mocks.viewer;
    await change("claimantName", "Updated Claimant");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:tl-notice-one"); expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    await act(async () => { old.onFirstPageRendered(); }); expect(button("Download notice PDF").disabled).toBe(true);
  });
  it("persists only whitelisted scalar choices, never file bytes or object URLs", async () => {
    await mount({ ...complete, valuationIncluded: true }, "one", { otherDraft: "unrelated" }); await upload("valuation"); await click(button("Preview PDF"));
    const data = mocks.draft.mock.calls.at(-1)![0]; expect(Object.keys(data)).toEqual(["tlNoticeDraft"]);
    expect(data.tlNoticeDraft).toEqual({ ...complete, valuationIncluded: true }); expect(JSON.stringify(data)).not.toMatch(/blob:|synthetic enclosure|unrelated|bytes/);
  });
  it("requires reattachment after keyed draft load or clear and revokes the old URL", async () => {
    await mount({ ...complete, valuationIncluded: true }); await upload("valuation"); await click(button("Preview PDF"));
    await mount({ ...complete, valuationIncluded: true }, "loaded");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:tl-notice-one"); expect(container.textContent).not.toContain("enclosure.pdf");
    await click(button("Preview PDF")); expect(mocks.pdf).toHaveBeenCalledTimes(1);
    await mount({}, "clear"); expect(container.querySelector<HTMLInputElement>("#tl-notice-claimantName")!.value).toBe("");
  });
  it("switches Maryland valuation text and rights together, then includes the actual chosen PDF", async () => {
    await mount(); expect(container.querySelector("pre")!.textContent).not.toContain("within 7 business days");
    const valuationCheck = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!; await click(valuationCheck);
    expect(container.querySelector("pre")!.textContent).toContain("within 7 business days"); await upload("valuation"); await click(button("Preview PDF"));
    expect(mocks.append.mock.calls[0][1]).toHaveLength(1);
  });
  it("requires a real Illinois first-party rights PDF and never carries it into third-party output", async () => {
    await mount({ ...complete, state: "IL", claimantType: "first-party" }); await click(button("Preview PDF")); expect(mocks.pdf).not.toHaveBeenCalled();
    await upload("illinois", "exhibit-a.pdf"); expect(container.querySelector("pre")!.textContent).toContain("It explains your rights.");
    await click(button("Preview PDF")); expect(mocks.append.mock.calls[0][1]).toHaveLength(1);
    await change("claimantType", "third-party"); expect(container.querySelector("pre")!.textContent).not.toContain("It explains your rights.");
    await click(button("Preview PDF")); expect(mocks.append.mock.calls[1][1]).toHaveLength(0);
  });
  it("combines actual valuation then Illinois notice in explicit source order", async () => {
    await mount({ ...complete, state: "IL", claimantType: "first-party", valuationIncluded: true });
    await upload("valuation", "ccc.pdf", "%PDF-1.7 CCC"); await upload("illinois", "rights.pdf", "%PDF-1.7 RIGHTS"); await click(button("Preview PDF"));
    const selected = mocks.append.mock.calls[0][1] as Uint8Array[];
    expect(selected.map(value => new TextDecoder().decode(value))).toEqual(["%PDF-1.7 CCC", "%PDF-1.7 RIGHTS"]);
    await click(container.querySelector<HTMLButtonElement>('button[aria-label="Remove Illinois Total Loss Automobile Claims PDF"]')!);
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull(); expect(button("Download notice PDF").disabled).toBe(true);
  });
  it("shows Pennsylvania date/amount fields and blocks invalid precision or absent report", async () => {
    await mount({ ...complete, state: "PA", valuationIncluded: true, appraisalDate: "2026-12-10", salvageValue: "250.05", towingStorageCharges: "none" });
    expect(container.querySelector("#tl-notice-appraisalDate")).not.toBeNull(); expect(container.querySelector("pre")!.textContent).toContain("$250.05 and towing and storage charges are none");
    await click(button("Preview PDF")); expect(mocks.pdf).not.toHaveBeenCalled();
    await upload("valuation"); await click(button("Preview PDF")); expect(mocks.pdf).toHaveBeenCalledTimes(1);
    await change("salvageValue", "250.001"); await click(button("Preview PDF")); expect(mocks.pdf).toHaveBeenCalledTimes(1);
  });
  it("keeps the retained rights enclosure and loading state locked while a valuation is being read", async () => {
    let resolve!: (value: ArrayBuffer) => void;
    const pending = new Promise<ArrayBuffer>(done => { resolve = done; });
    await mount({ ...complete, state: "IL", claimantType: "first-party", valuationIncluded: true });
    await upload("illinois", "rights.pdf");
    await upload("valuation", "ccc.pdf", "%PDF-1.7 CCC", { promise: pending });
    const remove = container.querySelector<HTMLButtonElement>('button[aria-label="Remove Illinois Total Loss Automobile Claims PDF"]')!;
    expect(remove.disabled).toBe(true); await click(remove);
    expect(container.textContent).toContain("rights.pdf"); expect(container.querySelector('[role="status"]')!.textContent).toContain("Reading selected enclosure");
    expect(button("Preview PDF").disabled).toBe(true);
    await act(async () => { resolve(new TextEncoder().encode("%PDF-1.7 CCC").buffer); });
    expect(remove.disabled).toBe(false); expect(container.querySelector('[role="status"]')).toBeNull();
    await click(button("Preview PDF")); expect(mocks.append.mock.calls[0][1]).toHaveLength(2);
  });
  it("discards a pending file read after keyed draft replacement without blocking the new draft", async () => {
    let resolve!: (value: ArrayBuffer) => void;
    const pending = new Promise<ArrayBuffer>(done => { resolve = done; });
    await mount({ ...complete, valuationIncluded: true });
    await upload("valuation", "retired.pdf", "%PDF-1.7 OLD", { promise: pending });
    await mount({ ...complete, claimantName: "New Claimant", valuationIncluded: true }, "replacement");
    await upload("valuation", "current.pdf", "%PDF-1.7 CURRENT");
    await act(async () => { resolve(new TextEncoder().encode("%PDF-1.7 OLD").buffer); });
    expect(container.textContent).not.toContain("retired.pdf"); expect(container.textContent).toContain("current.pdf");
    expect(container.querySelector<HTMLInputElement>("#tl-notice-claimantName")!.value).toBe("New Claimant");
    await click(button("Preview PDF"));
    expect(new TextDecoder().decode(mocks.append.mock.calls[0][1][0])).toBe("%PDF-1.7 CURRENT");
  });
  it.each([["bad.docx", "%PDF-1.7", {}, "Choose a PDF"], ["bad.pdf", "not a PDF", {}, "not a PDF"], ["big.pdf", "%PDF-1.7", { size: 20 * 1024 * 1024 + 1 }, "20 MB"], ["empty.pdf", "", { size: 0 }, "nonempty"]])("rejects unsafe or oversized file selection %s without generating", async (name, bytes, options, message) => {
    await mount({ ...complete, valuationIncluded: true }); await upload("valuation", name as string, bytes as string, options as any);
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(message); expect(mocks.pdf).not.toHaveBeenCalled();
  });
  it("keeps fields and offers a clean retry when PDF combination fails", async () => {
    mocks.append.mockRejectedValueOnce(new Error("Enclosure is encrypted")); await mount(); await click(button("Preview PDF"));
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("encrypted"); expect(button("Download notice PDF").disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>("#tl-notice-claimantName")!.value).toBe(complete.claimantName);
    await click(button("Preview PDF")); expect(container.querySelector("[data-docgen-pdf-preview]")).not.toBeNull();
  });
  it("single-flights generation and discards a completion made stale by a field edit", async () => {
    let resolve!: (value: Uint8Array) => void; mocks.append.mockReturnValueOnce(new Promise<Uint8Array>(done => { resolve = done; }));
    await mount(); await click(button("Preview PDF")); await click(button("Preview PDF")); expect(mocks.pdf).toHaveBeenCalledTimes(1);
    await change("memberName", "Updated Member"); await act(async () => { resolve(new Uint8Array([7])); });
    expect(URL.createObjectURL).not.toHaveBeenCalled(); expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    await click(button("Preview PDF")); expect(mocks.pdf).toHaveBeenCalledTimes(2);
  });
  it("never publishes async generation after unmount", async () => {
    let resolve!: (value: Uint8Array) => void; mocks.append.mockReturnValueOnce(new Promise<Uint8Array>(done => { resolve = done; }));
    await mount(); await click(button("Preview PDF"));
    await act(async () => { root.render(React.createElement("p", null, "Other tab")); });
    await act(async () => { resolve(new Uint8Array([9])); });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});
