// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowDraft, AvowField } from "@shared/avowprint";
import { emptyAttachments, initialTLDraft, validateRecipientForSend } from "@shared/avowprint";
import { AvowRecipients } from "./AvowSigningPanel";

const signer = { id: "one", name: "Example Signer", email: "signer@example.test", role: "signer" as const, order: 3, authentication: "email" as const };
const second = { ...signer, id: "two", name: "Second Signer", email: "second@example.test", order: 7 };
const copy = { ...signer, id: "copy", name: "Copy Recipient", email: "copy@example.test", role: "cc" as const, order: 1 };
const field = (id: string, recipientId: string): AvowField => ({ id, recipientId, type: "signature", label: "Signature", page: 1, x: 10, y: 10, width: 30, height: 8, required: true });
const base: AvowDraft = { tl: null, recipients: [signer, second, copy], fields: [field("first-field", signer.id), field("second-field", second.id)], routing: "sequential", attachments: emptyAttachments() };
let host: HTMLDivElement, root: Root, current: AvowDraft;
let changes: AvowDraft[], selections: string[];

function Harness({ initial = base, compact = true, disabled = false }: { initial?: AvowDraft; compact?: boolean; disabled?: boolean }) {
  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState("one");
  current = draft;
  return <AvowRecipients draft={draft} onChange={next => { changes.push(next); setDraft(next); }} disabled={disabled} compact={compact} selectedRecipientId={selected} onSelectedRecipientChange={id => { selections.push(id); setSelected(id); }} />;
}
async function mount(initial = base, compact = true, disabled = false) { await act(async () => root.render(<Harness initial={initial} compact={compact} disabled={disabled} />)); }
function button(label: string) {
  const target = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(item => item.getAttribute("aria-label") === label || item.textContent === label);
  expect(target, `button: ${label}`).toBeDefined();
  return target!;
}
async function click(target: HTMLElement) { await act(async () => target.click()); }
async function expand() { const target = host.querySelector<HTMLButtonElement>('[aria-label="Expand recipients"]'); if (target) await click(target); }
async function select(label: string, value: string) {
  const target = host.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
  await act(async () => { target.value = value; target.dispatchEvent(new Event("change", { bubbles: true })); });
}
async function type(label: string, value: string) {
  const target = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(target, value); target.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function edit(index: number) {
  const target = host.querySelector<HTMLButtonElement>(`[aria-label^="Edit recipient ${index}:"]`);
  if (target) await click(target);
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  changes = []; selections = [];
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe.each(["standalone", "total_loss"] as const)("shared compact %s recipients", kind => {
  const initial = (): AvowDraft => ({ ...base, tl: kind === "total_loss" ? initialTLDraft("2026-12-01") : null });

  it("uses the approved concise sidebar with all routing options and no repeated setup instructions", async () => {
    await mount(initial()); await expand();
    expect(host.querySelector(".company-recipients")).not.toBeNull();
    expect(host.textContent).toContain("2 signers · 1 copy");
    expect(host.textContent).not.toContain("Add each signer’s name and email");
    expect(host.textContent).not.toContain("Changing these draft fields affects");
    expect(host.textContent).not.toContain("You can save or preview with unfinished contacts");
    expect(host.textContent).not.toContain("Selected for new fields");
    expect(button("Assign new fields to Example Signer").textContent).toBe("Selected");
    const routing = host.querySelector<HTMLSelectElement>('[aria-label="Signing order"]')!;
    expect(Array.from(routing.options).map(option => [option.value, option.textContent])).toEqual([["sequential", "In order"], ["parallel", "Together"], ["mixed", "By stage"]]);
    expect(routing.title).toContain("same-stage signers together");
    expect(changes).toHaveLength(0);
  });

  it("keeps name, email, role and bounded order editable without changing Total Loss data", async () => {
    await mount(initial()); await expand(); await edit(1);
    const originalTL = current.tl;
    await type("Recipient 1 full name", "Revised Signer");
    await type("Recipient 1 email", "revised@example.test");
    await type("Recipient 1 order", "101");
    expect(current.recipients[0]).toEqual({ ...signer, name: "Revised Signer", email: "revised@example.test", order: 100 });
    await type("Recipient 1 order", "0");
    expect(current.recipients[0].order).toBe(1);
    expect(current.recipients[1]).toEqual(second);
    expect(current.fields).toEqual(base.fields);
    expect(current.tl).toBe(originalTL);
    expect(host.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')?.maxLength).toBe(256);
    expect(host.querySelector<HTMLInputElement>('[aria-label="Recipient 1 email"]')?.maxLength).toBe(320);
  });

  it("retains original validation through concise feedback linked to the invalid contact controls", async () => {
    const value = initial(); value.recipients = [{ ...signer, name: "", email: "invalid" }];
    expect(validateRecipientForSend(value.recipients[0], 0).length).toBeGreaterThan(0);
    await mount(value);
    const feedback = host.querySelector<HTMLElement>("#avow-recipient-one-validation")!;
    expect(feedback.textContent).toContain("Full name needed.");
    expect(feedback.textContent).toContain("Enter a valid email address");
    expect(feedback.textContent).not.toContain("Before sending:");
    for (const label of ["Recipient 1 full name", "Recipient 1 email"]) {
      const input = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(input.getAttribute("aria-describedby")).toBe(feedback.id);
    }
    expect(current).toBe(value); expect(changes).toHaveLength(0);
  });

  it("preserves stable signer IDs, fields and orders through parallel and mixed-stage routing", async () => {
    await mount(initial()); await expand(); await edit(1);
    await select("Signing order", "parallel");
    expect(host.querySelector('[aria-label="Recipient 1 order"]')).toBeNull();
    expect(current.recipients).toEqual(base.recipients);
    await select("Signing order", "mixed");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Recipient 1 stage"]')?.value).toBe("3");
    expect(current.recipients).toEqual(base.recipients);
    expect(current.fields).toEqual(base.fields);
  });

  it("changes only the chosen recipient to CC and removes only that recipient’s fields", async () => {
    await mount(initial()); await expand(); await edit(1);
    await select("Recipient 1 role", "cc");
    expect(current.recipients).toEqual([{ ...signer, role: "cc" }, second, copy]);
    expect(current.fields).toEqual([base.fields[1]]);
    expect(host.querySelector('[aria-label="Assign new fields to Example Signer"]')).toBeNull();
    await click(button("Remove recipient 1"));
    expect(current.recipients).toEqual([second, copy]);
    expect(current.fields).toEqual([base.fields[1]]);
  });

  it("selects only future field ownership and adds a distinct recipient after the highest order", async () => {
    await mount(initial()); await expand();
    await click(button("Assign new fields to Second Signer"));
    expect(selections).toEqual(["two"]); expect(changes).toHaveLength(0);
    expect(current.fields).toEqual(base.fields);
    await click(button("Add recipient"));
    expect(current.recipients).toHaveLength(4);
    expect(current.recipients[3]).toMatchObject({ name: "", email: "", role: "signer", order: 8, authentication: "email" });
    expect(new Set(current.recipients.map(recipient => recipient.id)).size).toBe(4);
    expect(current.fields).toEqual(base.fields);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Recipient 4 full name");
  });

  it("allows disclosure but blocks contact edits, selection, addition and removal while disabled", async () => {
    await mount(initial(), true, true); await expand(); await edit(1);
    for (const selector of ["input", "select", ".company-recipients__assign", ".company-recipients__remove", ".company-recipients__add"]) {
      for (const control of Array.from(host.querySelectorAll<HTMLInputElement>(selector))) expect(control.disabled).toBe(true);
    }
    await click(button("Add recipient")); await click(button("Remove recipient 1")); await click(button("Assign new fields to Second Signer"));
    expect(changes).toHaveLength(0); expect(selections).toHaveLength(0);
    expect(current).toEqual(initial());
  });

  it("keeps the 30-recipient maximum and never creates an out-of-range signing order", async () => {
    const value = initial(); value.recipients = Array.from({ length: 30 }, (_, index) => ({ ...signer, id: `recipient-${index}`, order: 100 }));
    await mount(value); await expand();
    expect(button("Add recipient").disabled).toBe(true);
    expect(host.textContent).toContain("30-recipient limit reached.");
    await click(button("Add recipient"));
    expect(current.recipients).toHaveLength(30); expect(changes).toHaveLength(0);
  });
});

describe("explicit legacy recipient presentation", () => {
  it("retains the specialist instructions only when compact is explicitly off", async () => {
    await mount(base, false);
    expect(host.querySelector(".company-recipients")).toBeNull();
    expect(host.textContent).toContain("Required before Place fields.");
    expect(host.textContent).toContain("Changing these draft fields affects");
    expect(host.textContent).toContain("You can save or preview with unfinished contacts");
    expect(host.textContent).toContain("Sequential — one signer at a time");
  });
});
