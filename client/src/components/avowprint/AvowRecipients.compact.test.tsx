import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AvowDraft } from "@shared/avowprint";
import { emptyAttachments } from "@shared/avowprint";
import { AvowRecipients } from "./AvowSigningPanel";

const draft: AvowDraft = { tl: null, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() };
const render = (value = draft, compact = true, disabled = false) => renderToStaticMarkup(<AvowRecipients draft={value} onChange={() => {}} disabled={disabled} compact={compact} />);

describe("company concise recipients and routing", () => {
  it("keeps a single concise instruction and meaningful routing options", () => {
    const html = render();
    expect(html).toContain("Add each signer’s name and email");
    expect(html).toContain("Add recipient");
    expect(html).toContain("Sequential — one signer at a time");
    expect(html).toContain("Parallel — everyone may sign");
    expect(html).toContain("By stage — same-stage signers together");
    expect(html).not.toContain("Changing these draft fields affects");
    expect(html).not.toContain("You can save or preview with unfinished contacts");
  });
  it("retains full legacy instructions when compact is off", () => {
    const html = render(draft, false);
    expect(html).toContain("Required before Place fields.");
    expect(html).toContain("Changing these draft fields affects");
    expect(html).toContain("You can save or preview with unfinished contacts");
  });
  it("routes only company compact presentation through the defined sidebar and optional selection", () => {
    const value: AvowDraft = { ...draft, recipients: [{ id: "one", name: "Example Signer", email: "signer@example.test", role: "signer", order: 1, authentication: "email" }] };
    const html = renderToStaticMarkup(<AvowRecipients draft={value} onChange={() => {}} disabled={false} compact selectedRecipientId="one" onSelectedRecipientChange={() => {}} />);
    expect(html).toContain('class="company-recipients"');
    expect(html).toContain("Selected for new fields");
    expect(html).toContain('aria-pressed="true"');
    expect(render(value, false)).not.toContain('class="company-recipients"');
  });
  it("preserves contact, role, order and validation controls", () => {
    const html = render({ ...draft, recipients: [{ id: "one", name: "Example Signer", email: "not-an-email", role: "signer", order: 1, authentication: "email" }] });
    expect(html).toContain("Recipient 1 full name");
    expect(html).toContain("Recipient 1 email");
    expect(html).toContain("Copy only");
    expect(html).toContain("Before sending:");
    expect(html).toContain("avow-recipient-one-validation");
    expect(html).not.toContain("Private email link · confirms link access");
  });
  it("keeps disabled controls and the maximum recipient bound", () => {
    expect(render(draft, true, true)).toContain("disabled=\"\"");
    const recipients = Array.from({ length: 30 }, (_, index) => ({ id: `recipient-${index}`, name: "Example Signer", email: "signer@example.test", role: "signer" as const, order: index + 1, authentication: "email" as const }));
    expect(render({ ...draft, recipients })).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Add recipient/);
  });
});
