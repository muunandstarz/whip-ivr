// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ viewer: null as null | { src: string; allowDownload: boolean; onFirstPageRendered: () => void; onPreviewError: () => void }, download: vi.fn(), pdf: vi.fn() }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@/components/DocgenPdfPreview", () => ({ default: (props: NonNullable<typeof mocks.viewer>) => { mocks.viewer = props; return <div data-pdf={props.src} />; } }));
vi.mock("@/lib/pdSopLetterPdf", () => ({ createPdSopLetterPdf: (...args: unknown[]) => mocks.pdf(...args) }));
vi.mock("@/lib/receiptBrowser", () => ({ downloadReceipt: (...args: unknown[]) => mocks.download(...args) }));
import PdSopLetterPreview from "./PdSopLetterPreview";
let root: Root; let container: HTMLDivElement; let sequence = 0;
beforeEach(() => { vi.clearAllMocks(); mocks.viewer = null; mocks.pdf.mockReturnValue(new Uint8Array([37, 80, 68, 70])); Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => `blob:synthetic-${++sequence}`) }); Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() }); });
afterEach(async () => { if (root) await act(async () => root.unmount()); container?.remove(); });
async function render(text = "Current letter", disabled = false) { if (!container) { container = document.createElement("div"); document.body.append(container); root = createRoot(container); } await act(async () => root.render(<PdSopLetterPreview text={text} filename="Whip-Letter.pdf" disabled={disabled} logoBase64="official-logo" />)); }
function button(text: string) { return Array.from(container.querySelectorAll("button")).find(value => value.textContent === text)!; }
async function click(element: HTMLElement) { await act(async () => element.click()); }
async function review() { await act(async () => mocks.viewer!.onFirstPageRendered()); await click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!); }
describe("current-source SOP PDF preview", () => {
  beforeEach(() => { container = undefined as unknown as HTMLDivElement; });
  it("requires actual PDF rendering plus explicit review before downloading the same bytes", async () => {
    await render(); expect(button("Download reviewed letter").disabled).toBe(true);
    await click(button("Preview letter PDF")); expect(mocks.pdf).toHaveBeenCalledWith("Current letter", "official-logo");
    expect(mocks.viewer!.allowDownload).toBe(false);
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(true);
    await review(); expect(button("Download reviewed letter").disabled).toBe(false);
    await click(button("Download reviewed letter")); expect(mocks.download).toHaveBeenCalledWith(mocks.viewer!.src, "Whip-Letter.pdf");
  });
  it("revokes an old PDF and review immediately on letter edits", async () => {
    await render(); await click(button("Preview letter PDF")); await review(); const old = mocks.viewer!;
    await render("Edited claim details"); expect(container.querySelector("[data-pdf]")).toBeNull(); expect(button("Download reviewed letter").disabled).toBe(true); expect(URL.revokeObjectURL).toHaveBeenCalledWith(old.src);
    await act(async () => old.onFirstPageRendered()); expect(button("Download reviewed letter").disabled).toBe(true);
  });
  it("retired renderer callbacks cannot unlock or reset a replacement PDF", async () => {
    await render(); await click(button("Preview letter PDF")); const old = mocks.viewer!;
    await render("New reviewed letter"); await click(button("Preview letter PDF")); await review();
    await act(async () => { old.onFirstPageRendered(); old.onPreviewError(); }); expect(button("Download reviewed letter").disabled).toBe(false);
  });
  it("current renderer errors retire review without losing typed letter text", async () => {
    await render(); await click(button("Preview letter PDF")); await review(); await act(async () => mocks.viewer!.onPreviewError());
    expect(button("Download reviewed letter").disabled).toBe(true); await click(button("Show text")); expect(container.querySelector("pre")!.textContent).toBe("Current letter");
  });
  it("incomplete or unreviewed form details cannot generate or download", async () => {
    await render("Incomplete", true); expect(button("Preview letter PDF").disabled).toBe(true); expect(button("Copy letter text").disabled).toBe(true); expect(button("Download reviewed letter").disabled).toBe(true); expect(mocks.pdf).not.toHaveBeenCalled();
  });
  it("generation failures preserve input and expose a useful error", async () => {
    await render(); mocks.pdf.mockImplementation(() => { throw new Error("PDF exceeds five pages"); }); await click(button("Preview letter PDF")); expect(container.querySelector('[role="alert"]')!.textContent).toContain("exceeds five pages"); expect(container.querySelector("pre")!.textContent).toBe("Current letter"); expect(mocks.download).not.toHaveBeenCalled();
  });
  it("same-source presentation rerenders retain the reviewed PDF", async () => {
    await render(); await click(button("Preview letter PDF")); await review(); const source = mocks.viewer!.src; await render(); expect(mocks.viewer!.src).toBe(source); expect(button("Download reviewed letter").disabled).toBe(false);
  });
});
