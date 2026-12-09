// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { AvowField } from "@shared/avowprint";
import { AVOW_CONSENT } from "@shared/avowprintNative";
import { encodeAvowDrawnSignature } from "@shared/avowprintSignature";
import {
  AvowSignatureSetup,
  ownSignatureFields,
  nextOwnSignatureField,
  signatureTemplateError,
} from "./AvowSignatureSetup";

const field = (
  id: string,
  type: AvowField["type"],
  recipientId = "synthetic-signer",
  required = true
): AvowField => ({
  id,
  type,
  recipientId,
  required,
  page: 1,
  x: 1,
  y: 1,
  width: 30,
  height: 10,
  label: `Synthetic ${id}`,
});

describe("signature template boundary", () => {
  it("includes only all own signature fields, including optional signatures, never automatic or other writable types", () => {
    const fields = [
      field("signature", "signature"),
      field("optional", "signature", "synthetic-signer", false),
      field("initials", "initials"),
      field("text", "text"),
      field("checkbox", "checkbox"),
      field("name", "name"),
      field("date", "date"),
      field("foreign", "signature", "synthetic-other"),
    ];
    expect(
      ownSignatureFields(fields, "synthetic-signer").map(item => item.id)
    ).toEqual(["signature", "optional"]);
    expect(ownSignatureFields(fields, "synthetic-missing")).toEqual([]);
  });
  it.each(["", " ", "\n"])(
    "blocks empty template %j even with adoption",
    value => {
      expect(signatureTemplateError(value, true)).not.toBe("");
    }
  );
  it.each([
    "avow-draw:v1:[]",
    "AVOW-DRAW:v1:[]",
    "avow-draw:v2:[]",
    "avow-draw:v1:[[[0,0],[1,1]]]",
    "avow-draw:v1:" + "0".repeat(10001),
  ])("never falls back to text for invalid/reserved ink %j", value => {
    expect(signatureTemplateError(value, true)).toBe(
      "Clear and redraw a complete signature, or choose Type signature."
    );
  });
  it.each([
    "x".repeat(257),
    "synthetic\u0000text",
    "synthetic\ntext",
    "synthetic\u007ftext",
  ])("blocks invalid typed template %j", value => {
    expect(signatureTemplateError(value, true)).not.toBe("");
  });
  it("requires adoption for valid typed and canonical drawn templates", () => {
    const drawn = encodeAvowDrawnSignature([
      [
        [0.1, 0.2],
        [0.2, 0.5],
        [0.5, 0.1],
        [0.8, 0.7],
      ],
    ]);
    for (const value of ["Synthetic Typed Signature", drawn]) {
      expect(signatureTemplateError(value, false)).toContain(
        "Confirm that you adopt"
      );
      expect(signatureTemplateError(value, true)).toBe("");
    }
  });
});

describe("remaining own signature navigation", () => {
  const fields = [
    { ...field("later", "signature"), page: 3 },
    field("text", "text"),
    { ...field("optional", "signature", "synthetic-signer", false), page: 2 },
    field("first", "signature"),
    field("name", "name"),
    field("date", "date"),
    field("initials", "initials"),
    field("checkbox", "checkbox"),
    field("foreign", "signature", "synthetic-other"),
  ];
  it("orders the actual PDF spots, cycles remaining blanks, and includes optional own signatures only", () => {
    expect(
      nextOwnSignatureField(fields, "synthetic-signer", {}, {}, null)?.id
    ).toBe("first");
    expect(
      nextOwnSignatureField(fields, "synthetic-signer", {}, {}, "first")?.id
    ).toBe("optional");
    expect(
      nextOwnSignatureField(fields, "synthetic-signer", {}, {}, "later")?.id
    ).toBe("first");
    expect(
      nextOwnSignatureField(fields, "synthetic-other", {}, {}, null)?.id
    ).toBe("foreign");
    expect(
      nextOwnSignatureField(fields, "missing", {}, {}, null)
    ).toBeUndefined();
  });
  it("skips only valid adopted signatures, not empty, uncertified or malformed ink", () => {
    const values = {
      first: "Synthetic First",
      optional: "Synthetic Optional",
      later: "avow-draw:v1:[]",
    };
    expect(
      nextOwnSignatureField(
        fields,
        "synthetic-signer",
        values,
        { first: true },
        null
      )?.id
    ).toBe("optional");
    expect(
      nextOwnSignatureField(
        fields,
        "synthetic-signer",
        values,
        { first: true, optional: true, later: true },
        null
      )?.id
    ).toBe("later");
    expect(
      nextOwnSignatureField(
        fields,
        "synthetic-signer",
        { ...values, later: "Synthetic Later" },
        { first: true, optional: true, later: true },
        null
      )
    ).toBeUndefined();
  });
});

// Render the actual creation dialog: disclosure, adoption, and intent belong here,
// not in a later review/recertification step.
describe("explicit signature creation disclosure", () => {
  it.each([AVOW_CONSENT, "Changed terms"])(
    "shows readable frozen terms and named-signer adoption with no automatic check for %s",
    async consentText => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      const onAdopt = vi.fn();
      const onCertify = vi.fn(() => true);
      try {
        await act(async () =>
          root.render(
            <AvowSignatureSetup
              signerName="Synthetic Assigned Signer"
              documentTitle="Synthetic document"
              consentText={consentText}
              value="Synthetic signature"
              adopted={false}
              saved={false}
              count={2}
              remaining
              replacing={0}
              disabled={false}
              error=""
              onChange={vi.fn()}
              onAdopt={onAdopt}
              onEdit={() => true}
              onCertify={onCertify}
              onApply={() => true}
              onNext={vi.fn()}
            />
          )
        );
        await act(async () =>
          host.querySelector<HTMLButtonElement>("button")!.click()
        );
        const disclosure = host.querySelector<HTMLElement>(
          "#avow-signature-records-disclosure"
        )!;
        expect(disclosure.textContent).toBe(AVOW_CONSENT);
        expect(disclosure.closest("details")).toBeNull();
        const checkbox = host.querySelector<HTMLInputElement>(
          "#avow-signature-template-adoption"
        )!;
        expect(checkbox.checked).toBe(false);
        expect(checkbox.disabled).toBe(consentText !== AVOW_CONSENT);
        expect(checkbox.getAttribute("aria-describedby")).toBe(disclosure.id);
        expect(checkbox.closest("label")?.textContent).toContain(
          "adopt it as my electronic signature"
        );
        expect(checkbox.closest("label")?.textContent).toContain(
          "I intend to electronically sign this document as Synthetic Assigned Signer"
        );
        expect(checkbox.closest("label")?.textContent).toContain(
          "Synthetic document"
        );
        expect(onAdopt).not.toHaveBeenCalled();
        expect(onCertify).not.toHaveBeenCalled();
        if (consentText === AVOW_CONSENT) {
          await act(async () => checkbox.click());
          expect(onAdopt).toHaveBeenCalledOnce();
          expect(onAdopt).toHaveBeenCalledWith(true);
          expect(onCertify).not.toHaveBeenCalled();
        }
        expect(host.textContent).not.toContain("Review your entries");
      } finally {
        await act(async () => root.unmount());
        host.remove();
        vi.unstubAllGlobals();
      }
    }
  );
});
