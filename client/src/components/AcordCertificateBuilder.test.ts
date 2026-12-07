// @vitest-environment happy-dom
// @vitest-environment-options {"happyDOM":{"settings":{"disableIframePageLoading":true}}}
vi.mock("@/components/DocgenPdfPreview", () => ({ default: (props: any) => React.createElement("section", { "data-docgen-pdf-preview": "", "aria-label": props.title }) }));
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyAcordPreset, emptyAcordDraft, type AcordDraft } from "@shared/acordPresets";

const mocks = vi.hoisted(() => ({ pdf: vi.fn(), fresh: vi.fn(), refetch: vi.fn(), hook: vi.fn(), ready: true, revision: 7, identityKey: "staff", user: { id: 1, role: "admin" }, isImpersonating: false, metroDate: "2026-02-01" }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ isImpersonating: mocks.isImpersonating }) }));
// Use the confirmed date by default; allow a missing-configuration simulation.
vi.mock("@shared/acordHandlerDefaults", async importOriginal => {
  const actual = await importOriginal<typeof import("@shared/acordHandlerDefaults")>();
  return { ...actual, get METROCARS_CERTIFICATE_DATE() { return mocks.metroDate; } };
});
vi.mock("@/lib/acordCertificatePdf", () => ({ renderAcordCertificatePdf: mocks.pdf }));
vi.mock("@/hooks/useKlutchSignoff", () => ({ useKlutchSignoff: (enabled: boolean) => {
  mocks.hook(enabled);
  return { ready: mocks.ready, revision: mocks.revision, identityKey: mocks.identityKey,
    signoff: mocks.ready ? { name: "Approved Representative", title: "Approved Title", revision: mocks.revision } : undefined,
    requireApprovedSignoff: mocks.fresh, refetch: mocks.refetch };
} }));
import AcordCertificateBuilder from "./AcordCertificateBuilder";

let root: Root;
let container: HTMLDivElement;
const saved = vi.fn();
const button = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(element => element.textContent === label)!;
const input = (name: string) => container.querySelector<HTMLInputElement>(`#acord-${name}`)!;
const checkbox = (name: string) => input(`confirm-${name}`);
const click = async (element: HTMLElement) => { await act(async () => { element.click(); }); };
async function change(id: string, value: string) {
  await act(async () => {
    const element = container.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`#acord-${id}`)!;
    const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
function complete(preset: AcordDraft["preset"] = "klutch-minimum"): AcordDraft {
  return { ...applyAcordPreset(emptyAcordDraft("2026-11-19"), preset, "MD"),
    issueDate: "2026-11-19", effectiveDate: "2026-01-01", expirationDate: "2027-01-01",
    contactName: "TEST PRODUCER CONTACT",
    namedOperator: "TEST OPERATOR", operatorAddress: "TEST ADDRESS", policyNumber: "TEST-POLICY",
    certificateNumber: "TEST-CERT", holderName: "TEST HOLDER", holderAddress: "TEST ADDRESS",
    vehicleYear: "2026", vehicleMake: "TEST", vehicleModel: "MODEL", vin: "1HGCM82633A000001",
    plate: "TEST-PLATE",
    coverageReference: "TEST ACTUAL RECORD", metrocarsRepresentative: "TEST METRO AUTHORITY", metrocarsRepresentativeTitle: "TEST TITLE" };
}
async function mount(initialDraft?: unknown, sampleMode = false) {
  await act(async () => { root.render(React.createElement(AcordCertificateBuilder, { initialDraft, onDraftChange: saved, sampleMode })); });
}
async function confirmAll() {
  for (const name of ["source", "scope", "inForce", "authority", "uberCombined", "csl", "both"]) {
    if (checkbox(name) && !checkbox(name).checked) await click(checkbox(name));
  }
}
async function draftPreview() {
  await click(button("Preview draft"));
  const continueButton = button("Preview watermarked draft");
  if (continueButton) await click(continueButton);
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(new Date("2026-11-19T17:00:00Z"));
  const consoleError = console.error.bind(console);
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (args[0] instanceof DOMException && args[0].message.includes("Iframe page loading is disabled")) return;
    consoleError(...args);
  });
  for (const mock of [mocks.pdf, mocks.fresh, mocks.refetch, mocks.hook, saved]) mock.mockReset();
  mocks.ready = true; mocks.revision = 7; mocks.identityKey = "staff";
  mocks.user = { id: 1, role: "admin" }; mocks.isImpersonating = false; mocks.metroDate = "2026-02-01";
  mocks.fresh.mockImplementation(async () => ({ name: "Approved Representative", title: "Approved Title", revision: mocks.revision }));
  mocks.refetch.mockResolvedValue({});
  mocks.pdf.mockResolvedValue({ bytes: new Uint8Array([37, 80, 68, 70]), warnings: [], filename: "unused.pdf", pageCount: 1 });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:certificate-test");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => { root.unmount(); }); container.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("ACORD certificate builder", () => {
  it("uses editable corporate defaults without personal sample data and no automatic endorsements", async () => {
    await mount();
    expect(input("insuredOrganization").value).toBe("Sunbeam Fleet");
    expect(input("namedOperator").value).toBe("");
    expect(input("additionalInsured").checked).toBe(false);
    expect(input("subrogationWaived").checked).toBe(false);
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true);
    expect(saved.mock.calls.at(-1)?.[0]).not.toHaveProperty("consent");
    await change("producerName", "EDITED PRODUCER");
    await change("insuredOrganization", "EDITED ORGANIZATION");
    expect(saved.mock.calls.at(-1)?.[0].producerName).toBe("EDITED PRODUCER");
    expect(saved.mock.calls.at(-1)?.[0].insuredOrganization).toBe("EDITED ORGANIZATION");
  });
  it("shows Jasmine for every fresh preset, leaves contact editable and never replaces canonical Morgan sign-off", async () => {
    await mount();
    for (const preset of ["klutch-minimum", "metrocars-minimum", "klutch-fl-uber-black"]) {
      await change("preset", preset);
      expect(input("contactName").value).toBe("Jasmine Lane Acosta");
      expect(input("contactName").readOnly).toBe(false);
    }
    mocks.fresh.mockResolvedValue({ name: "Morgan Ellis", title: "Liability Claims Specialist", revision: 7 });
    await change("contactName", "Edited Contact");
    await draftPreview();
    expect(mocks.pdf.mock.calls[0][0]).toEqual(expect.objectContaining({ contactName: "Edited Contact", representativeName: "Morgan Ellis", representativeTitle: "Liability Claims Specialist" }));
    await change("preset", "klutch-minimum");
    expect(input("contactName").value).toBe("Edited Contact");
  });
  it("explains scheduled versus ownership scope without adding an invented non-scheduled option", async () => {
    await mount();
    expect(container.textContent).toContain("not that this COI must list every auto");
    expect(container.textContent).toContain("Non-owned is a distinct scope, not an unlisted vehicle");
    expect(container.textContent).toContain("for MetroCars, the self-insurance authorization");
    const fieldset = container.querySelector("fieldset")!;
    expect(fieldset.querySelectorAll('input[type="checkbox"]')).toHaveLength(5);
    expect(fieldset.textContent).not.toMatch(/non-scheduled/i);
    expect(saved.mock.calls.at(-1)?.[0].autoScopes).toEqual(["scheduled"]);
  });
  it("supports a fresh standalone MetroCars/MD starting point without changing the three choices or certifying PIP", async () => {
    await act(async () => { root.render(React.createElement(AcordCertificateBuilder, { initialPreset: "metrocars-minimum", onDraftChange: saved })); });
    expect(container.querySelector<HTMLSelectElement>("#acord-preset")?.value).toBe("metrocars-minimum");
    expect(container.querySelector<HTMLSelectElement>("#acord-preset")?.options.length).toBe(3);
    expect(container.querySelector<HTMLSelectElement>("#acord-state")?.value).toBe("MD");
    expect(input("contactName").value).toBe("Jasmine Lane Acosta");
    expect(input("metrocarsRepresentative").value).toBe("");
    expect(input("description").value).toContain("MD");
    expect(input("coverageReference").value).toContain("S0137");
    expect(container.textContent).toContain("No extra coverage or endorsement is inferred");
    await draftPreview();
    const data = mocks.pdf.mock.calls[0][0];
    expect(data.description).toContain("MetroCars self-insured auto liability");
    expect(data.description).not.toMatch(/\bPIP\b|personal injury protection/i);
    expect(data).not.toHaveProperty("pip");
    expect(data).not.toHaveProperty("pipLimit");
    expect(data.naic).toBeUndefined();
    expect(mocks.fresh).not.toHaveBeenCalled();
  });
  it("restores saved inputs instead of overriding them with a standalone initial preset", async () => {
    await act(async () => { root.render(React.createElement(AcordCertificateBuilder, { initialPreset: "metrocars-minimum", initialDraft: complete("klutch-minimum"), onDraftChange: saved })); });
    expect(container.querySelector<HTMLSelectElement>("#acord-preset")?.value).toBe("klutch-minimum");
    expect(input("contactName").value).toBe("TEST PRODUCER CONTACT");
    expect(input("policyNumber").value).toBe("TEST-POLICY");
    expect(checkbox("source").checked).toBe(false);
  });
  it("offers only the two exact Klutch choices when the workspace supplies allowedPresets", async () => {
    await act(async () => { root.render(React.createElement(AcordCertificateBuilder, {
      allowedPresets: ["klutch-fl-uber-black", "klutch-minimum"], onDraftChange: saved,
    })); });
    const preset = container.querySelector<HTMLSelectElement>("#acord-preset")!;
    expect(Array.from(preset.options).map(option => [option.value, option.textContent])).toEqual([
      ["klutch-fl-uber-black", "Klutch Florida Uber Black"], ["klutch-minimum", "Klutch Minimum Limits"],
    ]);
    expect(preset.disabled).toBe(false);
    await change("preset", "klutch-minimum");
    expect(preset.value).toBe("klutch-minimum");
    await click(button("Clear certificate"));
    expect(preset.value).toBe("klutch-minimum");
    expect(Array.from(preset.options).map(option => option.value)).not.toContain("metrocars-minimum");
  });
  it("migrates a persisted MetroCars preset only inside the Klutch workspace and emits the allowed draft", async () => {
    const restrictedMount = async (initialDraft?: unknown) => {
      await act(async () => { root.render(React.createElement(AcordCertificateBuilder, {
        initialDraft, allowedPresets: ["klutch-fl-uber-black", "klutch-minimum"], onDraftChange: saved,
      })); });
    };
    await restrictedMount({ ...complete("metrocars-minimum"), consent: { source: true, authority: true } });
    const preset = container.querySelector<HTMLSelectElement>("#acord-preset")!;
    expect(preset.value).toBe("klutch-fl-uber-black");
    expect(preset.options).toHaveLength(2);
    expect(container.querySelector<HTMLSelectElement>("#acord-state")?.value).toBe("FL");
    expect(input("namedOperator").value).toBe("TEST OPERATOR");
    expect(input("policyNumber").value).toBe("TEST-POLICY");
    expect(input("contactName").value).toBe("TEST PRODUCER CONTACT");
    expect(input("klutch-name")).not.toBeNull();
    expect(input("metrocarsRepresentative")).toBeNull();
    expect(checkbox("source").checked).toBe(false);
    expect(saved.mock.calls.at(-1)?.[0].preset).toBe("klutch-fl-uber-black");
    expect(saved.mock.calls.at(-1)?.[0]).not.toHaveProperty("consent");
    await confirmAll();
    await restrictedMount(saved.mock.calls.at(-1)![0]);
    expect(checkbox("source").checked).toBe(true);
    await restrictedMount({ ...complete("metrocars-minimum"), certificateNumber: "EXTERNAL-METRO" });
    expect(preset.value).toBe("klutch-fl-uber-black");
    expect(input("certificateNumber").value).toBe("EXTERNAL-METRO");
    expect(checkbox("source").checked).toBe(false);
    await click(button("Clear certificate"));
    expect(preset.value).toBe("klutch-fl-uber-black");
    expect(input("policyNumber").value).toBe("");
  });
  it("preserves a saved allowed Klutch preset and changes no facts or coverage limits", async () => {
    const draft = { ...complete("klutch-minimum"), biPerson: "123456", description: "VERIFIED MANUAL NOTE" };
    await act(async () => { root.render(React.createElement(AcordCertificateBuilder, {
      initialDraft: draft, allowedPresets: ["klutch-fl-uber-black", "klutch-minimum"], onDraftChange: saved,
    })); });
    expect(container.querySelector<HTMLSelectElement>("#acord-preset")?.value).toBe("klutch-minimum");
    expect(input("biPerson").value).toBe("123456");
    expect(input("contactName").value).toBe("TEST PRODUCER CONTACT");
    expect(input("description").value).toBe("VERIFIED MANUAL NOTE");
  });
  it("enforces a newly restricted workspace even when its incoming draft fingerprint is unchanged", async () => {
    const draft = complete("metrocars-minimum");
    await mount(draft);
    await act(async () => { root.render(React.createElement(AcordCertificateBuilder, {
      initialDraft: draft, allowedPresets: ["klutch-fl-uber-black", "klutch-minimum"], onDraftChange: saved,
    })); });
    expect(container.querySelector<HTMLSelectElement>("#acord-preset")?.value).toBe("klutch-fl-uber-black");
    expect(saved.mock.calls.at(-1)?.[0].preset).toBe("klutch-fl-uber-black");
  });
  it("keeps the dedicated MetroCars preset locked through stale Klutch restore and resets to MD with no PIP", async () => {
    const lockedMount = async (initialDraft?: unknown) => {
      await act(async () => { root.render(React.createElement(AcordCertificateBuilder, { initialPreset: "metrocars-minimum", lockedPreset: "metrocars-minimum", initialState: "MD", initialDraft, onDraftChange: saved })); });
    };
    await lockedMount(complete("klutch-fl-uber-black"));
    const preset = container.querySelector<HTMLSelectElement>("#acord-preset")!;
    expect(preset.value).toBe("metrocars-minimum"); expect(preset.disabled).toBe(true); expect(preset.options.length).toBe(1);
    expect(container.querySelector<HTMLSelectElement>("#acord-state")?.value).toBe("MD");
    expect(input("insuredOrganization").value).toBe("Metrocars Leasing Corp.");
    expect(input("klutch-name")).toBeNull();
    expect(mocks.hook).toHaveBeenLastCalledWith(false);
    await confirmAll();
    await lockedMount({ ...complete("klutch-minimum"), certificateNumber: "RESTORED-KLUTCH" });
    expect(preset.value).toBe("metrocars-minimum");
    expect(checkbox("source").checked).toBe(false);
    expect(input("klutch-name")).toBeNull();
    await change("state", "TX");
    expect(container.querySelector<HTMLSelectElement>("#acord-state")?.value).toBe("TX");
    await click(button("Clear certificate"));
    expect(preset.value).toBe("metrocars-minimum");
    expect(container.querySelector<HTMLSelectElement>("#acord-state")?.value).toBe("MD");
    expect(input("policyNumber").value).toBe("S0137");
    expect(input("description").value).toContain("MD");
    await draftPreview();
    expect(mocks.pdf.mock.calls[0][0].description).not.toMatch(/\bPIP\b|personal injury protection/i);
    expect(mocks.pdf.mock.calls[0][0].naic).toBeUndefined();
    expect(mocks.fresh).not.toHaveBeenCalled();
  });
  it.each(["klutch-fl-uber-black", "klutch-minimum", "metrocars-minimum"] as const)("prints one concise driver/full-address entry for %s", async preset => {
    await mount({ ...complete(preset), namedOperator: "Synthetic Example Driver", operatorAddress: "100 Example Avenue\nSuite 2\nRockville, MD 20850", description: "Verified manual note" });
    await draftPreview();
    const description = mocks.pdf.mock.calls[0][0].description;
    expect(description.split("\n")[0]).toBe("Driver: Synthetic Example Driver; 100 Example Avenue, Suite 2, Rockville, MD 20850");
    expect(description.match(/Synthetic Example Driver/g)).toHaveLength(1);
    expect(description.match(/100 Example Avenue/g)).toHaveLength(1);
    if (preset === "metrocars-minimum") expect(description).toContain("S0137");
    else expect(description).toContain("Verified manual note");
    expect(description).not.toMatch(/Named operator address|demonstration only|No insurance or Uber approval represented/i);
    expect(description.includes("self-insured auto liability")).toBe(preset === "metrocars-minimum");
  });
  it("locks canonical Klutch attribution and freshly checks before a watermarked incomplete preview", async () => {
    await mount({ ...complete(), handlerName: "FORGED LOGIN", representativeName: "FORGED" });
    expect(input("klutch-name").readOnly).toBe(true);
    expect(input("klutch-name").value).toBe("Approved Representative");
    await draftPreview();
    expect(mocks.fresh).toHaveBeenCalledOnce();
    expect(mocks.pdf).toHaveBeenCalledWith(expect.objectContaining({ representativeName: "Approved Representative", representativeTitle: "Approved Title", naic: "17966" }), expect.objectContaining({ draft: true, missingDetails: expect.arrayContaining([expect.stringContaining("Confirm")]) }));
    expect(container.querySelector("[data-docgen-pdf-preview]")?.getAttribute("aria-label")).toBe("Klutch ACORD 25 PDF preview");
  });
  it("offers a missing-list watermarked draft when final is incomplete, without a manager gate", async () => {
    await mount();
    await click(button("Download final PDF"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Vehicle VIN");
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("no manager approval");
    expect(mocks.pdf).not.toHaveBeenCalled();
    await click(button("Download watermarked draft"));
    expect(mocks.pdf.mock.calls[0][1].draft).toBe(true);
    expect(container.textContent).toContain("Klutch-ACORD-25-Certificate-DRAFT.pdf");
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
  });
  it("requires all confirmations for final and clears them and the PDF on any input edit", async () => {
    await mount(complete());
    await confirmAll();
    await click(button("Download final PDF"));
    expect(mocks.pdf.mock.calls[0][1].draft).toBe(false);
    expect(container.querySelector("[data-docgen-pdf-preview]")).not.toBeNull();
    await change("plate", "EDITED");
    expect(checkbox("source").checked).toBe(false);
    expect(checkbox("scope").checked).toBe(false);
    expect(checkbox("inForce").checked).toBe(false);
    expect(checkbox("authority").checked).toBe(false);
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:certificate-test");
    await click(button("Download final PDF"));
    expect(mocks.pdf).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  });
  it("resets preset assertions, preserves editable facts, and limits state selection to eight states", async () => {
    await mount({ ...complete(), additionalInsured: true, subrogationWaived: true, endorsementReference: "TEST ENDORSEMENT" });
    await confirmAll();
    await change("preset", "metrocars-minimum");
    expect(checkbox("source").checked).toBe(false);
    expect(input("additionalInsured").checked).toBe(false);
    expect(input("subrogationWaived").checked).toBe(false);
    expect(input("endorsementReference").value).toBe("");
    expect(input("namedOperator").value).toBe("TEST OPERATOR");
    expect(container.querySelector<HTMLSelectElement>("#acord-state")?.options.length).toBe(8);
    await change("state", "TX");
    expect(input("biPerson").value).toBe("30000");
    expect(input("biAccident").value).toBe("60000");
    expect(input("propertyDamage").value).toBe("25000");
  });
  it("uses explicit manual MetroCars authority, no login autofill, no NAIC and no MVA insurer", async () => {
    const metro = complete("metrocars-minimum");
    await mount({ ...metro, metrocarsRepresentative: "", metrocarsRepresentativeTitle: "" });
    expect(input("metrocarsRepresentative").value).toBe("");
    expect(mocks.hook).toHaveBeenLastCalledWith(false);
    await change("metrocarsRepresentative", "TEST AUTHORITY");
    await change("metrocarsRepresentativeTitle", "TEST ROLE");
    await confirmAll();
    await click(button("Download final PDF"));
    const data = mocks.pdf.mock.calls[0][0];
    expect(data.representativeName).toBe("TEST AUTHORITY");
    expect(data.representativeTitle).toBe("TEST ROLE");
    expect(data.naic).toBeUndefined();
    expect(data.insurerName).toContain("Self-insured");
    expect(data.selfInsured).toBe(true);
    expect(data.insurerName).not.toContain("MVA");
    expect(mocks.fresh).not.toHaveBeenCalled();
    expect(container.textContent).toContain("MetroCars-ACORD-25-TEST-CERT.pdf");
  });
  it("requires actual endorsement references without creating requested additional-insured or waiver status", async () => {
    await mount(complete());
    await click(input("additionalInsured"));
    await click(input("subrogationWaived"));
    await confirmAll();
    await click(button("Download final PDF"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Actual provision / endorsement reference");
    await click(button("Download watermarked draft"));
    expect(mocks.pdf.mock.calls[0][0].additionalInsured).toBe(false);
    expect(mocks.pdf.mock.calls[0][0].subrogationWaived).toBe(false);
  });
  it("requires explicit documentation for both limit formats and never prints unconfirmed redundant limits", async () => {
    await mount({ ...complete(), limitBasis: "both", combinedSingleLimit: "300000" });
    for (const name of ["source", "scope", "inForce", "authority"]) await click(checkbox(name));
    await click(button("Download final PDF"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("must confirm both CSL and split");
    await click(button("Download watermarked draft"));
    expect(mocks.pdf.mock.calls[0][0].bothLimitsConfirmed).toBe(false);
    expect(mocks.pdf.mock.calls[0][0].combinedSingleLimit).toBeUndefined();
    expect(mocks.pdf.mock.calls[0][0].biPerson).toBeUndefined();
    await click(checkbox("both"));
    await click(button("Download final PDF"));
    expect(mocks.pdf.mock.calls[1][0].bothLimitsConfirmed).toBe(true);
  });
  it("adds sample mode to renderer options without removing draft protection", async () => {
    await mount(complete(), true);
    await draftPreview();
    expect(mocks.pdf.mock.calls[0][1]).toEqual(expect.objectContaining({ sample: true, draft: true }));
    expect(container.textContent).toContain("SAMPLE — NOT VALID");
  });
  it("ignores a late async PDF after editing and keeps a single busy guard", async () => {
    let finish!: (value: unknown) => void;
    mocks.pdf.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await mount(complete());
    await confirmAll();
    await click(button("Download final PDF"));
    expect(button("Download final PDF").disabled).toBe(true);
    await click(button("Download final PDF"));
    expect(mocks.pdf).toHaveBeenCalledOnce();
    await change("certificateNumber", "REPLACED");
    await act(async () => { finish({ bytes: new Uint8Array([1]), warnings: [], filename: "old.pdf", pageCount: 1 }); });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });
  it("ignores a late fresh signoff response after a field edit", async () => {
    let finish!: (value: unknown) => void;
    mocks.fresh.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await mount(complete()); await confirmAll();
    await click(button("Download final PDF"));
    await change("phone", "EDITED");
    await act(async () => { finish({ name: "Approved Representative", title: "Approved Title", revision: 7 }); });
    expect(mocks.pdf).not.toHaveBeenCalled();
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
  });
  it("revokes consent and PDF on signoff revisions and blocks a changed fresh signoff", async () => {
    const draft = complete();
    await mount(draft); await confirmAll(); await click(button("Download final PDF"));
    mocks.revision = 8;
    await mount(draft);
    expect(checkbox("authority").checked).toBe(false);
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    await confirmAll();
    mocks.fresh.mockResolvedValueOnce({ name: "NEW AUTHORITY", title: "NEW TITLE", revision: 9 });
    await click(button("Download final PDF"));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("sign-off changed");
    expect(checkbox("source").checked).toBe(false);
    expect(mocks.pdf).toHaveBeenCalledOnce();
  });
  it("never restores confirmations or locked attribution, and clear pushes only blank inputs to parent", async () => {
    const draft = complete();
    await mount({ ...draft, consent: { source: true, authority: true }, representativeName: "FORGED" });
    expect(checkbox("source").checked).toBe(false);
    await confirmAll(); await click(button("Download final PDF"));
    await mount({ ...draft, certificateNumber: "RESTORED" });
    expect(input("certificateNumber").value).toBe("RESTORED");
    expect(checkbox("source").checked).toBe(false);
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    await click(button("Clear certificate"));
    expect(input("namedOperator").value).toBe("");
    expect(input("producerName").value).toBe("Whip Claims Management");
    expect(input("contactName").value).toBe("Jasmine Lane Acosta");
    expect(input("effectiveDate").value).toBe("");
    expect(input("coverageReference").value).toBe("");
    expect(saved.mock.calls.at(-1)?.[0].namedOperator).toBe("");
    expect(saved.mock.calls.at(-1)?.[0]).not.toHaveProperty("consent");
    expect(input("klutch-name").value).toBe("Approved Representative");
  });
  it("does not treat parent save feedback as a restore or revoke confirmations", async () => {
    await mount(complete());
    const emitted = saved.mock.calls.at(-1)![0];
    await confirmAll();
    await mount(emitted);
    expect(checkbox("source").checked).toBe(true);
  });
  it("handles renderer failures cleanly and permits retry without leaving a stale PDF", async () => {
    mocks.pdf.mockRejectedValueOnce(new Error("Unable to load blank ACORD template. Please retry."));
    await mount(complete()); await confirmAll();
    await click(button("Download final PDF"));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Unable to load blank ACORD template");
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    expect(button("Download final PDF").disabled).toBe(false);
    await click(button("Download final PDF"));
    expect(container.querySelector("[data-docgen-pdf-preview]")).not.toBeNull();
  });
  it("requires ready Klutch signoff even for incomplete drafts", async () => {
    mocks.ready = false;
    await mount();
    await click(button("Preview draft"));
    expect(button("Preview watermarked draft").disabled).toBe(true);
    expect(mocks.fresh).not.toHaveBeenCalled();
    expect(mocks.pdf).not.toHaveBeenCalled();
  });
  it("requires a separate documented Uber combined requirement, not an assumed CSL", async () => {
    await mount({ ...complete("klutch-fl-uber-black"), limitBasis: "split" });
    for (const name of ["source", "scope", "inForce", "authority"]) await click(checkbox(name));
    await click(button("Download final PDF"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("combined BI + PD requirement");
    await click(button("Return to editing"));
    await click(checkbox("uberCombined"));
    await click(button("Download final PDF"));
    expect(mocks.pdf.mock.calls[0][0]).toEqual(expect.objectContaining({ limitBasis: "split", biPerson: "125000", biAccident: "250000", propertyDamage: "50000" }));
    expect(mocks.pdf.mock.calls[0][0].combinedSingleLimit).toBeUndefined();
  });
  it("does not print latent CSL or split amounts after the format selection is cleared", async () => {
    await mount({ ...complete(), combinedSingleLimit: "300000", limitBasis: "" });
    await draftPreview();
    const data = mocks.pdf.mock.calls[0][0];
    expect(data.combinedSingleLimit).toBeUndefined();
    expect(data.biPerson).toBeUndefined();
    expect(data.biAccident).toBeUndefined();
    expect(data.propertyDamage).toBeUndefined();
  });
  it("requires explicit actual-policy CSL documentation rather than using split arithmetic", async () => {
    await mount({ ...complete(), limitBasis: "csl", combinedSingleLimit: "300000" });
    for (const name of ["source", "scope", "inForce", "authority"]) await click(checkbox(name));
    await click(button("Download final PDF"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("expressly states a combined single limit");
    await click(button("Download watermarked draft"));
    expect(mocks.pdf.mock.calls[0][0].combinedSingleLimit).toBeUndefined();
    await click(checkbox("csl"));
    await click(button("Download final PDF"));
    expect(mocks.pdf.mock.calls[1][0].combinedSingleLimit).toBe("300000");
  });
  it("blocks expired-current-day Uber coverage even when the certificate date was within coverage", async () => {
    await mount({ ...complete("klutch-fl-uber-black"), issueDate: "2026-03-01", expirationDate: "2026-10-01" });
    await confirmAll();
    await click(button("Download final PDF"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("currently active in Florida");
    expect(mocks.pdf).not.toHaveBeenCalled();
  });
  it("passes a single vehicle/VIN and single endorsement note with approved RRG branding", async () => {
    await mount({ ...complete(), description: "TEST MANUAL PIP NOTE", endorsementReference: "TEST ENDORSEMENT" });
    await confirmAll(); await click(button("Download final PDF"));
    const data = mocks.pdf.mock.calls[0][0];
    expect(data.insurerName).toBe("Klutch Risk Retention Group");
    expect(data.vin).toBe("1HGCM82633A000001");
    expect(data.vehicle).toBe("2026 TEST MODEL");
    expect(data.description).toContain("TEST MANUAL PIP NOTE");
    expect(data.description).not.toContain(data.vin);
    expect(data.description).not.toContain(data.vehicle);
    expect(data.description).not.toContain("TEST ENDORSEMENT");
    expect(data.endorsementNotes).toBe("TEST ENDORSEMENT");
  });
});

describe("handler-safe ACORD defaults and MetroCars required details", () => {
  it.each(["klutch-fl-uber-black", "klutch-minimum", "metrocars-minimum"] as const)("locks prefilled company and limit fields but permits producer contact for %s", async preset => {
    mocks.user = { id: 2, role: "user" };
    await mount({ ...complete(preset), producerName: "FORGED PRODUCER", insuredOrganization: "FORGED ORGANIZATION", biPerson: "1", propertyDamage: "2", autoScopes: ["any"] });
    for (const key of ["producerName", "producerAddress", "phone", "fax", "email", "insuredOrganization", "insuredOrganizationAddress", "biPerson", "biAccident", "propertyDamage"]) {
      expect(input(key).readOnly, key).toBe(true);
      expect(input(key).className, key).toContain("bg-muted");
    }
    expect(container.querySelector<HTMLSelectElement>("#acord-limitBasis")?.disabled).toBe(true);
    expect(container.querySelector<HTMLFieldSetElement>("fieldset")?.disabled).toBe(true);
    expect(input("producerName").value).toBe("Whip Claims Management");
    expect(input("insuredOrganization").value).not.toBe("FORGED ORGANIZATION");
    expect(input("biPerson").value).not.toBe("1");
    expect(saved.mock.calls.at(-1)?.[0].autoScopes).toEqual(["scheduled"]);
    await change("producerName", "DOM CHANGE");
    expect(saved.mock.calls.at(-1)?.[0].producerName).toBe("Whip Claims Management");
    expect(input("contactName").readOnly).toBe(false);
    await change("contactName", "Fictional Handler Contact");
    await draftPreview();
    expect(mocks.pdf.mock.calls[0][0].contactName).toBe("Fictional Handler Contact");
    expect(mocks.pdf.mock.calls[0][0].producerName).toBe("Whip Claims Management");
  });
  it("preserves native admin edits but revokes them and any prepared output on entry to handler preview", async () => {
    const draft = { ...complete(), producerName: "ADMIN PRODUCER", biPerson: "123456", biAccident: "234567" };
    await mount(draft); await confirmAll(); await click(button("Download final PDF"));
    expect(input("producerName").readOnly).toBe(false);
    expect(input("biPerson").value).toBe("123456");
    mocks.isImpersonating = true;
    await mount(draft);
    expect(input("producerName").readOnly).toBe(true);
    expect(input("producerName").value).toBe("Whip Claims Management");
    expect(input("biPerson").value).toBe("30000");
    expect(input("contactName").value).toBe("TEST PRODUCER CONTACT");
    expect(checkbox("source").checked).toBe(false);
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    mocks.isImpersonating = false;
    await mount(draft);
    expect(input("producerName").readOnly).toBe(false);
    expect(checkbox("source").checked).toBe(false);
  });
  it("highlights the MetroCars member section and requires every vehicle field while the holder remains optional", async () => {
    mocks.user = { id: 2, role: "user" };
    await mount({ ...complete("metrocars-minimum"), holderName: "", holderAddress: "" });
    expect(container.querySelector("#acord-member-title")?.textContent).toContain("Required");
    expect(container.querySelector("#acord-member-help")?.textContent).toContain("member’s full name and full mailing address");
    for (const key of ["namedOperator", "operatorAddress", "vehicleYear", "vehicleMake", "vehicleModel", "vin", "plate"]) {
      expect(input(key).required, key).toBe(true);
      expect(input(key).getAttribute("aria-required"), key).toBe("true");
      expect(input(key).readOnly, key).toBe(false);
    }
    for (const key of ["holderName", "holderAddress"]) {
      expect(input(key).required).toBe(false);
      expect(input(key).readOnly).toBe(false);
    }
    await confirmAll(); await click(button("Download final PDF"));
    expect(mocks.pdf.mock.calls[0][1].draft).toBe(false);
    expect(mocks.pdf.mock.calls[0][0].holderLines).toEqual([]);
    await change("plate", ""); await confirmAll(); await click(button("Download final PDF"));
    expect(mocks.pdf).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("plate");
    await click(button("Return to editing"));
    await change("namedOperator", ""); await change("operatorAddress", "");
    await click(button("Download final PDF"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Named operator");
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Operator address");
  });
  it("uses fixed S0137, no revision, and the shared date in UI, restored drafts and renderer inputs", async () => {
    await mount({ ...complete("metrocars-minimum"), policyNumber: "FORGED", revisionNumber: "FORGED REVISION", issueDate: "1999-01-01", description: "FORGED NOTE", coverageReference: "FORGED SOURCE" });
    expect(input("policyNumber").value).toBe("S0137");
    expect(input("revisionNumber").value).toBe("");
    expect(input("issueDate").value).toBe("2026-02-01");
    expect(input("effectiveDate").value).toBe("2026-02-01");
    expect(input("expirationDate").value).toBe("2027-01-31");
    for (const key of ["policyNumber", "revisionNumber", "issueDate", "effectiveDate", "expirationDate", "description", "coverageReference"]) expect(input(key).readOnly, key).toBe(true);
    await draftPreview();
    const data = mocks.pdf.mock.calls[0][0];
    expect(data.policyNumber).toBe("S0137");
    expect(data.revisionNumber).toBe("");
    expect(data.issueDate).toBe("2026-02-01");
    expect(data.effectiveDate).toBe("2026-02-01");
    expect(data.expirationDate).toBe("2027-01-31");
    expect(data.description).toContain("01/31/2027 at 12:00 a.m.");
    expect(data.description).toContain("S0137");
    expect(data.description).not.toContain("FORGED");
  });
  it("recalculates the locked state-based limits and description without losing member or vehicle facts", async () => {
    mocks.user = { id: 2, role: "user" };
    await mount(complete("metrocars-minimum"));
    await change("state", "VA");
    expect(input("biPerson").value).toBe("50000");
    expect(input("biAccident").value).toBe("100000");
    expect(input("propertyDamage").value).toBe("25000");
    expect(input("description").value).toContain("VA");
    expect(input("description").value).not.toContain("Maryland");
    expect(input("namedOperator").value).toBe("TEST OPERATOR");
    expect(input("vin").value).toBe("1HGCM82633A000001");
    expect(input("issueDate").value).toBe("2026-02-01");
    await click(button("Clear certificate"));
    expect(input("contactName").value).toBe("Jasmine Lane Acosta");
    expect(input("policyNumber").value).toBe("S0137");
    expect(input("producerName").value).toBe("Whip Claims Management");
    expect(input("namedOperator").value).toBe("");
    expect(input("vin").value).toBe("");
  });
  it("never substitutes today or a saved issue date when the shared date is pending, and still offers a draft", async () => {
    mocks.metroDate = "";
    await mount(complete("metrocars-minimum"));
    expect(input("issueDate").value).toBe("");
    expect(container.querySelector("#acord-shared-date-status")?.textContent).toContain("awaiting confirmation");
    await confirmAll(); await click(button("Download final PDF"));
    expect(mocks.pdf).not.toHaveBeenCalled();
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Certificate date");
    await click(button("Download watermarked draft"));
    expect(mocks.pdf.mock.calls[0][0].issueDate).toBe("");
    expect(mocks.pdf.mock.calls[0][1].draft).toBe(true);
  });
  it("discards a pending admin PDF when handler preview begins", async () => {
    let finish!: (value: unknown) => void;
    mocks.pdf.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const draft = complete();
    await mount(draft); await confirmAll(); await click(button("Download final PDF"));
    mocks.isImpersonating = true; await mount(draft);
    await act(async () => { finish({ bytes: new Uint8Array([1]), warnings: [], filename: "old.pdf", pageCount: 1 }); });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
  });
});
