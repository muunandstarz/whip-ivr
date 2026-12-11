import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AvowField, AvowRecipientDraft } from "@shared/avowprint";
import { AvowReviewFields } from "./AvowReviewFields";

const signer: AvowRecipientDraft = { id: "signer", name: "Example Reviewer", email: "reviewer@example.test", role: "signer", order: 1, authentication: "email" };
const field: AvowField = { id: "signature", recipientId: signer.id, type: "signature", page: 1, x: 12, y: 65, width: 28, height: 7, required: true, label: "Approval" };
const render = (fields = [field], recipients = [signer], pageNumber = 1) => renderToStaticMarkup(<AvowReviewFields pageNumber={pageNumber} fields={fields} recipients={recipients} />);

describe("company exact-PDF review field overlays", () => {
  it("shows actual percent placement, signer and required field label", () => {
    const html = render();
    expect(html).toContain("left:12%");
    expect(html).toContain("top:65%");
    expect(html).toContain("width:28%");
    expect(html).toContain("height:7%");
    expect(html).toContain("Signature · Example Reviewer · Approval, page 1, required");
  });
  it("only displays fields belonging to the rendered page", () => {
    expect(render([field], [signer], 2)).toBe("");
    expect(render([{ ...field, page: 2 }], [signer], 2)).toContain("page 2");
  });
  it("marks missing or copy-only assignments rather than inventing a signer", () => {
    expect(render([field], [])).toContain("Unassigned signer");
    expect(render([field], [{ ...signer, role: "cc" }])).toContain("Unassigned signer");
  });
  it("uses signer-specific colors and preserves manual geometry", () => {
    const other = { ...signer, id: "other", name: "Other Reviewer" };
    const html = render([field, { ...field, id: "date", recipientId: other.id, type: "date", x: 58 }], [signer, other]);
    expect(html).toContain("#2563eb");
    expect(html).toContain("#7c3aed");
    expect(html).toContain("left:58%");
    expect(html).toContain("Date · Other Reviewer");
  });
  it("is display-only and escapes arbitrary signer/label text", () => {
    const html = render([{ ...field, label: "<script>unsafe</script>" }], [{ ...signer, name: "<b>Reviewer</b>" }]);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<input");
    expect(html).toContain("pointer-events-none");
    expect(html).toContain("&lt;script&gt;");
  });
});
