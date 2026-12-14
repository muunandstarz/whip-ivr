// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import StorageMitigationSop from "./StorageMitigationSop";
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: { name: "Authenticated Handler" } }) }));
const initial = { letterDate: "2026-12-14", claimantName: "Jordan Example", mailingAddress: "100 Example Street", claimNumber: "RCK-12345-123456-123456", memberName: "Sample Member", dateOfLoss: "2026-12-01", vehicle: "2024 Toyota Camry", vin: "4T1G11AK0RU000001", handlerName: "Sample Handler", cutoffDate: "2026-12-21", priorStorageAuthorized: "no", reasonableNoticeConfirmed: true };
let root: Root; let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root.unmount()); container?.remove(); });
async function mount(value: unknown = initial) {
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  const changed = vi.fn();
  await act(async () => root.render(<StorageMitigationSop initialDraft={{ storageMitigationSopDraft: value }} onDraftChange={changed} renderPreview={(text, filename, disabled) => <section data-disabled={String(disabled)} data-filename={filename}><pre>{text}</pre></section>} />));
  return changed;
}
async function choose(value: string) { const select = container.querySelector<HTMLSelectElement>("#storage-sop-priorAuthorization")!; await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); }); }
describe("rendered storage mitigation B", () => {
  it("restores fields but requires fresh reasonable-notice review", async () => {
    const changed = await mount();
    expect(container.querySelector<HTMLInputElement>("#storage-sop-claimantName")!.value).toBe("Jordan Example");
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
    expect(container.querySelector("[data-disabled]")!.getAttribute("data-disabled")).toBe("true");
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(container.querySelector("[data-disabled]")!.getAttribute("data-disabled")).toBe("false");
    expect(changed.mock.calls.at(-1)![0].storageMitigationSopDraft.reasonableNoticeConfirmed).toBe(true);
  });
  it("requires separate notice for previously authorized storage and revokes review when that answer changes", async () => {
    await mount(); await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()); await choose("yes");
    expect(container.textContent).toContain("Prepare separate notice");
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
    expect(container.querySelector("[data-disabled]")!.getAttribute("data-disabled")).toBe("true");
  });
  it("keeps supplied notes internal and recipient wording law-and-facts qualified", async () => {
    await mount();
    expect(container.querySelector('[aria-label="Storage notice handler notes — internal only"]')!.textContent).toContain("626.9743");
    const letter = container.querySelector("pre")!.textContent!;
    expect(letter).toContain("may not be reimbursable, subject to applicable law");
    expect(letter).not.toMatch(/626\.9743|HANDLER NOTES|14VAC5/);
  });
  it("uses the authenticated handler for a new empty form", async () => { await mount(null); expect(container.querySelector<HTMLInputElement>("#storage-sop-handlerName")!.value).toBe("Authenticated Handler"); });
});
