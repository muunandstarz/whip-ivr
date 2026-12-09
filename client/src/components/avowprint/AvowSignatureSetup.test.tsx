import { describe, expect, it } from "vitest";
import type { AvowField } from "@shared/avowprint";
import { encodeAvowDrawnSignature } from "@shared/avowprintSignature";
import {
  ownSignatureFields,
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
