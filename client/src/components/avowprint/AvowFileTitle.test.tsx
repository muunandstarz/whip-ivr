// @vitest-environment happy-dom
import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyAttachments, initialTLDraft, type AvowDocument } from "@shared/avowprint";
import { TL_DEFAULT_FILE_TITLE } from "@shared/avowprintFileTitle";
import type { useAvowDocument } from "./useAvowDocument";

// All documents are synthetic. No database, source files, real mail or network.
const mocks = vi.hoisted(() => ({
  data: null as AvowDocument | null,
  latest: null as ReturnType<typeof useAvowDocument> | null,
  save: vi.fn(), generate: vi.fn(), send: vi.fn(), fetch: vi.fn(),
  refetch: vi.fn(), invalidate: vi.fn(),
}));
vi.mock("@/lib/trpc", () => ({ trpc: {
  avowprint: {
    get: { useQuery: () => ({ data: mocks.data, isSuccess: true, isFetchedAfterMount: true, error: null, refetch: mocks.refetch }) },
    save: { useMutation: () => ({ mutateAsync: mocks.save }) },
    generate: { useMutation: () => ({ mutateAsync: mocks.generate }) },
    deleteDraft: { useMutation: () => ({ mutateAsync: vi.fn() }) },
  },
  avowprintSigning: {
    readiness: { useQuery: () => ({ data: { enabled: false, sealReady: false, senderReady: false, reasons: [] }, isLoading: false, refetch: vi.fn() }) },
    initializeSeal: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    send: { useMutation: () => ({ mutateAsync: mocks.send }) },
    requests: { useQuery: () => ({ data: [], isFetchedAfterMount: true, isFetching: false, error: null, refetch: vi.fn() }) },
  },
  useUtils: () => ({ avowprint: { list: { invalidate: mocks.invalidate } }, avowprintSigning: { requests: { invalidate: mocks.invalidate } } }),
} }));
vi.mock("./useAvowDocument", async importOriginal => {
  const original = await importOriginal<typeof import("./useAvowDocument")>();
  return { useAvowDocument: (id: string) => { const state = original.useAvowDocument(id); mocks.latest = state; return state; } };
});
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 7, role: "user", handlerProfileId: null }, loading: false }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ isImpersonating: false }) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/DocgenPdfPreview", () => ({ default: () => null }));
vi.mock("./AvowFieldEditor", () => ({ default: () => null }));
vi.mock("./AvowSigningPanel", () => ({ AvowRecipients: () => null, AvowRequestHistory: () => null, VersionHistory: () => null }));
vi.mock("./AvowWalkthrough", () => ({ AvowWalkthrough: () => null }));
vi.mock("./AvowCccPrefill", () => ({ default: ({ change, disabled }: { change: (update: (previous: AvowDocument["draft"]) => AvowDocument["draft"]) => void; disabled: boolean }) => <section aria-label="Synthetic CCC review"><button type="button" disabled={disabled} onClick={() => change(previous => ({ ...previous, tl: { ...previous.tl!, claimantName: "CCC Synthetic Claimant", claimNumber: "CCC-FULL-SYNTHETIC-000456" } }))}>Apply synthetic reviewed CCC</button></section> }));
import { AvowWorkspace } from "@/pages/AvowPrint";

const ID = "11111111-1111-4111-8111-111111111111";
function sample(kind: "total_loss" | "standalone" = "total_loss"): AvowDocument {
  return { id: ID, avowId: "AVOW-SYNTHETIC", kind, title: kind === "total_loss" ? TL_DEFAULT_FILE_TITLE : "Independent custom title", claimNumber: null, revision: 1, status: "draft", draft: { tl: kind === "total_loss" ? initialTLDraft("2026-12-01") : null, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() }, assets: [], versions: [], currentVersion: null, events: [], createdAt: 0, updatedAt: 1 };
}
let root: Root, container: HTMLDivElement;
let key = 0;
const input = (name: string) => container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const title = () => input("fileTitle");
const button = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(item => item.textContent?.trim() === text)!;
const subject = () => container.querySelector("[data-avow-signing-subject]")?.textContent;
async function render(strict = false) {
  const content = <AvowWorkspace key={key} kind={mocks.data!.kind} id={ID} onOpen={vi.fn()} onBack={vi.fn()} />;
  await act(async () => root.render(strict ? <StrictMode>{content}</StrictMode> : content));
}
async function change(element: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function click(element: HTMLElement) { await act(async () => element.click()); }
async function markReviewed() { await act(async () => mocks.latest!.setReviewedId("synthetic-reviewed-version")); }
function expectNoWrites() {
  expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
}
beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", mocks.fetch); mocks.fetch.mockRejectedValue(new Error("Unexpected network"));
  mocks.data = sample(); mocks.latest = null; key = 0;
  mocks.refetch.mockImplementation(async () => ({ data: mocks.data }));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Total-loss canonical subject inputs", () => {
  it("shows two labeled required inputs, actual title and subject without dirtying a StrictMode mount", async () => {
    await render(true);
    expect(input("subjectClaimantName").required).toBe(true);
    expect(input("subjectClaimNumber").required).toBe(true);
    expect(input("subjectClaimantName").labels?.[0]?.textContent).toContain("Claimant name for email subject (required)");
    expect(input("subjectClaimNumber").labels?.[0]?.textContent).toContain("Full claim number for email subject (required)");
    expect(title().value).toBe(TL_DEFAULT_FILE_TITLE);
    expect(subject()).toBe("AvowPrint: Total Loss Settlement");
    expect(container.textContent).toContain("Both the claimant name and full claim number are required");
    expect(input("claimantName").value).toBe(""); expect(input("claimNumber").value).toBe("");
    expect(mocks.latest!.dirty).toBe(false); expectNoWrites();
  });
  it("composes name and full claim only after both canonical fields are filled, in either location", async () => {
    await render();
    await change(input("subjectClaimantName"), "Zoë Synthetic 王");
    expect(input("claimantName").value).toBe("Zoë Synthetic 王");
    expect(title().value).toBe(TL_DEFAULT_FILE_TITLE);
    expect(container.textContent).toContain("The full claim number is required");
    await change(input("claimNumber"), "FULL-SYNTHETIC-2026-000123/A");
    expect(input("subjectClaimNumber").value).toBe("FULL-SYNTHETIC-2026-000123/A");
    expect(title().value).toBe("Zoë Synthetic 王 — FULL-SYNTHETIC-2026-000123/A");
    expect(subject()).toBe(`AvowPrint: ${title().value}`);
    await change(input("claimantName"), "Revised Synthetic Claimant");
    expect(input("subjectClaimantName").value).toBe("Revised Synthetic Claimant");
    expect(title().value).toBe("Revised Synthetic Claimant — FULL-SYNTHETIC-2026-000123/A");
    await change(input("subjectClaimNumber"), "FULL-REVISED-000789");
    expect(title().value).toBe("Revised Synthetic Claimant — FULL-REVISED-000789");
    expect(mocks.latest!.claimNumber).toBe(""); // No second claim-reference persistence.
    expectNoWrites();
  });
  it("keeps blanks blank and never invents a title when either identity is missing", async () => {
    await render(); await change(title(), ""); await change(input("subjectClaimNumber"), "FULL-ONLY-000123");
    expect(title().value).toBe(""); expect(input("subjectClaimantName").value).toBe("");
    expect(subject()).toBe("AvowPrint: Total Loss Settlement");
    expect(button("Use name & claim number").disabled).toBe(true);
    await change(input("subjectClaimantName"), "   ");
    expect(title().value).toBe(""); expectNoWrites();
  });
  it("preserves a custom title on mount, reload and CCC prefill until explicit replacement", async () => {
    mocks.data!.title = "Literal custom claim correspondence";
    mocks.data!.draft.tl!.claimantName = "Saved Synthetic Claimant"; mocks.data!.draft.tl!.claimNumber = "SAVED-FULL-000123";
    await render(); expect(title().value).toBe(mocks.data!.title); expect(mocks.latest!.dirty).toBe(false);
    await change(title(), "Typed custom correspondence");
    await click(button("Apply synthetic reviewed CCC"));
    expect(input("subjectClaimantName").value).toBe("CCC Synthetic Claimant");
    expect(input("claimantName").value).toBe("CCC Synthetic Claimant");
    expect(title().value).toBe("Typed custom correspondence");
    const localDraft = structuredClone(mocks.latest!.draft);
    mocks.data = { ...mocks.data!, revision: 2, title: "Changed saved correspondence" };
    await markReviewed();
    await act(async () => { await mocks.latest!.reload(); });
    expect(title().value).toBe("Typed custom correspondence"); expect(mocks.latest!.dirty).toBe(true);
    expect(mocks.latest!.draft).toEqual(localDraft); expect(mocks.latest!.document?.revision).toBe(2);
    expect(input("subjectClaimantName").value).toBe("CCC Synthetic Claimant");
    expect(input("subjectClaimNumber").value).toBe("CCC-FULL-SYNTHETIC-000456");
    expect(mocks.latest!.reviewedId).toBeNull(); expect(mocks.latest!.recoveryConflict).toBe(mocks.data);
    expect(container.querySelector('[aria-label="Draft recovery"]')?.textContent).toContain("The saved draft changed elsewhere");
    expectNoWrites();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    await click(button("Use reviewed saved draft"));
    expect(confirm).toHaveBeenCalledOnce(); expect(title().value).toBe("Typed custom correspondence");
    expect(mocks.latest!.draft).toEqual(localDraft); expect(mocks.latest!.recoveryConflict).toBe(mocks.data); expectNoWrites();
    await click(button("Keep my current inputs"));
    expect(title().value).toBe("Typed custom correspondence"); expect(mocks.latest!.draft).toEqual(localDraft);
    expect(mocks.latest!.recoveryConflict).toBeNull(); expect(mocks.latest!.dirty).toBe(true); expectNoWrites();
    mocks.data = { ...mocks.data!, revision: 3, title: "Latest saved correspondence" };
    await act(async () => { await mocks.latest!.reload(); });
    expect(title().value).toBe("Typed custom correspondence"); expect(mocks.latest!.recoveryConflict).toBe(mocks.data);
    await click(button("Use reviewed saved draft"));
    expect(confirm).toHaveBeenCalledTimes(2); expect(title().value).toBe("Latest saved correspondence");
    expect(mocks.latest!.draft).toEqual(mocks.data.draft); expect(mocks.latest!.dirty).toBe(false);
    expect(mocks.latest!.recoveryConflict).toBeNull(); expect(mocks.latest!.reviewedId).toBeNull();
    expect(input("subjectClaimantName").value).toBe("Saved Synthetic Claimant");
    expect(input("subjectClaimNumber").value).toBe("SAVED-FULL-000123"); expectNoWrites();
    await click(button("Use name & claim number"));
    expect(title().value).toBe("Saved Synthetic Claimant — SAVED-FULL-000123");
    mocks.data = { ...mocks.data!, title: "Persisted custom title" }; key++; await render();
    expect(title().value).toBe("Persisted custom title"); expect(mocks.latest!.dirty).toBe(false); expectNoWrites();
  });
  it("does not rewrite generic saved metadata on mount/reload; explicit CCC application composes safely", async () => {
    mocks.data!.draft.tl!.claimantName = "Saved Synthetic Claimant"; mocks.data!.draft.tl!.claimNumber = "SAVED-FULL-000123";
    await render(); expect(title().value).toBe(TL_DEFAULT_FILE_TITLE); expect(mocks.latest!.dirty).toBe(false);
    await act(async () => { await mocks.latest!.reload(); }); expect(title().value).toBe(TL_DEFAULT_FILE_TITLE);
    await click(button("Apply synthetic reviewed CCC"));
    expect(title().value).toBe("CCC Synthetic Claimant — CCC-FULL-SYNTHETIC-000456");
    expect(input("subjectClaimNumber").value).toBe(input("claimNumber").value); expectNoWrites();
  });
  it("never auto-rewrites generic frozen metadata and offers an explicit replacement", async () => {
    const version = { id: "frozen-version", number: 1, revision: 1, filename: "synthetic.pdf", pages: 1, size: 10, sha256: "a".repeat(64), url: "/synthetic", createdAt: 1, build: "synthetic" };
    mocks.data!.currentVersion = version;
    mocks.data!.versions = [version];
    await render(); await click(button("Apply synthetic reviewed CCC"));
    expect(title().value).toBe(TL_DEFAULT_FILE_TITLE);
    await markReviewed(); await click(button("Use name & claim number"));
    expect(title().value).toBe("CCC Synthetic Claimant — CCC-FULL-SYNTHETIC-000456");
    expect(mocks.latest!.reviewedId).toBeNull(); expectNoWrites();
  });
  it("keeps a reloaded derived title following later identity edits without new state fields", async () => {
    mocks.data!.draft.tl!.claimantName = "Saved Synthetic Claimant"; mocks.data!.draft.tl!.claimNumber = "SAVED-FULL-000123";
    mocks.data!.title = "Saved Synthetic Claimant — SAVED-FULL-000123";
    await render(); expect(mocks.latest!.dirty).toBe(false);
    await change(input("subjectClaimantName"), "Corrected Synthetic Claimant");
    expect(title().value).toBe("Corrected Synthetic Claimant — SAVED-FULL-000123");
    await change(title(), "Manual override"); await change(input("subjectClaimNumber"), "REVISED-FULL-000789");
    expect(title().value).toBe("Manual override");
    await change(input("subjectClaimNumber"), "");
    expect(title().value).toBe("Manual override"); expectNoWrites();
  });
  it("invalidates exact review on every title and canonical identity edit", async () => {
    await render();
    for (const [name, value] of [["subjectClaimantName", "Synthetic Name"], ["subjectClaimNumber", "FULL-123"], ["claimantName", "Corrected Name"], ["claimNumber", "FULL-456"], ["fileTitle", "Manual subject"]]) {
      await markReviewed(); expect(mocks.latest!.reviewedId).toBe("synthetic-reviewed-version");
      await change(input(name), value); expect(mocks.latest!.reviewedId).toBeNull();
    }
    await markReviewed(); await click(button("Use name & claim number")); expect(mocks.latest!.reviewedId).toBeNull(); expectNoWrites();
  });
  it("previews outer-trimmed titles and exact subject sanitization/cap without rewriting raw Unicode", async () => {
    await render(); const raw = "  Zoë 王\t\0\x7f — FULL-123  ";
    await change(title(), raw);
    expect(mocks.latest!.title).toBe(raw); expect(subject()).toBe("AvowPrint: Zoë 王    — FULL-123");
    expect(title().maxLength).toBe(256);
    await change(title(), "X".repeat(256)); expect(subject()).toBe(`AvowPrint: ${"X".repeat(256 - "AvowPrint: ".length)}`); expectNoWrites();
  });
  it("does not shorten a full claim that exceeds the title limit", async () => {
    await render(); await change(input("subjectClaimantName"), "Synthetic Claimant");
    const full = "S".repeat(256); await change(input("subjectClaimNumber"), full);
    expect(input("claimNumber").value).toBe(full); expect(title().value).toBe(TL_DEFAULT_FILE_TITLE);
    expect(button("Use name & claim number").disabled).toBe(true);
    expect(container.textContent).toContain("neither value has been shortened"); expectNoWrites();
  });
  it("allows a 245-character composed title but blocks replacement or auto-composition at 246", async () => {
    await render(); await change(title(), "Custom title"); await change(input("subjectClaimantName"), "N");
    const fits = "S".repeat(245 - "N — ".length);
    await change(input("subjectClaimNumber"), fits);
    expect(button("Use name & claim number").disabled).toBe(false);
    await click(button("Use name & claim number")); expect(title().value).toHaveLength(245);
    expect(subject()).toBe(`AvowPrint: N — ${fits}`); expect(subject()).toHaveLength(256);
    await change(input("subjectClaimNumber"), `${fits}S`);
    expect(title().value).toBe(`N — ${fits}`); // No silent clipping or derived update.
    expect(button("Use name & claim number").disabled).toBe(true);
    expect(container.textContent).toContain("245-character title space");
    await change(title(), TL_DEFAULT_FILE_TITLE);
    await change(input("subjectClaimNumber"), `${fits}SS`);
    expect(title().value).toBe(TL_DEFAULT_FILE_TITLE); expectNoWrites();
  });
  it("preserves an existing 256-character custom title with an exact preview and visible clipping warning", async () => {
    mocks.data!.title = "X".repeat(256); await render();
    expect(title().value).toBe(mocks.data!.title); expect(mocks.latest!.dirty).toBe(false);
    expect(subject()).toBe(`AvowPrint: ${"X".repeat(256 - "AvowPrint: ".length)}`);
    expect(container.textContent).toContain("Check the actual subject preview to confirm the full claim number is visible");
    await click(button("Apply synthetic reviewed CCC")); expect(title().value).toBe(mocks.data!.title);
    expectNoWrites();
  });
  it("disables canonical inputs, manual title and replacement during the existing operation lock", async () => {
    await render(); await click(button("Apply synthetic reviewed CCC")); await change(title(), "Custom title");
    const before = structuredClone(mocks.latest!.draft); let finish!: () => void; let operation!: Promise<unknown>;
    await act(async () => { operation = mocks.latest!.run(() => new Promise<void>(resolve => { finish = resolve; })); });
    for (const name of ["subjectClaimantName", "subjectClaimNumber", "fileTitle", "claimantName", "claimNumber"]) expect(input(name).disabled).toBe(true);
    expect(button("Use name & claim number").disabled).toBe(true);
    await change(title(), "Ignored title"); await change(input("subjectClaimantName"), "Ignored claimant"); await click(button("Use name & claim number"));
    expect(mocks.latest!.title).toBe("Custom title"); expect(mocks.latest!.draft).toEqual(before);
    await act(async () => { finish(); await operation; }); expect(title().disabled).toBe(false); expectNoWrites();
  });
  it("leaves standalone title, optional claim reference and upload behavior untouched", async () => {
    mocks.data = sample("standalone"); await render();
    expect(input("subjectClaimantName")).toBeNull(); expect(input("subjectClaimNumber")).toBeNull(); expect(subject()).toBeUndefined();
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('input:not([type="file"])'));
    const standaloneTitle = inputs.find(item => item.closest("label")?.textContent?.startsWith("File title"))!;
    const claim = inputs.find(item => item.closest("label")?.textContent?.startsWith("Claim reference (optional)"))!;
    expect(standaloneTitle.value).toBe("Independent custom title"); expect(claim.required).toBe(false);
    await change(claim, "OPTIONAL-SYNTHETIC-REFERENCE"); expect(mocks.latest!.claimNumber).toBe("OPTIONAL-SYNTHETIC-REFERENCE");
    expect(mocks.latest!.title).toBe("Independent custom title");
    await change(standaloneTitle, "Custom standalone correction"); expect(mocks.latest!.title).toBe("Custom standalone correction");
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(1); expectNoWrites();
  });
  it("preserves source-first and CCC-before-details order in the total-loss form", async () => {
    await render(); const form = container.querySelector('[aria-label="Total loss packet form"]')!;
    expect(form.firstElementChild?.querySelector("h2")?.textContent).toBe("Packet source documents");
    expect(form.firstElementChild?.nextElementSibling?.getAttribute("aria-label")).toBe("Synthetic CCC review");
    expect(form.firstElementChild?.nextElementSibling?.nextElementSibling?.contains(input("claimantName"))).toBe(true);
    const slots = () => Array.from(form.querySelectorAll<HTMLElement>("[data-upload-slot]")).map(item => item.dataset.uploadSlot);
    expect(Array.from(form.querySelectorAll<HTMLElement>('[aria-label="Packet attachment uploads"] [data-upload-slot]')).map(item => item.dataset.uploadSlot)).toEqual(["ccc", "license", "registration", "title"]);
    expect(slots()).toEqual(["ccc", "license", "registration", "title", "document"]);
    const shipping = form.querySelector('[aria-label="Title return & shipping label"]')!;
    expect(shipping.contains(form.querySelector('[data-upload-slot="document"]'))).toBe(true);
    expect(input("shippingLabel").accept).toBe(".pdf,application/pdf"); expect(input("shippingLabel").multiple).toBe(false);
    expect(form.querySelector('[data-upload-slot="poa"]')).toBeNull(); // Authentic Maryland artwork needs no replacement upload.
    const choice = input("differentPoa");
    await click(choice);
    expect(mocks.latest!.draft?.tl?.poaMode).toBe("uploaded");
    expect(slots()).toEqual(["ccc", "license", "registration", "title", "poa", "document"]);
    expect(form.querySelector('[data-upload-slot="poa"] input[type="file"]')).not.toBeNull();
    expect(shipping.contains(input("shippingLabel"))).toBe(true);
    expectNoWrites();
  });
});
