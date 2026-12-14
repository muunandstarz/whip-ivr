// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyAttachments, validateRecipientForSend, type AvowDraft, type AvowField, type AvowRecipient } from "@shared/avowprint";
import CompanyAvowRecipientsSidebar from "./CompanyAvowRecipientsSidebar";

const signer: AvowRecipient = { id: "one", name: "First Signer", email: "first@example.test", role: "signer", order: 3, authentication: "email" };
const second: AvowRecipient = { ...signer, id: "two", name: "Second Signer", email: "second@example.test", order: 7 };
const copy: AvowRecipient = { ...signer, id: "copy", name: "Copy Recipient", email: "copy@example.test", role: "cc", order: 1 };
const field = (id: string, recipientId: string): AvowField => ({ id, recipientId, type: "signature", label: "Signature", page: 1, x: 10, y: 10, width: 30, height: 8, required: true });
const base: AvowDraft = { tl: null, attachments: emptyAttachments(), routing: "sequential", recipients: [signer, second, copy], fields: [field("first-field", signer.id), field("second-field", second.id)] };
let host: HTMLDivElement;
let root: Root;
let current: AvowDraft;
let changes: AvowDraft[];
let selections: string[];
let resize: ((event: MediaQueryListEvent) => void) | undefined;
let media: MediaQueryList;

function Harness({ initial = base, disabled = false }: { initial?: AvowDraft; disabled?: boolean }) {
  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState(signer.id);
  current = draft;
  return <CompanyAvowRecipientsSidebar draft={draft} disabled={disabled} selectedRecipientId={selected} onSelectedRecipientChange={id => { selections.push(id); setSelected(id); }} onChange={next => { changes.push(next); setDraft(next); }} />;
}
async function mount(initial = base, disabled = false) { await act(async () => root.render(<Harness initial={initial} disabled={disabled} />)); }
function button(label: string) { const target = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(element => element.getAttribute("aria-label") === label || element.textContent === label); if (!target) throw new Error(`Missing ${label}`); return target; }
async function click(target: Element) { await act(async () => target.dispatchEvent(new MouseEvent("click", { bubbles: true }))); }
async function expand() { const toggle = host.querySelector<HTMLButtonElement>('[aria-label="Expand recipients"]'); if (toggle) await click(toggle); }
function card(id: string) { return host.querySelector<HTMLElement>(`[data-recipient-id="${id}"]`)!; }
async function edit(id: string) { const toggle = card(id).querySelector<HTMLButtonElement>(".company-recipients__contact-toggle")!; if (toggle.getAttribute("aria-expanded") === "false") await click(toggle); }
async function select(label: string, value: string) { const target = host.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!; await act(async () => { target.value = value; target.dispatchEvent(new Event("change", { bubbles: true })); }); }
async function type(target: HTMLInputElement, value: string) { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(target, value); target.dispatchEvent(new Event("input", { bubbles: true })); }); }

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  changes = []; selections = []; resize = undefined;
  media = { matches: false, media: "(min-width: 1280px)", addEventListener: vi.fn((_name, callback) => { resize = callback; }), removeEventListener: vi.fn() } as unknown as MediaQueryList;
  vi.stubGlobal("matchMedia", vi.fn(() => media));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Company recipient sidebar", () => {
  it("keeps labeled icon disclosures and short assignment controls without duplicate setup paragraphs", async () => {
    await mount(); await expand();
    expect(host.textContent).not.toContain("Add each signer’s name and email");
    expect(host.textContent).not.toContain("Before sending:");
    expect(host.textContent).not.toContain("Selected for new fields");
    expect(button("Assign new fields to First Signer").textContent).toBe("Selected");
    expect(button("Assign new fields to Second Signer").textContent).toBe("Assign fields");
    for (const label of ["Collapse recipients", "Assign new fields to First Signer", "Add recipient"]) {
      expect(button(label).title).toBe(label);
      expect(button(label).querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
    expect(button("Collapse recipients").textContent).toBe("");
    expect(Array.from(host.querySelectorAll<HTMLOptionElement>('[aria-label="Signing order"] option')).map(option => option.textContent)).toEqual(["In order", "Together", "By stage"]);
    expect(changes).toHaveLength(0);
  });

  it.each([
    { name: "", email: "", expected: "Full name needed. Email needed." },
    { name: "Invalid\u0001name", email: "invalid", expected: "Use a full name of 1–256 characters without control characters." },
    { name: "n".repeat(257), email: "e".repeat(321), expected: "Enter a valid email address (up to 320 characters, no control characters)." },
    { name: " First Signer ", email: " first@example.test ", expected: "generate and review a fresh preview" },
  ])("retains exact invalid/missing contact checks with short accessible feedback for $expected", async ({ name, email, expected }) => {
    const recipient = { ...signer, name, email };
    expect(validateRecipientForSend(recipient, 0).length).toBeGreaterThan(0);
    await mount({ ...base, recipients: [recipient] });
    const feedback = host.querySelector("#avow-recipient-one-validation")!;
    expect(feedback.textContent).toContain(expected);
    expect(feedback.textContent).not.toContain("Before sending:");
    expect(feedback.textContent).not.toContain("Recipient 1:");
    for (const label of ["Recipient 1 full name", "Recipient 1 email"]) {
      const input = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(input.getAttribute("aria-describedby")).toBe(feedback.id);
    }
    expect(current.recipients[0]).toEqual(recipient);
    expect(changes).toHaveLength(0);
  });

  it("keeps unsupported recipient settings visible without changing or normalizing them", async () => {
    const recipient = { ...signer, order: 101 };
    expect(validateRecipientForSend(recipient, 0).length).toBeGreaterThan(0);
    await mount({ ...base, recipients: [recipient] });
    expect(host.querySelector("#avow-recipient-one-validation")?.textContent).toContain("Check recipient ID, role, signing order and email-link authentication.");
    expect(host.querySelector('[aria-label="Recipient 1 order"]')?.getAttribute("aria-invalid")).toBe("true");
    expect(host.querySelector('[aria-label="Recipient 1 full name"]')?.hasAttribute("aria-invalid")).toBe(false);
    expect(current.recipients[0].order).toBe(101);
    expect(changes).toHaveLength(0);
  });

  it("starts complete contacts as a compact mobile panel and uses real labeled disclosure controls", async () => {
    await mount();
    const toggle = button("Expand recipients");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(panel.hidden).toBe(true);
    expect(host.textContent).toContain("2 signers · 1 copy");
    expect(host.textContent).toContain("New fields: First Signer");
    await click(toggle);
    expect(panel.hidden).toBe(false);
    expect(button("Collapse recipients").getAttribute("aria-expanded")).toBe("true");
    expect(card("one").querySelector(".company-recipients__contact-form")?.hasAttribute("hidden")).toBe(true);
  });

  it("keeps desktop content open and returns to the user's mobile disclosure state on resize", async () => {
    Object.defineProperty(media, "matches", { value: true, configurable: true });
    await mount();
    expect(host.querySelector(".company-recipients__body")?.hasAttribute("hidden")).toBe(false);
    expect(host.querySelector(".company-recipients__panel-toggle")).toBeNull();
    Object.defineProperty(media, "matches", { value: false, configurable: true });
    await act(async () => resize?.({ matches: false } as MediaQueryListEvent));
    expect(button("Expand recipients").getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector(".company-recipients__body")?.hasAttribute("hidden")).toBe(true);
  });

  it("opens unfinished contact forms with original validation and associated descriptions", async () => {
    await mount({ ...base, recipients: [{ ...signer, name: "", email: "invalid" }] });
    expect(button("Collapse recipients").getAttribute("aria-expanded")).toBe("true");
    const input = host.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!;
    expect(input.getAttribute("aria-describedby")).toBe("avow-recipient-one-validation");
    expect(host.querySelector("#avow-recipient-one-validation")?.textContent).toContain("Enter a valid email address");
    await click(card("one").querySelector(".company-recipients__contact-toggle")!);
    expect(card("one").textContent).toContain("Contact details need attention");
  });

  it("keeps the same input, focus and cursor during ordinary name typing and disclosure updates", async () => {
    await mount(); await expand(); await edit("one");
    const target = host.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!;
    target.focus(); await type(target, "First Revised Signer"); target.setSelectionRange(6, 6);
    expect(current.recipients[0].name).toBe("First Revised Signer");
    expect(host.querySelector('[aria-label="Recipient 1 full name"]')).toBe(target);
    expect(document.activeElement).toBe(target);
    expect(target.selectionStart).toBe(6);
    await click(button("Assign new fields to Second Signer"));
    expect(host.querySelector('[aria-label="Recipient 1 full name"]')).toBe(target);
    expect(target.selectionStart).toBe(6);
    expect(current.fields).toEqual(base.fields);
  });

  it("selects only future field ownership without modifying any draft fields", async () => {
    await mount(); await expand();
    await click(button("Assign new fields to Second Signer"));
    expect(selections).toEqual(["two"]);
    expect(changes).toHaveLength(0);
    expect(button("Assign new fields to Second Signer").getAttribute("aria-pressed")).toBe("true");
    expect(button("Assign new fields to First Signer").getAttribute("aria-pressed")).toBe("false");
    expect(card("copy").querySelector(".company-recipients__assign")).toBeNull();
  });

  it("removes only the chosen stable ID and its fields without renumbering another signer", async () => {
    await mount(); await expand(); await edit("one");
    const secondCard = card("two");
    await click(button("Remove recipient 1"));
    expect(current.recipients).toEqual([second, copy]);
    expect(current.fields).toEqual([base.fields[1]]);
    expect(card("two")).toBe(secondCard);
    expect(document.activeElement).toBe(secondCard.querySelector(".company-recipients__contact-toggle"));
    expect(button("Assign new fields to Second Signer").getAttribute("aria-pressed")).toBe("true");
  });

  it("adds a distinct row after the existing highest signing order and focuses its name", async () => {
    await mount(); await expand();
    const oldSecond = card("two");
    await click(button("Add recipient"));
    expect(current.recipients).toHaveLength(4);
    expect(current.recipients[3]).toMatchObject({ name: "", email: "", role: "signer", order: 8 });
    expect(new Set(current.recipients.map(recipient => recipient.id)).size).toBe(4);
    expect(current.fields).toEqual(base.fields);
    expect(card("two")).toBe(oldSecond);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Recipient 4 full name");
  });

  it("changes one signer to copy-only without touching other recipients or reassigning fields", async () => {
    await mount(); await expand(); await edit("one");
    await select("Recipient 1 role", "cc");
    expect(current.fields).toEqual([base.fields[1]]);
    expect(current.recipients[1]).toEqual(second);
    expect(card("one").querySelector(".company-recipients__assign")).toBeNull();
    expect(button("Assign new fields to Second Signer").getAttribute("aria-pressed")).toBe("true");
  });

  it("preserves orders and fields through parallel and stage routing", async () => {
    await mount(); await expand(); await edit("one");
    await select("Signing order", "parallel");
    expect(host.querySelector('[aria-label="Recipient 1 order"]')).toBeNull();
    expect(current.recipients).toEqual(base.recipients);
    await select("Signing order", "mixed");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Recipient 1 stage"]')?.value).toBe("3");
    expect(current.fields).toEqual(base.fields);
  });

  it("permits inspection but prevents edits, selection, addition and removal while disabled", async () => {
    await mount(base, true); await expand(); await edit("one");
    for (const selector of [".company-recipients__assign", ".company-recipients__remove", ".company-recipients__add", "input", "select"]) {
      for (const element of Array.from(host.querySelectorAll<HTMLInputElement>(selector))) expect(element.disabled).toBe(true);
    }
    await click(button("Add recipient")); await click(button("Remove recipient 1")); await click(button("Assign new fields to Second Signer"));
    expect(changes).toHaveLength(0); expect(selections).toHaveLength(0);
  });

  it("restores Add focus after deleting the final row and offers an honest empty state", async () => {
    await mount({ ...base, recipients: [signer], fields: [base.fields[0]] }); await expand(); await edit("one");
    await click(button("Remove recipient 1"));
    expect(current.recipients).toEqual([]); expect(current.fields).toEqual([]);
    expect(host.textContent).toContain("Who needs to sign?");
    expect(document.activeElement).toBe(button("Add recipient"));
  });

  it("scopes no-overflow, focus, 44px touch targets and sticky own-scroll styles to the company rail", () => {
    const css = readFileSync("client/src/components/avowprint/CompanyAvowRecipientsSidebar.css", "utf8");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("overflow-wrap: anywhere");
    expect(css).toContain(":focus-visible");
    expect(css).toContain(".company-avow-recipient-rail");
    expect(css).toContain("position: sticky");
    expect(css).toContain("overflow-y: auto");
    expect(css).toContain("forced-colors: active");
    expect(css).not.toMatch(/(^|[;{])\s*order\s*:/);
  });
});
