// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import PdfCustomerDetails, {
  customerFields,
  customerConfirmation,
  customerPayload,
  customerReady,
  customerScalarDraft,
  emptyCustomerEdits,
  restoreCustomerEdits,
  validateCustomerReceipts,
  type CustomerEdits,
} from "./PdfCustomerDetails";
import {
  pdfCustomerFilename,
  pdfCustomerCombinedFilename,
} from "@shared/pdfCustomerDetails";
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement, latest: CustomerEdits;
const source = "a".repeat(64),
  nextSource = "b".repeat(64),
  filename = "Final Bill.pdf";
const input = (label: string) =>
  container.querySelector<HTMLInputElement>(
    `[aria-label="${label} for ${filename}"]`
  )!;
const checkbox = () => input("I reviewed customer details and filenames");
async function edit(label: string, value: string) {
  await act(async () => {
    const node = input(label);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function render(
  hash = source,
  initial = emptyCustomerEdits(),
  extracted?: Record<string, string>
) {
  function Harness() {
    const [edits, setEdits] = useState(initial);
    latest = edits;
    return (
      <PdfCustomerDetails
        filename={filename}
        sourceSha256={hash}
        edits={edits}
        extracted={extracted}
        onChange={setEdits}
      />
    );
  }
  await act(async () => root.render(<Harness />));
}
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("PdfCustomerDetails rendered handler controls", () => {
  it("renders exactly five blank editable overrides and two optional naming inputs distinct from extracted source values", async () => {
    await render(source, emptyCustomerEdits(), {
      customerName: "SOURCE CUSTOMER",
      insuranceCompany: "SOURCE INSURER",
    });
    expect(
      container.querySelector(
        '[data-customer-details][aria-label="Customer and insurance details for Final Bill.pdf"]'
      )
    ).not.toBeNull();
    expect(
      container.querySelectorAll('input:not([type="checkbox"])')
    ).toHaveLength(7);
    for (const [, label, max] of customerFields) {
      expect(input(label).value).toBe("");
      expect(input(label).readOnly).toBe(false);
      expect(input(label).maxLength).toBe(max);
    }
    expect(input("Customer last name for filenames").maxLength).toBe(60);
    expect(input("VIN for filenames").maxLength).toBe(17);
    expect(checkbox().disabled).toBe(true);
    expect(container.textContent).toContain("Blank retains source details");
    expect(container.textContent).toContain(
      "remaining original details may still be visible"
    );
    expect(container.textContent).toContain("does not change the VIN");
    expect(container.querySelectorAll("[data-source-extracted]")).toHaveLength(
      2
    );
    expect(customerScalarDraft(latest, "pdfCustomer1")).toEqual({});
    expect(customerPayload(latest, source)).toEqual({});
    expect(container.querySelector("button")).toBeNull();
  });
  it("requires explicit exact-source approval and retires it after each of the seven value edits", async () => {
    await render();
    await edit("Customer name", "Jane Smith");
    expect(customerReady(latest, source)).toBe(false);
    await act(async () => checkbox().click());
    expect(customerReady(latest, source)).toBe(true);
    expect(customerReady(latest, nextSource)).toBe(false);
    for (const [key, label] of customerFields) {
      await edit(label, `${key} changed`);
      expect(checkbox().checked).toBe(false);
      expect(latest.confirmation).toBeUndefined();
      await act(async () => checkbox().click());
    }
    await edit("Customer last name for filenames", "Smith");
    expect(checkbox().disabled).toBe(true);
    await edit("VIN for filenames", "1HGCM82633A004352");
    await act(async () => checkbox().click());
    expect(customerPayload(latest, source).naming).toEqual({
      sourceSha256: source,
      reviewed: true,
      lastName: "Smith",
      vin: "1HGCM82633A004352",
    });
    await edit("VIN for filenames", "3A004353");
    expect(checkbox().checked).toBe(false);
    expect(customerReady(latest, source)).toBe(false);
  });
  it.each(["Zoë", "Name\tOther", "Name\u007f"])(
    "rejects nonprintable/non-ASCII %s without silently stripping it",
    async value => {
      await render();
      await edit("Customer name", value);
      expect(checkbox().disabled).toBe(true);
      expect(customerReady(latest, source)).toBe(false);
      expect(() => customerPayload(latest, source)).toThrow();
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
    }
  );
  it("persists only bounded intentional scalars and restores neither extracted values nor proof", async () => {
    const edits = restoreCustomerEdits(
      {
        pdfCustomer1_customerName: "Manual Jane",
        pdfCustomer1_customerPhone: "1".repeat(41),
        pdfCustomer1_adjusterName: "Zoë",
        pdfCustomer1_lastName: "Smith",
        pdfCustomer1_vin: "3A004352",
        confirmation: "fake",
        customerFields: { insuranceCompany: "EXTRACTED" },
        sourceSha256: source,
        base64: "PDF",
      },
      "pdfCustomer1"
    );
    await render(source, edits);
    expect(input("Customer name").value).toBe("Manual Jane");
    expect(input("Customer phone").value).toBe("");
    expect(input("Adjuster name").value).toBe("");
    expect(checkbox().checked).toBe(false);
    expect(customerScalarDraft(edits, "pdfCustomer1")).toEqual({
      pdfCustomer1_customerName: "Manual Jane",
      pdfCustomer1_lastName: "Smith",
      pdfCustomer1_vin: "3A004352",
    });
    await edit("Customer name", "   ");
    expect(customerPayload(latest, source)).not.toHaveProperty(
      "customerDetails"
    );
    expect(customerScalarDraft(latest, "pdfCustomer1")).not.toHaveProperty(
      "pdfCustomer1_customerName"
    );
  });
});

describe("Customer receipts and filename parity", () => {
  const edits: CustomerEdits = {
    values: { customerName: "Jane Smith" },
    lastName: "Smith",
    vin: "3A004352",
  };
  const expected = customerPayload(edits, source);
  const document = {
    id: "pdf-1",
    sourceSha256: source,
    pages: 2,
    outputPages: 3,
    expected,
  };
  const receipt = {
    id: "pdf-1",
    sourceSha256: source,
    addedPages: 1,
    fields: [
      {
        name: "customerName",
        value: "Jane Smith",
        placement: "details-page",
        page: 3,
      },
    ],
    naming: { lastName: "Smith", vin8: "3A004352" },
  };
  it("accepts exact current and saved appended-page receipts and deterministic names", () => {
    expect(validateCustomerReceipts([receipt], [document], true)).toEqual([
      receipt,
    ]);
    expect(validateCustomerReceipts([receipt], [document])).toEqual([receipt]);
    expect(pdfCustomerFilename({ filename, naming: expected.naming })).toBe(
      "Smith_3A004352 - Final Bill - Whip.pdf"
    );
    expect(pdfCustomerCombinedFilename([receipt, receipt])).toBe(
      "Smith_3A004352 - Combined - Whip.pdf"
    );
    expect(pdfCustomerCombinedFilename([receipt, { naming: undefined }])).toBe(
      "Whip - Reviewed PDFs.pdf"
    );
    expect(() =>
      customerPayload(
        { ...edits, values: { customerName: "Name\nOther" } },
        source
      )
    ).toThrow();
    expect(customerConfirmation(edits, source)).not.toEqual(
      customerConfirmation(edits, nextSource)
    );
  });
  it.each([
    "hash",
    "id",
    "value",
    "page",
    "added",
    "extra",
    "naming",
    "existing-final",
  ])("fails closed on %s receipt mismatch", defect => {
    const bad = structuredClone(receipt);
    if (defect === "hash") bad.sourceSha256 = nextSource;
    if (defect === "id") bad.id = "pdf-2";
    if (defect === "value") bad.fields[0].value = "Other";
    if (defect === "page") bad.fields[0].page = 2;
    if (defect === "added") bad.addedPages = 0;
    if (defect === "extra") bad.fields.push({ ...bad.fields[0] });
    if (defect === "naming") bad.naming.lastName = "Other";
    if (defect === "existing-final")
      bad.fields.push({
        name: "customerPhone",
        value: "555",
        placement: "existing",
        page: 3,
      });
    expect(() => validateCustomerReceipts([bad], [document], true)).toThrow();
  });
});
