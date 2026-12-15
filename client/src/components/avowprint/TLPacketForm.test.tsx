// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  calculateTL,
  emptyAttachments,
  initialTLDraft,
  tlDraftSchema,
  type AttachmentSelection,
  type AvowAsset,
  type TLDraft,
} from "@shared/avowprint";
import { buildTLContent, tlEditableKeys } from "@shared/tlSettlementContent";
import TLPacketForm, {
  privateAssetURL,
  validateTLUpload,
  focusTLPacketIssue,
  type TLPacketFormProps,
} from "./TLPacketForm";

// Fictional inputs, in-memory files and callback spies only. No database, provider,
// storage, email, source PDFs or network requests are used by this suite.
const sample = (patch: Partial<TLDraft> = {}): TLDraft => ({
  ...initialTLDraft("2026-12-01"),
  claimantName: "Synthetic Claimant",
  street: "10 Example Street",
  city: "Example City",
  state: "MD",
  zip: "00000",
  claimantEmail: "claimant@example.invalid",
  salutation: "Ms. Sample",
  claimNumber: "SYNTHETIC-FULL-000123-2026",
  dateOfLoss: "2026-11-01",
  vehicle: "2020 Example Model Trim",
  vin: "1HGCM82633A004352",
  operatorName: "Synthetic Operator",
  adjustedValue: "2557.65",
  taxRate: "6.625",
  dmvFee: "50.00",
  salvage: "700.00",
  ...patch,
});
const asset = (
  id: string,
  slot: AvowAsset["slot"] = "license",
  mimeType = "image/png"
): AvowAsset => ({
  id,
  slot,
  filename: `${id}.${mimeType === "application/pdf" ? "pdf" : "png"}`,
  mimeType,
  size: 2048,
  pages: mimeType === "application/pdf" ? 3 : 1,
  sha256: "synthetic-hash",
  url: `/api/avowprint/artifacts/${id}`,
  createdAt: 0,
});
let root: Root;
let container: HTMLDivElement;
let props: TLPacketFormProps;
let latestDraft: TLDraft;
let latestAttachments: AttachmentSelection;
const input = (name: string) =>
  container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const labelInput = (text: string) => {
  const label = Array.from(container.querySelectorAll("label")).find(item =>
    item.textContent?.startsWith(text)
  );
  return label?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    "input, textarea"
  )!;
};
const button = (name: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    item => item.textContent?.trim() === name
  )!;
const zone = (slot: string) =>
  container
    .querySelector<HTMLElement>(`[data-upload-slot="${slot}"]`)!
    .closest("section")!;
async function render(controlled = true) {
  function Harness() {
    const [value, setValue] = useState(props.value);
    const [attachments, setAttachments] = useState(props.attachments);
    latestDraft = value;
    latestAttachments = attachments;
    return (
      <TLPacketForm
        {...props}
        value={value}
        attachments={attachments}
        onChange={next => {
          props.onChange(next);
          setValue(next);
        }}
        onAttachmentsChange={next => {
          props.onAttachmentsChange(next);
          setAttachments(next);
        }}
      />
    );
  }
  await act(async () =>
    root.render(controlled ? <Harness /> : <TLPacketForm {...props} />)
  );
}
async function change(
  element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  value: string
) {
  await act(async () => {
    const prototype =
      element.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : element.tagName === "TEXTAREA"
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      element,
      value
    );
    element.dispatchEvent(
      new Event(element.tagName === "SELECT" ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
}
async function drop(slot: string, files: File[]) {
  await act(async () => {
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { files } });
    container
      .querySelector(`[data-upload-slot="${slot}"]`)!
      .dispatchEvent(event);
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  props = {
    value: sample(),
    onChange: vi.fn(),
    assets: [],
    attachments: emptyAttachments(),
    onAttachmentsChange: vi.fn(),
    onUpload: vi.fn().mockResolvedValue(undefined),
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("TL source-first workflow", () => {
  it("collects all four source zones first, inserts optional CCC review next, then shows packet details", async () => {
    props.prefill = (
      <section aria-label="Synthetic CCC review">
        02 CCC review insertion
      </section>
    );
    await render();
    const form = container.querySelector(
      '[aria-label="Total loss packet form"]'
    )!;
    const sources = form.firstElementChild!;
    const prefill = container.querySelector(
      '[aria-label="Synthetic CCC review"]'
    )!;
    const details = input("claimNumber").closest("section")!;
    expect(sources.querySelector("h2")?.textContent).toBe(
      "Packet source documents"
    );
    expect(
      Array.from(
        sources.querySelectorAll<HTMLElement>("[data-upload-slot]")
      ).map(item => item.dataset.uploadSlot)
    ).toEqual(["ccc", "license", "registration", "title", "document"]);
    expect(sources.nextElementSibling).toBe(prefill);
    expect(prefill.nextElementSibling).toBe(details);
    expect(details.textContent).toContain("Packet details");
    expect(sources.contains(input("claimState"))).toBe(true);
    expect(container.querySelectorAll('[name="claimState"]')).toHaveLength(1);
    expect(sources.textContent).toContain("Supplied authentic Maryland");
    expect(sources.querySelector("details")?.textContent).not.toContain(
      "Supplied authentic Maryland"
    );
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onUpload).not.toHaveBeenCalled();
  });

  it("keeps every non-Maryland POA source control upfront exactly once without duplicating packet details", async () => {
    props.value = sample({
      claimState: "NJ",
      poaMode: "uploaded",
      poaFormName: "Synthetic state form",
      poaFormNumber: "SYN-123",
    });
    props.prefill = <section aria-label="Synthetic CCC review" />;
    await render();
    const sources = container.querySelector(
      '[aria-label="Total loss packet form"]'
    )!.firstElementChild!;
    for (const name of ["claimState", "poaFormName", "poaFormNumber"]) {
      expect(container.querySelectorAll(`[name="${name}"]`)).toHaveLength(1);
      expect(sources.contains(input(name))).toBe(true);
      expect(input(name).closest("details")).toBeNull();
    }
    expect(container.querySelectorAll('[data-upload-slot="poa"]')).toHaveLength(
      1
    );
    expect(sources.contains(zone("poa"))).toBe(true);
    expect(container.querySelectorAll("[data-upload-slot]")).toHaveLength(6);
    expect(container.querySelectorAll('[name="vehicleMake"]')).toHaveLength(1);
    expect(sources.contains(input("vehicleMake"))).toBe(false);
  });

  it("supports omission and later insertion of prefill without remounting source or detail controls", async () => {
    await render(false);
    const sourceInput = zone("ccc").querySelector("input")!;
    const claimNumber = input("claimNumber");
    const form = container.querySelector(
      '[aria-label="Total loss packet form"]'
    )!;
    expect(form.firstElementChild?.nextElementSibling).toBe(
      claimNumber.closest("section")
    );
    props.prefill = <section aria-label="Synthetic CCC review" />;
    await render(false);
    expect(zone("ccc").querySelector("input")).toBe(sourceInput);
    expect(input("claimNumber")).toBe(claimNumber);
    props.prefill = undefined;
    await render(false);
    expect(zone("ccc").querySelector("input")).toBe(sourceInput);
    expect(input("claimNumber")).toBe(claimNumber);
  });

  it("retains missing-source notes, selected-source DOM, co-owner data and focus through unrelated manual edits", async () => {
    props.value = sample({
      hasCoOwner: true,
      coOwnerName: "Synthetic Co-owner",
      coOwnerEmail: "coowner@example.invalid",
      unavailable: {
        ccc: "Reviewed report unavailable",
        license: "",
        registration: "",
        title: "",
      },
    });
    props.assets = [asset("synthetic-license")];
    props.attachments.license = ["synthetic-license"];
    props.prefill = (
      <section aria-label="Synthetic CCC review">
        Manual entry remains available
      </section>
    );
    await render();
    const retained = zone("license").querySelector("details")!;
    retained.open = true;
    const note = zone("ccc").querySelector("textarea")!;
    const selectedSource = zone("license").querySelector("li")!;
    const coOwner = input("coOwnerName");
    const state = input("claimState");
    const claimant = input("claimantName");
    claimant.focus();
    await change(claimant, "Revised Synthetic Claimant");
    expect(input("claimantName")).toBe(claimant);
    expect(document.activeElement).toBe(claimant);
    expect(input("claimState")).toBe(state);
    expect(input("coOwnerName")).toBe(coOwner);
    expect(zone("ccc").querySelector("textarea")).toBe(note);
    expect(note.value).toBe("Reviewed report unavailable");
    expect(zone("license").querySelector("li")).toBe(selectedSource);
    expect(zone("license").querySelector("details")).toBe(retained);
    expect(retained.open).toBe(true);
    expect(latestAttachments.license).toEqual(["synthetic-license"]);
    expect(latestDraft.coOwnerEmail).toBe("coowner@example.invalid");
    expect(
      container.querySelector('[aria-label="Packet validation issues"]')
        ?.textContent
    ).toContain("upload files or mark unavailable");
    expect(input("claimantName").disabled).toBe(false);
    expect(props.onUpload).not.toHaveBeenCalled();
  });
});

describe("TL exact calculation contract", () => {
  it("subtracts variant 2 salvage before tax and never includes DMV fees", async () => {
    props.value = sample({ variant: "2", dmvFee: "invalid-but-irrelevant" });
    expect(calculateTL(props.value)).toMatchObject({
      value: 255765,
      salvage: 70000,
      taxable: 185765,
      tax: 12307,
      fee: 0,
      total: 198072,
    });
    await render();
    const summary = container.querySelector(
      '[aria-label="Exact settlement summary"]'
    )!;
    expect(summary.textContent).toContain("$1,857.65");
    expect(summary.textContent).toContain("$123.07");
    expect(summary.textContent).toContain("$1,980.72");
    expect(summary.textContent).toContain("($700.00)");
    expect(summary.textContent).not.toContain("DMV fee");
    expect(input("dmvFee")).toBeNull();
    expect(input("salvage").type).toBe("text");
  });
  it.each(["1", "3", "4"] as const)(
    "adds value, half-up tax and fee in variant %s",
    async variant => {
      props.value = sample({
        variant,
        adjustedValue: "0.05",
        taxRate: "10",
        dmvFee: "1.00",
        salvage: "9999999",
      });
      expect(calculateTL(props.value)).toMatchObject({
        taxable: 5,
        tax: 1,
        fee: 100,
        total: 106,
        salvage: 0,
      });
      await render();
      expect(
        container.querySelector('[aria-label="Exact settlement summary"]')
          ?.textContent
      ).toContain("$1.06");
      expect(input("dmvFee").type).toBe("text");
      expect(input("salvage")).toBeNull();
    }
  );
  it.each(["1e3", "-5", "12.345", "12abc", ".50"])(
    "does not silently parse invalid money %s",
    async adjustedValue => {
      props.value = sample({ adjustedValue });
      await render();
      expect(
        container.querySelector('[aria-label="Exact settlement summary"]')
      ).toBeNull();
      expect(container.textContent).toContain("at most two decimals");
      expect(props.onChange).not.toHaveBeenCalled();
    }
  );
  it("does not infer tax when claim state changes", async () => {
    await render();
    await change(input("claimState"), "NJ");
    expect(latestDraft.taxRate).toBe("6.625");
    expect(container.textContent).toContain("No state tax rate is chosen");
    expect(labelInput("Reviewed claim-specific tax rate").inputMode).toBe(
      "decimal"
    );
  });
});

describe("TL controlled fields and variants", () => {
  it("emits a complete new draft without mutating props or making requests", async () => {
    await render(false);
    const before = structuredClone(props.value);
    await change(input("handlerName"), "Monique Scott");
    expect(props.onChange).toHaveBeenCalledWith({
      ...before,
      handlerName: "Monique Scott",
    });
    expect(props.value).toEqual(before);
    expect(input("handlerName").value).toBe("Giovanni Cabrera");
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    expect(props.onUpload).not.toHaveBeenCalled();
  });
  it("provides four exact shared variants, distinct release fields, and conditional storage", async () => {
    await render();
    const select = input("variant") as unknown as HTMLSelectElement;
    expect(select.options.length).toBe(4);
    expect(input("operatorName").value).toBe("Synthetic Operator");
    expect(input("storageFacility")).toBeNull();
    await change(select, "4");
    expect(input("storageFacility")).not.toBeNull();
    await change(
      input("storageFacility"),
      "Synthetic Facility, 20 Example Street"
    );
    await change(select, "1");
    expect(input("storageFacility")).toBeNull();
    expect(latestDraft.storageFacility).toContain("Synthetic Facility");
    expect(latestDraft.operatorName).toBe("Synthetic Operator");
  });
  it("has visible labels and focusable controls, collapsed advanced sections, and nonblocking errors", async () => {
    props.value = initialTLDraft("2026-12-01");
    await render();
    for (const element of Array.from(
      container.querySelectorAll<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >("input, select, textarea")
    )) {
      expect(element.id).toBeTruthy();
      expect(
        container.querySelector(`label[for="${element.id}"]`)
      ).not.toBeNull();
    }
    input("claimantName").focus();
    expect(document.activeElement).toBe(input("claimantName"));
    expect(
      Array.from(container.querySelectorAll("details")).some(item => !item.open)
    ).toBe(true);
    expect(
      container.querySelector('[aria-label="Packet validation issues"]')
        ?.textContent
    ).toContain("Claimant name is required.");
    await change(input("claimantName"), "Synthetic Name");
    expect(latestDraft.claimantName).toBe("Synthetic Name");
    expect(button("Generate")).toBeUndefined();
  });
  it("uses authentic Maryland identity and leaves fixed names and title-clerk execution noneditable", async () => {
    await render();
    expect(container.textContent).toContain("VR-470 (12-25)");
    expect(container.textContent).toContain("Whip Inc - Samantha Stone");
    expect(container.textContent).toContain(
      "execution capacity and date remain blank"
    );
    expect(input("poaFormName")).toBeNull();
    expect(container.querySelector('[data-upload-slot="poa"]')).toBeNull();
    expect(container.querySelector('input[value="Samantha Stone"]')).toBeNull();
    for (const name of ["vehicleMake", "modelYear", "titleNumber", "mileage"])
      expect(input(name)).not.toBeNull();
    expect(input("coOwnerName")).toBeNull();
    await click(input("notActualMileage"));
    expect(latestDraft.notActualMileage).toBe(true);
    await click(input("excessMileage"));
    expect(latestDraft.excessMileage).toBe(true);
  });
  it("lets the sender enter a distinct Maryland representative email without changing the fixed representative or adding a letter signature", async () => {
    await render();
    expect(input("poaRepresentativeEmail").value).toBe("");
    expect(input("poaRepresentativeEmail").type).toBe("email");
    expect(container.textContent).toContain("Owners never sign these boxes.");
    await change(
      input("poaRepresentativeEmail"),
      "representative@example.test"
    );
    expect(latestDraft.poaRepresentativeEmail).toBe(
      "representative@example.test"
    );
    expect(latestDraft.handlerName).toBe(props.value.handlerName);
    expect(container.querySelector('input[value="Samantha Stone"]')).toBeNull();
    await click(input("differentPoa"));
    expect(input("poaRepresentativeEmail")).toBeNull();
    expect(latestDraft.poaRepresentativeEmail).toBe(
      "representative@example.test"
    );
    await click(input("differentPoa"));
    expect(input("poaRepresentativeEmail").value).toBe(
      "representative@example.test"
    );
    await change(input("poaRepresentativeEmail"), "");
    expect(latestDraft.poaRepresentativeEmail).toBe("");
    expect(latestDraft.handlerName).toBe(props.value.handlerName);
  });
  it("requires an actual approved form when explicitly choosing uploaded mode on a non-Maryland claim", async () => {
    await render();
    await change(input("claimState"), "NJ");
    expect(latestDraft.poaMode).toBe("maryland");
    await click(input("differentPoa"));
    expect(input("differentPoa").checked).toBe(true);
    expect(input("differentPoa").disabled).toBe(false);
    expect(input("poaFormNumber")).not.toBeNull();
    expect(latestDraft.poaMode).toBe("uploaded");
    expect(input("poaFormNumber").value).toBe("VR-470 (12-25)");
    expect(container.textContent).toContain(
      "Maryland VR-470 cannot be relabeled"
    );
    expect(
      container
        .querySelector('[data-upload-slot="poa"] input')
        ?.getAttribute("multiple")
    ).toBeNull();
    expect(container.textContent).toContain(
      "place appropriate signing/text fields later"
    );
    await change(input("poaFormName"), "Synthetic Approved Form");
    await change(input("poaFormNumber"), "SYNTHETIC-123");
    expect(latestDraft.poaFormNumber).toBe("SYNTHETIC-123");
  });
});

describe("TL deliberate selected-state POA choice and historical preservation", () => {
  it.each(["NJ", "VA", "CA"])(
    "allows saved explicit genuine Maryland choice in %s without state/form blockers or rewriting it",
    async claimState => {
      props.value = sample({ claimState });
      await render();
      expect(input("differentPoa").checked).toBe(false);
      expect(input("differentPoa").disabled).toBe(false);
      expect(labelInput("Use a different POA (upload required)")).toBe(
        input("differentPoa")
      );
      expect(latestDraft.poaMode).toBe("maryland");
      expect(container.textContent).toContain("Supplied authentic Maryland");
      expect(container.querySelector('[data-upload-slot="poa"]')).toBeNull();
      expect(container.textContent).not.toContain(
        "one actual approved state POA PDF upload is required"
      );
      expect(container.textContent).not.toContain(
        "Selected-state POA choice needs review"
      );
      expect(button("Apply selected-state POA choice")).toBeUndefined();
      expect(
        container.querySelector<HTMLTextAreaElement>('[name="edits.release6"]')!
          .value
      ).toContain(
        claimState === "NJ"
          ? "New Jersey"
          : claimState === "VA"
            ? "Virginia"
            : "California"
      );
      expect(props.onChange).not.toHaveBeenCalled();
      expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    }
  );
  it("explicitly selects genuine Maryland on a non-Maryland claim and preserves it through reload and state changes", async () => {
    props.value = sample({
      claimState: "NJ",
      poaMode: "uploaded",
      poaFormName: "Synthetic approved form",
      poaFormNumber: "SYN-1",
      state: "CA",
      coOwnerState: "VA",
      edits: {
        middle: "Literal negotiated POA wording",
        release4: "Manual contract",
      },
    });
    props.assets = [asset("retained-poa", "poa", "application/pdf")];
    props.attachments.poa = ["retained-poa"];
    fillMissingSourceNotes();
    const before = structuredClone(props.value);
    await render();
    expect(input("differentPoa").disabled).toBe(false);
    await click(input("differentPoa"));
    expect(latestDraft).toEqual({
      ...before,
      poaMode: "maryland",
      poaFormName: "Restricted Power of Attorney",
      poaFormNumber: "VR-470 (12-25)",
    });
    expect(latestAttachments.poa).toEqual(["retained-poa"]);
    expect(container.textContent).toContain(
      "remove any uploaded POA selection"
    );
    expect(container.textContent).not.toContain(
      "Selected-state POA choice needs review"
    );
    await click(button("Remove uploaded POA selection — keep originals"));
    expect(latestAttachments.poa).toEqual([]);
    expect(props.assets).toHaveLength(1);
    expect(
      container.querySelector('[aria-label="Packet validation issues"]')
    ).toBeNull();
    props.value = tlDraftSchema.parse(JSON.parse(JSON.stringify(latestDraft)));
    props.attachments = structuredClone(latestAttachments);
    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    await render();
    expect(input("differentPoa").checked).toBe(false);
    await change(input("claimState"), "VA");
    expect(latestDraft.poaMode).toBe("maryland");
    expect(latestDraft.poaFormNumber).toBe("VR-470 (12-25)");
    expect(latestDraft.edits).toEqual(before.edits);
    expect(latestDraft.state).toBe("CA");
    expect(latestDraft.coOwnerState).toBe("VA");
    expect(latestDraft.taxRate).toBe(before.taxRate);
    expect(latestDraft.dmvFee).toBe(before.dmvFee);
    expect(
      container.querySelector<HTMLTextAreaElement>('[name="edits.release6"]')!
        .value
    ).toContain("State of Virginia");
    expect(props.onUpload).not.toHaveBeenCalled();
  });
  it.each(["maryland", "uploaded"] as const)(
    "explicit state selection preserves saved %s mode and every other field/selection",
    async poaMode => {
      props.value = sample({
        poaMode,
        edits: { middle: "Literal edited POA paragraph" },
        coOwnerName: "Cached Owner",
      });
      props.attachments.poa = poaMode === "uploaded" ? ["saved-poa"] : [];
      props.assets = [asset("saved-poa", "poa", "application/pdf")];
      const before = structuredClone(props.value),
        selections = structuredClone(props.attachments);
      await render();
      await change(input("claimState"), "NJ");
      expect(latestDraft).toEqual({
        ...before,
        claimState: "NJ",
      });
      expect(latestAttachments).toEqual(selections);
      expect(input("differentPoa").checked).toBe(poaMode === "uploaded");
      await change(input("claimState"), "MD");
      expect(latestDraft).toEqual({ ...before, claimState: "MD" });
      expect(latestAttachments).toEqual(selections);
      expect(input("differentPoa").checked).toBe(poaMode === "uploaded");
      expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    }
  );
  it("requires an uploaded PDF in explicit uploaded mode even for Maryland claims", async () => {
    props.value = sample({
      claimState: "MD",
      poaMode: "uploaded",
      poaFormName: "Synthetic approved form",
      poaFormNumber: "SYN-1",
    });
    await render();
    expect(input("differentPoa").checked).toBe(true);
    expect(container.textContent).toContain(
      "one actual approved state POA PDF upload is required"
    );
    expect(zone("poa")).not.toBeNull();
    expect(container.textContent).toContain(
      "place appropriate signing/text fields later"
    );
    props.assets = [asset("saved-poa", "poa", "application/pdf")];
    await render();
    await click(
      zone("poa").querySelector(
        'button[aria-label="Select saved-poa.pdf for packet"]'
      )!
    );
    expect(latestAttachments.poa).toEqual(["saved-poa"]);
    expect(container.textContent).not.toContain(
      "one actual approved state POA PDF upload is required"
    );
  });
  it.each(["MD", "NJ"])(
    "renders legacy %s drafts without rewriting their original POA selection",
    async claimState => {
      props.value = sample({ claimState });
      delete props.value.poaMode;
      const before = structuredClone(props.value);
      await render();
      expect(input("differentPoa").checked).toBe(claimState !== "MD");
      expect(latestDraft).toEqual(before);
      expect(Object.hasOwn(latestDraft, "poaMode")).toBe(false);
      expect(container.textContent).toContain(
        "retains its original state-based POA choice"
      );
      expect(props.onChange).not.toHaveBeenCalled();
    }
  );
  it("explicit Maryland state selection restores authentic form metadata without discarding an uploaded original", async () => {
    props.value = sample({
      claimState: "NJ",
      poaFormName: "Synthetic approved form",
      poaFormNumber: "SYN-1",
    });
    delete props.value.poaMode;
    props.assets = [asset("saved-poa", "poa", "application/pdf")];
    props.attachments.poa = ["saved-poa"];
    const before = structuredClone(props.value),
      selections = structuredClone(props.attachments);
    await render();
    await change(input("claimState"), "MD");
    expect(latestDraft).toEqual({
      ...before,
      claimState: "MD",
      poaMode: "maryland",
      poaFormName: "Restricted Power of Attorney",
      poaFormNumber: "VR-470 (12-25)",
    });
    expect(latestAttachments).toEqual(selections);
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "remove any uploaded POA selection"
    );
    await click(button("Remove uploaded POA selection — keep originals"));
    expect(latestAttachments.poa).toEqual([]);
    expect(props.assets).toHaveLength(1);
    props.value = tlDraftSchema.parse(JSON.parse(JSON.stringify(latestDraft)));
    props.attachments = structuredClone(latestAttachments);
    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    await render();
    expect(input("differentPoa").checked).toBe(false);
    await change(input("claimState"), "VA");
    expect(latestDraft.poaMode).toBe("maryland");
  });
  it("lets a legacy Maryland draft explicitly lock in Maryland before later state edits", async () => {
    delete props.value.poaMode;
    await render();
    await click(button("Use supplied Maryland form"));
    expect(latestDraft.poaMode).toBe("maryland");
    await change(input("claimState"), "VA");
    expect(input("differentPoa").checked).toBe(false);
  });
  it.each(["2", "3", "4"] as const)(
    "changes only jurisdiction for an inactive legacy POA in variant %s",
    async variant => {
      props.value = sample({
        variant,
        storageFacility: "Synthetic Facility",
        poaFormName: "Cached original form",
        poaFormNumber: "CACHED-1",
        mileage: "cached-invalid",
      });
      delete props.value.poaMode;
      props.attachments.poa = ["missing-cached-poa"];
      const before = structuredClone(props.value);
      await render();
      await change(input("claimState"), "NJ");
      expect(latestDraft).toEqual({ ...before, claimState: "NJ" });
      expect(Object.hasOwn(latestDraft, "poaMode")).toBe(false);
      expect(latestAttachments.poa).toEqual(["missing-cached-poa"]);
      expect(input("differentPoa")).toBeNull();
      expect(props.onAttachmentsChange).not.toHaveBeenCalled();
      expect(props.onUpload).not.toHaveBeenCalled();
    }
  );
  it("persists an uploaded choice across reload and a subsequent claim-state change", async () => {
    await render();
    await click(input("differentPoa"));
    await change(input("poaFormName"), "Synthetic approved form");
    await change(input("poaFormNumber"), "SYN-1");
    props.value = tlDraftSchema.parse(JSON.parse(JSON.stringify(latestDraft)));
    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    await render();
    expect(input("differentPoa").checked).toBe(true);
    await change(input("claimState"), "MD");
    expect(latestDraft.poaMode).toBe("uploaded");
    expect(latestDraft.poaFormNumber).toBe("SYN-1");
    expect(input("poaFormNumber").value).toBe("SYN-1");
  });
  it("disables POA changes in a disabled form", async () => {
    props.disabled = true;
    await render();
    await click(input("differentPoa"));
    expect(input("differentPoa").disabled).toBe(true);
    expect(props.onChange).not.toHaveBeenCalled();
  });
});

describe("TL co-owner information", () => {
  const coOwner = {
    coOwnerName: "Synthetic Co-owner",
    coOwnerEmail: "coowner@example.invalid",
    coOwnerStreet: "20 Other Example Street",
    coOwnerCity: "Other City",
    coOwnerState: "NJ",
    coOwnerZip: "11111",
  };
  const keys = Object.keys(coOwner) as (keyof typeof coOwner)[];

  it("shows a prominent opt-in after claimant mailing without adding draft defaults on render", async () => {
    delete props.value.hasCoOwner;
    delete props.value.coOwnerEmail;
    await render();
    const toggle = input("hasCoOwner");
    expect(toggle.checked).toBe(false);
    expect(toggle.closest("details")).toBeNull();
    expect(toggle.closest("section")?.textContent).toContain(
      "Claim & claimant"
    );
    expect(
      toggle.closest("fieldset")?.previousElementSibling?.textContent
    ).toContain("Claimant mailing");
    expect(labelInput("Yes, this vehicle has a co-owner")).toBe(toggle);
    expect(input("coOwnerName")).toBeNull();
    expect(latestDraft.hasCoOwner).toBeUndefined();
    expect(props.onChange).not.toHaveBeenCalled();
    expect(labelInput("Claimant email").type).toBe("email");
  });

  it.each([
    "coOwnerName",
    "coOwnerStreet",
    "coOwnerCity",
    "coOwnerState",
    "coOwnerZip",
  ] as const)(
    "infers legacy co-owner data from %s without replacing missing hasCoOwner",
    async key => {
      props.value = sample({ [key]: coOwner[key] });
      delete props.value.hasCoOwner;
      delete props.value.coOwnerEmail;
      await render();
      expect(input("hasCoOwner").checked).toBe(true);
      expect(input("coOwnerEmail").value).toBe("");
      expect(input(key).value).toBe(coOwner[key]);
      expect(latestDraft.hasCoOwner).toBeUndefined();
      expect(props.onChange).not.toHaveBeenCalled();
      await change(input("coOwnerEmail"), coOwner.coOwnerEmail);
      expect(latestDraft.hasCoOwner).toBeUndefined();
      expect(latestDraft.coOwnerEmail).toBe(coOwner.coOwnerEmail);
    }
  );

  it("requires one co-owner's legal name, email and full address only while selected", async () => {
    await render();
    await click(input("hasCoOwner"));
    expect(latestDraft.hasCoOwner).toBe(true);
    for (const key of keys) {
      expect(container.querySelectorAll(`[name="${key}"]`)).toHaveLength(1);
      expect(input(key).required).toBe(true);
      expect(input(key).closest("details")).toBeNull();
    }
    expect(input("coOwnerEmail").type).toBe("email");
    expect(input("coOwnerEmail").maxLength).toBe(320);
    expect(container.textContent).toContain(
      "Both owners must sign the settlement letter, general release and power of attorney."
    );
    const issues = container.querySelector(
      '[aria-label="Packet validation issues"]'
    )!;
    expect(issues.textContent).toContain(
      "Co-owner full legal name is required."
    );
    expect(issues.textContent).toContain("valid co-owner email");
    await change(input("coOwnerEmail"), "invalid-email");
    expect(issues.textContent).toContain("valid co-owner email");
    await click(input("hasCoOwner"));
    expect(input("coOwnerEmail")).toBeNull();
    expect(issues.textContent).not.toContain("co-owner email");
  });

  it("honors explicit off, retaining all details through off/on and unrelated edits", async () => {
    props.value = sample({
      ...coOwner,
      hasCoOwner: false,
      edits: { opening: "Synthetic literal wording" },
    });
    const before = structuredClone(props.value);
    await render();
    expect(input("hasCoOwner").checked).toBe(false);
    expect(input("coOwnerName")).toBeNull();
    expect(container.textContent).toContain(
      "Saved co-owner information is retained when unchecked"
    );
    await change(input("handlerName"), "Monique Scott");
    await click(input("hasCoOwner"));
    for (const key of keys) expect(input(key).value).toBe(coOwner[key]);
    await click(input("hasCoOwner"));
    expect(latestDraft.hasCoOwner).toBe(false);
    for (const key of keys) expect(latestDraft[key]).toBe(coOwner[key]);
    await click(input("hasCoOwner"));
    for (const key of keys) expect(input(key).value).toBe(coOwner[key]);
    expect(latestDraft.edits).toEqual(before.edits);
    expect(latestDraft.handlerName).toBe("Monique Scott");
    expect(props.value).toEqual(before);
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    expect(props.onUpload).not.toHaveBeenCalled();
  });

  it("copies claimant mailing once without changing either owner's identity or other data", async () => {
    props.value = sample({ ...coOwner, hasCoOwner: true });
    await render();
    await click(button("Use claimant mailing address"));
    expect(latestDraft).toEqual({
      ...props.value,
      coOwnerStreet: props.value.street,
      coOwnerCity: props.value.city,
      coOwnerState: props.value.state,
      coOwnerZip: props.value.zip,
    });
    await change(input("street"), "30 Revised Claimant Street");
    expect(latestDraft.coOwnerStreet).toBe(props.value.street);
    expect(latestDraft.coOwnerName).toBe(coOwner.coOwnerName);
    expect(latestDraft.coOwnerEmail).toBe(coOwner.coOwnerEmail);
  });

  it("locks the co-owner toggle, details and address copy while externally disabled", async () => {
    props.value = sample({ ...coOwner, hasCoOwner: true });
    props.disabled = true;
    await render();
    for (const key of ["hasCoOwner", ...keys])
      expect(input(key).disabled).toBe(true);
    expect(button("Use claimant mailing address").disabled).toBe(true);
    await click(input("hasCoOwner"));
    await click(button("Use claimant mailing address"));
    await change(input("coOwnerName"), "Ignored busy update");
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it("locks co-owner details during an attachment upload and preserves them on completion", async () => {
    props.value = sample({ ...coOwner, hasCoOwner: true });
    let finish!: () => void;
    props.onUpload = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    await render();
    await drop("ccc", [
      new File(["synthetic"], "source.pdf", { type: "application/pdf" }),
    ]);
    for (const key of ["hasCoOwner", ...keys])
      expect(input(key).disabled).toBe(true);
    expect(button("Use claimant mailing address").disabled).toBe(true);
    await click(input("hasCoOwner"));
    expect(latestDraft.hasCoOwner).toBe(true);
    await act(async () => finish());
    expect(input("hasCoOwner").disabled).toBe(false);
    for (const key of keys) expect(latestDraft[key]).toBe(coOwner[key]);
  });
});

describe("TL independent attachment selection", () => {
  it("shows four independent zones and metadata, thumbnails and safe PDF links", async () => {
    const image = asset("license-one"),
      pdf = asset("ccc-one", "ccc", "application/pdf");
    props.assets = [image, pdf];
    props.attachments = {
      ...emptyAttachments(),
      license: [image.id],
      ccc: [pdf.id],
    };
    await render();
    expect(container.querySelectorAll("[data-upload-slot]")).toHaveLength(5);
    const img = zone("license").querySelector("img")!;
    expect(img.getAttribute("src")).toBe(image.url);
    expect(img.alt).toContain(image.filename);
    expect(zone("ccc").textContent).toContain("3 pages · 2 KB");
    expect(zone("ccc").textContent).toContain(pdf.id);
    const link = zone("ccc").querySelector("a")!;
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
    expect(link.getAttribute("href")).toBe(pdf.url);
    expect(
      zone("ccc").querySelector("input[type=file]")?.getAttribute("accept")
    ).not.toContain("image");
  });
  it("removes and reselects originals without deleting assets or changing another slot", async () => {
    const one = asset("license-one"),
      two = asset("license-two"),
      title = asset("title-one", "title");
    props.assets = [one, two, title];
    props.attachments = {
      ...emptyAttachments(),
      license: [one.id],
      title: [title.id],
    };
    await render();
    await click(
      zone("license").querySelector<HTMLButtonElement>(
        `[aria-label="Remove ${one.filename} from packet"]`
      )!
    );
    expect(latestAttachments.license).toEqual([]);
    expect(latestAttachments.title).toEqual([title.id]);
    expect(props.assets).toHaveLength(3);
    expect(zone("license").textContent).toContain("Retained originals (2)");
    await click(
      zone("license").querySelector<HTMLButtonElement>(
        `[aria-label="Select ${one.filename} for packet"]`
      )!
    );
    await click(
      zone("license").querySelector<HTMLButtonElement>(
        `[aria-label="Select ${two.filename} for packet"]`
      )!
    );
    expect(latestAttachments.license).toEqual([one.id, two.id]);
    expect(props.onUpload).not.toHaveBeenCalled();
  });
  it("marks unavailable, clears only selection, requires a note, and selecting an original clears the flag/note", async () => {
    const original = asset("license-one");
    props.assets = [original];
    props.attachments.license = [original.id];
    await render();
    await click(
      zone("license").querySelector<HTMLInputElement>('input[type="checkbox"]')!
    );
    expect(latestAttachments.license).toEqual([]);
    expect(props.assets).toEqual([original]);
    let note = zone("license").querySelector("textarea")!;
    expect(note.required).toBe(true);
    expect(note.getAttribute("aria-invalid")).toBe("true");
    await change(note, "Synthetic source not provided after review");
    expect(latestDraft.unavailable.license).toContain("not provided");
    await change(input("claimNumber"), "SYNTHETIC-EDITED");
    expect(latestDraft.unavailable.license).toContain("not provided");
    await click(
      zone("license").querySelector<HTMLButtonElement>(
        `[aria-label="Select ${original.filename} for packet"]`
      )!
    );
    expect(latestDraft.unavailable.license).toBe("");
    expect(latestAttachments.license).toEqual([original.id]);
    expect(zone("license").querySelector("textarea")).toBeNull();
  });
  it("passes multiple CCC PDFs to its parent and locks all zones/form controls while upload is pending", async () => {
    let finish!: () => void;
    props.onUpload = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    await render();
    const files = [
      new File(["synthetic-one"], "one.pdf", { type: "application/pdf" }),
      new File(["synthetic-two"], "two.pdf", { type: "application/pdf" }),
    ];
    await drop("ccc", files);
    expect(props.onUpload).toHaveBeenCalledWith("ccc", files);
    expect(input("claimNumber").disabled).toBe(true);
    for (const control of Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="file"]')
    ))
      expect(control.disabled).toBe(true);
    await drop("license", [
      new File(["synthetic"], "license.png", { type: "image/png" }),
    ]);
    expect(props.onUpload).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(input("claimNumber").disabled).toBe(false);
    // No optimistic IDs are invented; authoritative replacement is parent-owned.
    expect(latestAttachments.ccc).toEqual([]);
  });
  it("supports file picker and keeps unavailable notes/selections when the parent upload fails", async () => {
    props.value.unavailable.ccc = "Synthetic reviewed unavailable reason";
    props.onUpload = vi
      .fn()
      .mockRejectedValue(new Error("Synthetic upload failure"));
    await render();
    const picker =
      zone("ccc").querySelector<HTMLInputElement>('input[type="file"]')!;
    const files = [
      new File(["synthetic"], "replacement.pdf", { type: "application/pdf" }),
    ];
    await act(async () => {
      Object.defineProperty(picker, "files", {
        configurable: true,
        value: files,
      });
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(props.onUpload).toHaveBeenCalledWith("ccc", files);
    expect(zone("ccc").querySelector('[role="alert"]')?.textContent).toContain(
      "Synthetic upload failure"
    );
    expect(latestDraft.unavailable.ccc).toBe(
      "Synthetic reviewed unavailable reason"
    );
    expect(latestAttachments.ccc).toEqual([]);
  });
  it("rejects invalid CCC photos before calling upload, and honors external disabled state", async () => {
    await render();
    await drop("ccc", [
      new File(["synthetic"], "bad.png", { type: "image/png" }),
    ]);
    expect(props.onUpload).not.toHaveBeenCalled();
    expect(zone("ccc").textContent).toContain("PDF files only");
    props.disabled = true;
    await render(false);
    await drop("license", [
      new File(["synthetic"], "okay.png", { type: "image/png" }),
    ]);
    expect(props.onUpload).not.toHaveBeenCalled();
    expect(input("claimNumber").disabled).toBe(true);
  });
  it("does not embed public, javascript or cross-origin URLs", () => {
    expect(
      privateAssetURL({ url: "/api/avowprint/artifacts/synthetic-123" })
    ).toBe("/api/avowprint/artifacts/synthetic-123");
    for (const url of [
      "https://foreign.invalid/api/avowprint/artifacts/test",
      "javascript:alert(1)",
      "//foreign.invalid/test",
      "/public/test.png",
      "/api/avowprint/artifacts/test?token=public",
    ])
      expect(privateAssetURL({ url })).toBeNull();
  });
});

describe("TL upload limits", () => {
  const file = (
    name = "synthetic.pdf",
    size = 1,
    type = "application/pdf"
  ) => ({ name, size, type });
  it("enforces 50 MB per file, 100 MB per request and 20 files without allocating large data", () => {
    expect(
      validateTLUpload("ccc", [file("big.pdf", 50 * 1024 * 1024 + 1)])
    ).toContain("50 MB");
    expect(
      validateTLUpload(
        "ccc",
        Array.from({ length: 3 }, () => file("x.pdf", 40 * 1024 * 1024))
      )
    ).toContain("100 MB");
    expect(
      validateTLUpload(
        "ccc",
        Array.from({ length: 21 }, () => file())
      )
    ).toContain("20 files");
    expect(
      validateTLUpload("ccc", [
        file("a.pdf", 50 * 1024 * 1024),
        file("b.pdf", 50 * 1024 * 1024),
      ])
    ).toBeNull();
    expect(
      validateTLUpload("title", [file("x.webp", 1, "image/webp")])
    ).toBeNull();
    expect(
      validateTLUpload("ccc", [file("x.webp", 1, "image/webp")])
    ).toContain("PDF files only");
    expect(validateTLUpload("poa", [file(), file()])).toContain(
      "exactly one PDF"
    );
    expect(
      validateTLUpload("license", [file("x.svg", 1, "image/svg+xml")])
    ).toContain("JPEG, PNG or WebP");
    expect(validateTLUpload("ccc", [file("empty.pdf", 0)])).toContain(
      "Empty files"
    );
  });
});

describe("TL literal wording overrides", () => {
  it("shows all full shared defaults without manufacturing overrides", async () => {
    await render();
    const defaults = buildTLContent({ ...props.value, edits: {} });
    for (const key of tlEditableKeys)
      expect(
        container.querySelector<HTMLTextAreaElement>(`[name="edits.${key}"]`)!
          .value
      ).toBe(defaults[key]);
    expect(latestDraft.edits).toEqual({});
    expect(props.onChange).not.toHaveBeenCalled();
    expect(container.textContent).toContain("explicit overflow check");
  });
  it("records only the edited key and keeps it literal when independent math or variant fields change", async () => {
    await render();
    const original = buildTLContent(props.value).value;
    await change(
      container.querySelector<HTMLTextAreaElement>('[name="edits.value"]')!,
      `${original} Synthetic reviewed wording.`
    );
    expect(Object.keys(latestDraft.edits)).toEqual(["value"]);
    expect(latestDraft.adjustedValue).toBe("2557.65");
    await change(input("adjustedValue"), "5000.00");
    await change(input("variant") as unknown as HTMLSelectElement, "3");
    expect(latestDraft.edits.value).toBe(
      `${original} Synthetic reviewed wording.`
    );
    expect(
      container.querySelector<HTMLTextAreaElement>('[name="edits.value"]')!
        .value
    ).toContain("$2,557.65");
    expect(container.textContent).toContain(
      "does not update automatically with claim data"
    );
    expect(
      container.querySelector('[aria-label="Exact settlement summary"]')!
        .textContent
    ).toContain("$5,381.25");
    await click(button("Reset all wording to built defaults"));
    expect(latestDraft.edits).toEqual({});
    expect(
      container.querySelector<HTMLTextAreaElement>('[name="edits.value"]')!
        .value
    ).toContain("$5,000.00");
    expect(latestDraft.adjustedValue).toBe("5000.00");
  });
  it("removes an override when its text is restored to the exact built default", async () => {
    await render();
    const area = container.querySelector<HTMLTextAreaElement>(
      '[name="edits.opening"]'
    )!;
    const original = area.value;
    await change(area, "Synthetic replacement");
    expect(latestDraft.edits.opening).toBe("Synthetic replacement");
    await change(area, original);
    expect(latestDraft.edits).toEqual({});
  });
});

const titleReturnSection = () =>
  container.querySelector<HTMLElement>(
    '[aria-label="Title return & shipping label"]'
  )!;
const labelPicker = () => input("shippingLabel");
const shippingPDF = (name = "synthetic-label.pdf") =>
  new File(["synthetic shipping label"], name, { type: "application/pdf" });
async function browseLabel(files: File[]) {
  const picker = labelPicker();
  await act(async () => {
    Object.defineProperty(picker, "files", {
      configurable: true,
      value: files,
    });
    picker.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("TL title return and shipping label", () => {
  it("defaults new drafts to enabled and shows honest missing-label guidance without rewriting on mount", async () => {
    expect(initialTLDraft("2026-12-01").titleReturnInstructions).toBe(true);
    props.value.unavailable = {
      ccc: "Reviewed missing CCC",
      license: "Reviewed missing license",
      registration: "Reviewed missing registration",
      title: "Reviewed missing title",
    };
    const before = structuredClone(props.value);
    await render();
    expect(input("titleReturnInstructions").checked).toBe(true);
    expect(titleReturnSection().textContent).toContain(
      "No shipping label selected. Preview is allowed"
    );
    expect(titleReturnSection().textContent).toContain("no label is enclosed");
    expect(titleReturnSection().textContent).toContain(
      "contact the claim handler"
    );
    expect(titleReturnSection().querySelector('[role="alert"]')).toBeNull();
    expect(
      container.querySelector('[aria-label="Packet validation issues"]')
    ).toBeNull();
    expect(latestDraft).toEqual(before);
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    expect(props.onUpload).not.toHaveBeenCalled();
  });

  it("keeps a historical absent flag off until an explicit user change, preserving manual wording and all selections", async () => {
    delete props.value.titleReturnInstructions;
    props.value.edits = {
      middle: "Historical manual disposition instructions",
    };
    props.attachments.title = ["saved-title"];
    props.assets = [asset("saved-title", "title")];
    const before = structuredClone(props.value),
      selections = structuredClone(props.attachments);
    await render();
    expect(input("titleReturnInstructions").checked).toBe(false);
    expect(input("titleReturnInstructions").disabled).toBe(false);
    expect(labelPicker().disabled).toBe(true);
    expect(titleReturnSection().textContent).toContain("Enable it explicitly");
    expect(Object.hasOwn(latestDraft, "titleReturnInstructions")).toBe(false);
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    await click(input("titleReturnInstructions"));
    expect(latestDraft).toEqual({ ...before, titleReturnInstructions: true });
    expect(latestAttachments).toEqual(selections);
    expect(props.onChange).toHaveBeenCalledTimes(1);
    expect(labelPicker().disabled).toBe(false);
  });

  it.each(["drop", "browse"])(
    "passes the actual single File to native document upload by %s, with no inferred source ID",
    async method => {
      await render();
      expect(labelPicker().getAttribute("accept")).toBe(".pdf,application/pdf");
      expect(labelPicker().multiple).toBe(false);
      const file = shippingPDF();
      if (method === "drop") await drop("document", [file]);
      else await browseLabel([file]);
      expect(props.onUpload).toHaveBeenCalledTimes(1);
      expect(props.onUpload).toHaveBeenCalledWith("document", [file]);
      expect(vi.mocked(props.onUpload).mock.calls[0][1][0]).toBe(file);
      expect(latestAttachments.document).toEqual([]);
      expect(props.onAttachmentsChange).not.toHaveBeenCalled();
      expect(titleReturnSection().textContent).toContain(
        "No shipping label selected"
      );
      expect(titleReturnSection().textContent).not.toContain("Source ID:");
    }
  );

  it.each([
    ["image.png", "image/png"],
    ["wrong.pdf", "image/png"],
    ["wrong.txt", "application/pdf"],
    ["wrong.pdf.exe", "application/pdf"],
  ])(
    "rejects non-PDF extension/MIME combination %s / %s before upload",
    async (name, type) => {
      await render();
      await drop("document", [new File(["synthetic"], name, { type })]);
      expect(
        titleReturnSection().querySelector('[role="alert"]')?.textContent
      ).toContain("PDF files only");
      expect(props.onUpload).not.toHaveBeenCalled();
      expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    }
  );

  it("rejects multiple, empty and oversized actual Files without losing existing selections", async () => {
    const original = asset("saved-label", "document", "application/pdf");
    props.assets = [original, asset("saved-license")];
    props.attachments.document = [original.id];
    props.attachments.license = ["saved-license"];
    const before = structuredClone(props.attachments);
    await render();
    await browseLabel([shippingPDF("one.pdf"), shippingPDF("two.pdf")]);
    expect(titleReturnSection().textContent).toContain(
      "requires exactly one PDF"
    );
    await drop("document", [
      new File([], "empty.pdf", { type: "application/pdf" }),
    ]);
    expect(titleReturnSection().textContent).toContain("Empty files");
    const large = shippingPDF("large.pdf");
    Object.defineProperty(large, "size", { value: 50 * 1024 * 1024 + 1 });
    await drop("document", [large]);
    expect(titleReturnSection().textContent).toContain("50 MB or smaller");
    expect(latestAttachments).toEqual(before);
    expect(props.onUpload).not.toHaveBeenCalled();
  });

  it("accepts an uppercase PDF extension with absent browser MIME and the exact 50 MB boundary", async () => {
    await render();
    const file = new File(["synthetic"], "LABEL.PDF", { type: "" });
    Object.defineProperty(file, "size", { value: 50 * 1024 * 1024 });
    await browseLabel([file]);
    expect(props.onUpload).toHaveBeenCalledTimes(1);
    expect(props.onUpload).toHaveBeenCalledWith("document", [file]);
    expect(titleReturnSection().querySelector('[role="alert"]')).toBeNull();
  });

  it("retains an existing label, unrelated sources, notes and manual edits on upload failure", async () => {
    const original = asset("saved-label", "document", "application/pdf");
    props.assets = [original, asset("saved-license")];
    props.attachments.document = [original.id];
    props.attachments.license = ["saved-license"];
    props.value.unavailable.ccc = "Reviewed historical CCC note";
    props.value.edits = {
      instructions: "Literal manual acceptance instructions",
    };
    props.onUpload = vi
      .fn()
      .mockRejectedValue(new Error("Synthetic label upload failure"));
    const before = structuredClone(props.value),
      selections = structuredClone(props.attachments);
    await render();
    await browseLabel([shippingPDF("replacement.pdf")]);
    expect(
      titleReturnSection().querySelector('[role="alert"]')?.textContent
    ).toContain("Synthetic label upload failure");
    expect(latestAttachments).toEqual(selections);
    expect(latestDraft).toEqual(before);
    expect(titleReturnSection().textContent).toContain(original.filename);
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    expect(props.onChange).not.toHaveBeenCalled();
    expect(labelPicker().disabled).toBe(false);
  });

  it("uses only the parent-supplied successful DTO's exact ID, filename and pages", async () => {
    const saved = {
      ...asset("server-exact-id-42", "document", "application/pdf"),
      filename: "reviewed-label.pdf",
      pages: 2,
    };
    const unrelated = asset("saved-license");
    props.attachments.license = [unrelated.id];
    function SavedDTOHarness() {
      const [assets, setAssets] = useState([unrelated]);
      const [attachments, setAttachments] = useState(props.attachments);
      latestAttachments = attachments;
      return (
        <TLPacketForm
          {...props}
          assets={assets}
          attachments={attachments}
          onUpload={async (slot, files) => {
            await props.onUpload(slot, files);
            setAssets([unrelated, saved]);
            setAttachments(current => ({ ...current, document: [saved.id] }));
          }}
          onAttachmentsChange={next => {
            props.onAttachmentsChange(next);
            setAttachments(next);
          }}
        />
      );
    }
    await act(async () => root.render(<SavedDTOHarness />));
    const file = shippingPDF("local-name-never-an-id.pdf");
    await drop("document", [file]);
    expect(latestAttachments.document).toEqual([saved.id]);
    expect(latestAttachments.license).toEqual([unrelated.id]);
    expect(titleReturnSection().textContent).toContain(
      "Source ID: server-exact-id-42"
    );
    expect(titleReturnSection().textContent).toContain("reviewed-label.pdf");
    expect(titleReturnSection().textContent).toContain("2 pages · 2 KB");
    expect(titleReturnSection().textContent).not.toContain(
      "No shipping label selected"
    );
    expect(titleReturnSection().textContent).not.toContain(
      "local-name-never-an-id"
    );
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
  });

  it("removes and reuses one retained original with private source links, preserving unrelated selections", async () => {
    const original = asset("saved-label", "document", "application/pdf");
    const other = asset("other-label", "document", "application/pdf");
    props.assets = [original, other, asset("saved-license")];
    props.attachments.document = [original.id];
    props.attachments.license = ["saved-license"];
    await render();
    const link = titleReturnSection().querySelector<HTMLAnchorElement>(
      `a[aria-label="Open ${original.filename} in a new tab"]`
    )!;
    expect(link.getAttribute("href")).toBe(original.url);
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
    await click(button("Remove shipping label selection"));
    expect(latestAttachments.document).toEqual([]);
    expect(props.onAttachmentsChange).toHaveBeenCalledWith({
      ...props.attachments,
      document: [],
    });
    await click(
      titleReturnSection().querySelector(
        `button[aria-label="Select ${original.filename} for packet"]`
      )!
    );
    expect(latestAttachments.document).toEqual([original.id]);
    await click(
      titleReturnSection().querySelector(
        `button[aria-label="Select ${other.filename} for packet"]`
      )!
    );
    expect(latestAttachments.document).toEqual([other.id]);
    expect(latestAttachments.license).toEqual(["saved-license"]);
    expect(props.assets).toHaveLength(3);
    expect(props.onUpload).not.toHaveBeenCalled();
  });

  it("keeps an admitted PDF selectable when native filename truncation removes its extension", async () => {
    const original = {
      ...asset("native-truncated-label", "document", "application/pdf"),
      filename: `${"a".repeat(237)}.pdf`.slice(0, 240),
    };
    expect(/\.pdf$/i.test(original.filename)).toBe(false);
    props.assets = [original];
    props.attachments.document = [original.id];
    await render();
    expect(titleReturnSection().textContent).not.toContain("not a valid PDF");
    await click(button("Remove shipping label selection"));
    expect(latestAttachments.document).toEqual([]);
    const select = titleReturnSection().querySelector<HTMLButtonElement>(
      `button[aria-label="Select ${original.filename} for packet"]`
    )!;
    expect(select.disabled).toBe(false);
    await click(select);
    expect(latestAttachments.document).toEqual([original.id]);
    expect(titleReturnSection().textContent).toContain(
      "Source ID: native-truncated-label"
    );
    expect(props.assets).toEqual([original]);
    expect(props.onUpload).not.toHaveBeenCalled();
  });

  it("never opens an unsafe shipping-label URL and rejects retained non-PDF sources for selection", async () => {
    const unsafe = {
      ...asset("unsafe-label", "document", "application/pdf"),
      url: "https://foreign.invalid/label.pdf",
    };
    const image = asset("not-a-label", "document");
    props.assets = [unsafe, image];
    props.attachments.document = [unsafe.id];
    await render();
    expect(titleReturnSection().querySelector("a")?.getAttribute("href")).toBe(
      image.url
    );
    expect(
      titleReturnSection().querySelector(
        'a[aria-label="Open unsafe-label.pdf in a new tab"]'
      )
    ).toBeNull();
    expect(titleReturnSection().textContent).toContain(
      "Private source link unavailable"
    );
    expect(
      titleReturnSection().querySelector<HTMLButtonElement>(
        `button[aria-label="Select ${image.filename} for packet"]`
      )!.disabled
    ).toBe(true);
    await click(
      titleReturnSection().querySelector(
        `button[aria-label="Select ${image.filename} for packet"]`
      )!
    );
    expect(latestAttachments.document).toEqual([unsafe.id]);
    await click(button("Remove shipping label selection"));
    expect(latestAttachments.document).toEqual([]);
  });

  it("blocks generation after disabling instructions without silently discarding the selected label", async () => {
    const original = asset("saved-label", "document", "application/pdf");
    props.assets = [original];
    props.attachments.document = [original.id];
    props.value.edits = { middle: "Manual historical text" };
    await render();
    await click(input("titleReturnInstructions"));
    expect(latestDraft.titleReturnInstructions).toBe(false);
    expect(latestDraft.edits).toEqual(props.value.edits);
    expect(latestAttachments.document).toEqual([original.id]);
    expect(labelPicker().disabled).toBe(true);
    expect(
      titleReturnSection().querySelector('[role="alert"]')?.textContent
    ).toContain("enable title-return instructions or remove");
    expect(button("Remove shipping label selection").disabled).toBe(false);
    expect(
      container.querySelector('[aria-label="Packet validation issues"]')
        ?.textContent
    ).toContain("Shipping label requires variant 1");
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    await click(button("Remove shipping label selection"));
    expect(latestAttachments.document).toEqual([]);
    expect(titleReturnSection().querySelector('[role="alert"]')).toBeNull();
    expect(props.assets).toEqual([original]);
    expect(
      titleReturnSection()
        .querySelector<HTMLAnchorElement>("a")
        ?.getAttribute("href")
    ).toBe(original.url);
  });

  it.each(["2", "3", "4"] as const)(
    "retains options and sources when switching to inapplicable variant %s and makes removal explicit",
    async variant => {
      const original = asset("saved-label", "document", "application/pdf");
      props.assets = [original];
      props.attachments.document = [original.id];
      props.value.edits = { middle: "Literal variant-independent manual text" };
      await render();
      await change(input("variant") as unknown as HTMLSelectElement, variant);
      expect(latestDraft.titleReturnInstructions).toBe(true);
      expect(latestDraft.edits).toEqual(props.value.edits);
      expect(latestAttachments.document).toEqual([original.id]);
      expect(input("titleReturnInstructions").disabled).toBe(true);
      expect(labelPicker().disabled).toBe(true);
      expect(titleReturnSection().textContent).toContain(
        "Variants 2–4 do not add a title-return page or shipping label"
      );
      expect(titleReturnSection().textContent).not.toContain(
        "sign the original title"
      );
      expect(titleReturnSection().textContent).not.toContain(
        "No shipping label selected"
      );
      expect(
        titleReturnSection().querySelector('[role="alert"]')?.textContent
      ).toContain("Generation is blocked");
      expect(button("Remove shipping label selection").disabled).toBe(false);
      await drop("document", [shippingPDF()]);
      expect(props.onUpload).not.toHaveBeenCalled();
      expect(props.onAttachmentsChange).not.toHaveBeenCalled();
      await click(button("Remove shipping label selection"));
      expect(latestAttachments.document).toEqual([]);
      expect(props.assets).toEqual([original]);
      await change(input("variant") as unknown as HTMLSelectElement, "1");
      expect(input("titleReturnInstructions").checked).toBe(true);
      expect(labelPicker().disabled).toBe(false);
    }
  );

  it.each(["2", "3", "4"] as const)(
    "does not mutate an absent historical flag on inapplicable variant %s at mount",
    async variant => {
      props.value = sample({ variant });
      delete props.value.titleReturnInstructions;
      const before = structuredClone(props.value);
      await render();
      expect(latestDraft).toEqual(before);
      expect(input("titleReturnInstructions").checked).toBe(false);
      expect(input("titleReturnInstructions").disabled).toBe(true);
      expect(titleReturnSection().querySelector('[role="alert"]')).toBeNull();
      expect(props.onChange).not.toHaveBeenCalled();
      expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    }
  );

  it.each(["missing", "wrong-slot"])(
    "shows missing/mismatched source %s in the existing validation issues with explicit removal",
    async id => {
      props.assets = [asset("wrong-slot", "title", "application/pdf")];
      props.attachments.document = [id];
      await render();
      expect(titleReturnSection().textContent).toContain(
        `Selected shipping-label source ${id} is missing or in a mismatched slot`
      );
      expect(
        container.querySelector('[aria-label="Packet validation issues"]')
          ?.textContent
      ).toContain("Shipping label has a missing or mismatched selected source");
      await click(button("Remove missing selection"));
      expect(latestAttachments.document).toEqual([]);
      expect(props.assets).toHaveLength(1);
    }
  );

  it("shows blockers for selected invalid or multiple labels instead of claiming their inclusion", async () => {
    props.assets = [
      asset("label-image", "document"),
      asset("good-label", "document", "application/pdf"),
    ];
    props.attachments.document = ["label-image", "good-label"];
    await render();
    expect(titleReturnSection().textContent).toContain(
      "Select only one shipping-label PDF before generating"
    );
    expect(titleReturnSection().textContent).toContain(
      "selected shipping label is not a valid PDF"
    );
    const issues = container.querySelector(
      '[aria-label="Packet validation issues"]'
    )!.textContent;
    expect(issues).toContain("Select only one shipping-label PDF");
    expect(issues).toContain("Shipping label must be one actual PDF");
    await click(button("Remove shipping label selection"));
    expect(latestAttachments.document).toEqual([]);
    expect(props.assets).toHaveLength(2);
  });

  it("gates label uploads, toggle, removal and source selection with the same disabled form state", async () => {
    const selected = asset("saved-label", "document", "application/pdf");
    const retained = asset("retained-label", "document", "application/pdf");
    props.assets = [selected, retained];
    props.attachments.document = [selected.id];
    props.disabled = true;
    await render();
    expect(input("titleReturnInstructions").disabled).toBe(true);
    expect(labelPicker().disabled).toBe(true);
    expect(button("Remove shipping label selection").disabled).toBe(true);
    await click(input("titleReturnInstructions"));
    await click(button("Remove shipping label selection"));
    await click(
      titleReturnSection().querySelector(
        `button[aria-label="Select ${retained.filename} for packet"]`
      )!
    );
    await browseLabel([shippingPDF()]);
    await drop("document", [shippingPDF()]);
    expect(props.onUpload).not.toHaveBeenCalled();
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    expect(
      titleReturnSection()
        .querySelector<HTMLAnchorElement>("a")!
        .getAttribute("href")
    ).toBeNull();
  });

  it("prevents same-turn duplicate label uploads and cross-slot uploads while pending", async () => {
    let finish!: () => void;
    props.onUpload = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    props.assets = [asset("saved-label", "document", "application/pdf")];
    props.attachments.document = ["saved-label"];
    await render();
    const file = shippingPDF();
    await act(async () => {
      for (let i = 0; i < 2; i++) {
        const event = new Event("drop", { bubbles: true, cancelable: true });
        Object.defineProperty(event, "dataTransfer", {
          value: { files: [file] },
        });
        container
          .querySelector('[data-upload-slot="document"]')!
          .dispatchEvent(event);
      }
    });
    expect(props.onUpload).toHaveBeenCalledTimes(1);
    expect(props.onUpload).toHaveBeenCalledWith("document", [file]);
    expect(input("titleReturnInstructions").disabled).toBe(true);
    expect(input("claimNumber").disabled).toBe(true);
    expect(button("Remove shipping label selection").disabled).toBe(true);
    expect(titleReturnSection().textContent).toContain("Saving shipping label");
    await drop("ccc", [shippingPDF("ccc.pdf")]);
    await browseLabel([shippingPDF("second.pdf")]);
    await click(input("titleReturnInstructions"));
    await click(button("Remove shipping label selection"));
    expect(props.onUpload).toHaveBeenCalledTimes(1);
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    expect(props.onChange).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(labelPicker().disabled).toBe(false);
    expect(latestAttachments.document).toEqual(["saved-label"]);
  });

  it("keeps title-return content labeled, keyboard-accessible and shrinkable with long filenames and IDs", async () => {
    const long = {
      ...asset(`label-${"x".repeat(100)}`, "document", "application/pdf"),
      filename: `${"Long shipping label filename ".repeat(12)}.pdf`,
    };
    props.assets = [long];
    props.attachments.document = [long.id];
    await render();
    const section = titleReturnSection();
    expect(section.className).toContain("min-w-0");
    expect(
      section.querySelector('[data-upload-slot="document"]')!.className
    ).toContain("min-w-0");
    expect(labelPicker().className).toContain("w-full min-w-0");
    for (const control of [input("titleReturnInstructions"), labelPicker()]) {
      expect(
        section.querySelector(`label[for="${control.id}"]`)
      ).not.toBeNull();
      const describedBy = control.getAttribute("aria-describedby")!;
      expect(document.getElementById(describedBy)).not.toBeNull();
      control.focus();
      expect(document.activeElement).toBe(control);
    }
    expect(section.textContent).toContain(
      "printed seller / owner signature labels"
    );
    expect(section.textContent).toContain("co-owner signatures");
    expect(section.textContent).toContain(
      "buyer, dealer and lien areas untouched"
    );
    expect(section.textContent).toContain(
      "No return address, tracking, postage or deadline is guessed"
    );
    expect(section.textContent).toContain(
      "verified and appended by the server"
    );
    expect(section.querySelector("li p")!.className).toContain("break-words");
    expect(section.textContent).toContain(long.filename);
    const order = container.querySelector(
      '[aria-label="Total loss packet form"]'
    )!.firstElementChild!.textContent;
    expect(order).toContain(
      "title → title-return instructions → selected shipping-label PDF (if provided)"
    );
  });
});

const issueButton = (target: string) =>
  container.querySelector<HTMLButtonElement>(
    `[data-tl-issue-target="${target}"]`
  )!;
const fillMissingSourceNotes = () => {
  props.value.unavailable = {
    ccc: "Reviewed missing CCC",
    license: "Reviewed missing license",
    registration: "Reviewed missing registration",
    title: "Reviewed missing title",
  };
};

describe("TL urgent disposition and selected-state corrections", () => {
  it.each(["2", "3", "4"] as const)(
    "does not require or expose stale POA controls for disposition %s and restores them intact",
    async variant => {
      props.value = sample({
        variant,
        claimState: "NJ",
        poaMode: "uploaded",
        poaFormName: "",
        poaFormNumber: "",
        mileage: "invalid cached miles",
        poaRepresentativeEmail: "invalid cached representative",
        vehicleMake: "Cached make",
        notActualMileage: true,
        storageFacility: "Synthetic storage address",
      });
      props.attachments.poa = ["missing-cached-poa"];
      fillMissingSourceNotes();
      const before = structuredClone(props.value),
        selections = structuredClone(props.attachments);
      await render();
      for (const key of [
        "differentPoa",
        "poaFormName",
        "poaFormNumber",
        "mileage",
        "vehicleMake",
        "poaRepresentativeEmail",
        "notActualMileage",
      ])
        expect(input(key)).toBeNull();
      expect(container.querySelector('[data-upload-slot="poa"]')).toBeNull();
      expect(container.textContent).not.toContain("Power of attorney source");
      expect(container.textContent).not.toContain("Mileage must");
      expect(container.textContent).not.toContain(
        "approved state POA PDF upload is required"
      );
      expect(latestDraft).toEqual(before);
      expect(latestAttachments).toEqual(selections);
      expect(props.onChange).not.toHaveBeenCalled();
      expect(props.onAttachmentsChange).not.toHaveBeenCalled();
      await change(input("variant"), "1");
      expect(input("vehicleMake").value).toBe("Cached make");
      expect(input("mileage").value).toBe("invalid cached miles");
      expect(input("notActualMileage").checked).toBe(true);
      expect(container.textContent).toContain("Mileage must");
      expect(latestAttachments.poa).toEqual(["missing-cached-poa"]);
      await change(input("variant"), variant);
      expect(input("mileage")).toBeNull();
      expect(latestDraft.poaRepresentativeEmail).toBe(
        "invalid cached representative"
      );
    }
  );

  it("uses one accessible 51-state/DC selector and changes only jurisdiction on explicit selection", async () => {
    props.value = sample({
      state: "CA",
      coOwnerState: "VA",
      hasCoOwner: true,
      coOwnerName: "Second Owner",
      coOwnerEmail: "second@example.invalid",
      coOwnerStreet: "Other street",
      coOwnerCity: "Other city",
      coOwnerZip: "11111",
      edits: {
        release4: "Reviewed manual contract",
        opening: "Manual report statement",
      },
    });
    props.assets = [asset("kept-title", "title")];
    props.attachments.title = ["kept-title"];
    const before = structuredClone(props.value),
      selections = structuredClone(props.attachments);
    await render();
    const select = input("claimState") as unknown as HTMLSelectElement;
    expect(select.tagName).toBe("SELECT");
    expect(select.options).toHaveLength(51);
    expect(container.querySelectorAll('[name="claimState"]')).toHaveLength(1);
    expect(select.options[8].textContent).toContain("District of Columbia");
    await change(select, "NJ");
    expect(latestDraft).toEqual({
      ...before,
      claimState: "NJ",
    });
    expect(latestAttachments).toEqual(selections);
    expect(
      container.querySelector<HTMLTextAreaElement>('[name="edits.release6"]')!
        .value
    ).toContain("State of New Jersey");
    expect(input("poaFormNumber")).toBeNull();
    expect(container.textContent).toContain("VR-470 (12-25)");
    expect(container.textContent).not.toContain(
      "Maryland VR-470 cannot be relabeled"
    );
    await change(select, "DC");
    expect(latestDraft.state).toBe("CA");
    expect(latestDraft.coOwnerState).toBe("VA");
    expect(latestDraft.street).toBe(before.street);
    expect(latestDraft.taxRate).toBe(before.taxRate);
    expect(latestDraft.dmvFee).toBe(before.dmvFee);
    expect(
      container.querySelector<HTMLTextAreaElement>('[name="edits.release6"]')!
        .value
    ).toContain("District of Columbia");
    expect(latestDraft.edits).toEqual(before.edits);
  });

  it.each(["Maryland", " md ", "Puerto Rico", "Legacy unknown state"])(
    "renders historical state %s explicitly without writing on mount",
    async claimState => {
      props.value = sample({ claimState });
      const before = structuredClone(props.value);
      await render();
      expect(latestDraft).toEqual(before);
      expect(props.onChange).not.toHaveBeenCalled();
      const select = input("claimState") as unknown as HTMLSelectElement;
      if (["Maryland", " md "].includes(claimState))
        expect(select.value).toBe("MD");
      else {
        expect(select.selectedOptions[0].textContent).toContain(claimState);
        expect(select.getAttribute("aria-invalid")).toBe("true");
      }
    }
  );

  it("reports stale literal state-bearing contracts and opens both release details without overwriting them", async () => {
    props.value.edits = {
      release6:
        "This Release shall be governed by and construed in accordance with the laws of the State of Maryland. Manually negotiated term.",
      release4: "Georgia law applies under this reviewed contract.",
    };
    const beforeEdits = structuredClone(props.value.edits);
    await render();
    await change(input("claimState"), "NJ");
    const area = container.querySelector<HTMLTextAreaElement>(
      '[name="edits.release6"]'
    )!;
    expect(latestDraft.edits).toEqual(beforeEdits);
    expect(area.value).toContain("Maryland");
    expect(area.getAttribute("aria-invalid")).toBe("true");
    const ancestors: HTMLDetailsElement[] = [];
    let node: HTMLElement | null = area.parentElement;
    while (node) {
      if (node.tagName === "DETAILS") {
        (node as HTMLDetailsElement).open = false;
        ancestors.push(node as HTMLDetailsElement);
      }
      node = node.parentElement;
    }
    const jump = issueButton("edits.release6");
    expect(jump).not.toBeNull();
    expect(jump.type).toBe("button");
    jump.focus();
    expect(document.activeElement).toBe(jump);
    await click(jump);
    expect(document.activeElement).toBe(area);
    expect(ancestors.every(item => item.open)).toBe(true);
    expect(latestDraft.edits).toEqual(beforeEdits);
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    await click(
      area.parentElement!.querySelector<HTMLButtonElement>("button")!
    );
    expect(latestDraft.edits.release6).toBeUndefined();
    expect(latestDraft.edits.release4).toBe(beforeEdits.release4);
    expect(area.value).toContain("New Jersey");
  });
});

describe("TL approved handler dropdown", () => {
  it.each(["Giovanni Cabrera", "Gioni Cabrera", "Monique Scott"])(
    "displays %s through the two canonical choices without mount writes",
    async handlerName => {
      props.value.handlerName = handlerName;
      await render();
      const select = input("handlerName") as unknown as HTMLSelectElement;
      expect(
        Array.from(select.options).map(option => option.textContent)
      ).toEqual(["Giovanni Cabrera", "Monique Scott"]);
      expect(select.value).toBe(
        handlerName === "Gioni Cabrera" ? "Giovanni Cabrera" : handlerName
      );
      expect(latestDraft.handlerName).toBe(handlerName);
      expect(props.onChange).not.toHaveBeenCalled();
      await change(select, "Monique Scott");
      expect(latestDraft.handlerName).toBe("Monique Scott");
      await change(select, "Giovanni Cabrera");
      expect(latestDraft.handlerName).toBe("Giovanni Cabrera");
    }
  );
  it("retains an unsupported historical handler visibly until an explicit approved choice", async () => {
    props.value.handlerName = "Historical Handler";
    await render();
    const select = input("handlerName") as unknown as HTMLSelectElement;
    expect(select.options).toHaveLength(3);
    expect(select.selectedOptions[0].textContent).toContain(
      "Historical Handler"
    );
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect(latestDraft.handlerName).toBe("Historical Handler");
    await click(issueButton("handlerName"));
    expect(document.activeElement).toBe(select);
    await change(select, "Monique Scott");
    expect(select.options).toHaveLength(2);
    expect(issueButton("handlerName")).toBeNull();
  });
  it("shows only parent-supplied verified copy metadata and does not write recipients or fetch identities", async () => {
    props.verifiedHandlerCopyEmail = "verified-handler@example.invalid";
    props.senderCopyEmail = "requester@example.invalid";
    await render();
    expect(container.textContent).toContain(
      "Handler completion copy: verified-handler@example.invalid"
    );
    expect(container.textContent).toContain(
      "Requesting account completion copy: requester@example.invalid"
    );
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onUpload).not.toHaveBeenCalled();
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
  });
});

describe("TL actionable yellow missing summary", () => {
  it.each([
    ["claimantName", { claimantName: "" }],
    ["street", { street: "" }],
    ["city", { city: "" }],
    ["state", { state: "" }],
    ["zip", { zip: "" }],
    ["claimNumber", { claimNumber: "" }],
    ["vehicle", { vehicle: "" }],
    ["vin", { vin: "bad" }],
    ["letterDate", { letterDate: "invalid" }],
    ["dateOfLoss", { dateOfLoss: "invalid" }],
    ["operatorName", { operatorName: "" }],
    ["salutation", { salutation: "" }],
    ["claimantEmail", { claimantEmail: "invalid" }],
    ["adjustedValue", { adjustedValue: "invalid" }],
    ["taxRate", { taxRate: "invalid" }],
    ["dmvFee", { dmvFee: "invalid" }],
    ["salvage", { variant: "2", salvage: "invalid" }],
    ["storageFacility", { variant: "4", storageFacility: "" }],
    ["mileage", { mileage: "invalid" }],
    ["poaRepresentativeEmail", { poaRepresentativeEmail: "invalid" }],
    ["coOwnerName", { hasCoOwner: true }],
    ["coOwnerEmail", { hasCoOwner: true }],
    ["coOwnerStreet", { hasCoOwner: true }],
    ["coOwnerCity", { hasCoOwner: true }],
    ["coOwnerState", { hasCoOwner: true }],
    ["coOwnerZip", { hasCoOwner: true }],
  ] as [string, Partial<TLDraft>][])(
    "focuses the exact %s input and opens its enclosing details without changing values",
    async (target, patch) => {
      props.value = sample(patch);
      await render();
      const control = input(target),
        before = structuredClone(latestDraft),
        selections = structuredClone(latestAttachments);
      const detail = control.closest("details");
      if (detail) detail.open = false;
      const scroll = vi.fn();
      control.scrollIntoView = scroll;
      const jump = issueButton(target);
      expect(jump).not.toBeNull();
      expect(jump.type).toBe("button");
      jump.focus();
      expect(document.activeElement).toBe(jump);
      await click(jump);
      expect(document.activeElement).toBe(control);
      expect(scroll).toHaveBeenCalledOnce();
      if (detail) expect(detail.open).toBe(true);
      expect(latestDraft).toEqual(before);
      expect(latestAttachments).toEqual(selections);
      expect(props.onChange).not.toHaveBeenCalled();
      expect(props.onAttachmentsChange).not.toHaveBeenCalled();
    }
  );

  it.each(["ccc", "license", "registration", "title"])(
    "jumps to %s file input or the exact empty unavailable note",
    async slot => {
      await render();
      const picker =
        zone(slot).querySelector<HTMLInputElement>('input[type="file"]')!;
      await click(issueButton(`upload.${slot}`));
      expect(document.activeElement).toBe(picker);
      await click(
        zone(slot).querySelector<HTMLInputElement>('input[type="checkbox"]')!
      );
      const note = zone(slot).querySelector<HTMLTextAreaElement>("textarea")!;
      await click(issueButton(`upload.${slot}`));
      expect(document.activeElement).toBe(note);
      expect(note.value).toBe("");
      expect(props.onUpload).not.toHaveBeenCalled();
    }
  );

  it("opens upload POA, form identity and shipping-label targets using scoped controls", async () => {
    props.value = sample({
      claimState: "NJ",
      poaMode: "uploaded",
      poaFormName: "",
      poaFormNumber: "",
      titleReturnInstructions: true,
    });
    props.attachments.document = ["missing-label"];
    await render();
    await click(issueButton("upload.poa"));
    expect(document.activeElement).toBe(
      zone("poa").querySelector('input[type="file"]')
    );
    await click(issueButton("poaFormName"));
    expect(document.activeElement).toBe(input("poaFormName"));
    await click(issueButton("upload.document"));
    expect(document.activeElement).toBe(labelPicker());
    expect(latestAttachments.document).toEqual(["missing-label"]);
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
  });

  it("jumps to the explicit label removal action when an inapplicable shipping-label input is locked", async () => {
    props.value.variant = "3";
    props.attachments.document = ["cached-label"];
    await render();
    await click(issueButton("upload.document"));
    expect(document.activeElement).toBe(
      button("Remove shipping label selection")
    );
    expect(latestAttachments.document).toEqual(["cached-label"]);
  });

  it("keeps issue navigation inside its exact editor even with a second matching control on the page", async () => {
    props.value.claimantName = "";
    await render();
    const other = document.createElement("input");
    other.name = "claimantName";
    document.body.prepend(other);
    try {
      await click(issueButton("claimantName"));
      expect(document.activeElement).toBe(input("claimantName"));
      expect(document.activeElement).not.toBe(other);
    } finally {
      other.remove();
    }
    const form = container.querySelector<HTMLElement>(
      '[aria-label="Total loss packet form"]'
    )!;
    expect(focusTLPacketIssue(form, "Unknown generation issue")).toBe(true);
    expect((document.activeElement as HTMLElement).tagName).toBe("SUMMARY");
  });

  it("does not unlock or mutate disabled controls during issue navigation", async () => {
    props.value.claimantName = "";
    props.disabled = true;
    await render();
    await click(issueButton("claimantName"));
    expect(input("claimantName").disabled).toBe(true);
    expect(latestDraft.claimantName).toBe("");
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
  });
});

describe("TL adjustment and selected-mode jump regressions", () => {
  it("targets an invalid adjustment's exact row field without changing other adjustments or sources", async () => {
    props.value.settlementAdjustments = [
      {
        id: "first",
        label: "Reviewed addition",
        type: "addition",
        amount: "10.00",
      },
      { id: "second", label: "", type: "deduction", amount: "invalid" },
    ];
    await render();
    const before = structuredClone(latestDraft),
      selections = structuredClone(latestAttachments);
    const amount = input("settlementAdjustments.1.amount"),
      label = input("settlementAdjustments.1.label");
    await click(issueButton("settlementAdjustments.1.amount"));
    expect(document.activeElement).toBe(amount);
    await click(issueButton("settlementAdjustments.1.label"));
    expect(document.activeElement).toBe(label);
    expect(latestDraft).toEqual(before);
    expect(latestAttachments).toEqual(selections);
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onAttachmentsChange).not.toHaveBeenCalled();
  });
  it("jumps inaccurate Maryland identity on a non-Maryland claim to the authentic-form restoration action", async () => {
    props.value.claimState = "NJ";
    props.value.poaFormNumber = "SYN-1";
    await render();
    await click(issueButton("poaMode"));
    expect(document.activeElement).toBe(input("differentPoa"));
    expect(latestDraft.poaMode).toBe("maryland");
    expect(props.onChange).not.toHaveBeenCalled();
    expect(button("Use supplied Maryland form").disabled).toBe(false);
    await click(button("Use supplied Maryland form"));
    expect(latestDraft.poaMode).toBe("maryland");
    expect(latestDraft.claimState).toBe("NJ");
    expect(latestDraft.poaFormNumber).toBe("VR-470 (12-25)");
    expect(issueButton("poaMode")).toBeNull();
  });
});
