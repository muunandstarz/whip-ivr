// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { emptyAttachments, type AvowDocument } from "@shared/avowprint";
import type { AvowRequest } from "@shared/avowprintNative";
import { CompanyAvowReadOnlyContent } from "./CompanyAvowReadOnly";
vi.mock("@/components/DocgenPdfPreview", () => ({
  default: () => <div>Native PDF preview</div>,
}));
const file: AvowDocument = {
  id: "company-file",
  avowId: "AVOW-TEST",
  kind: "standalone",
  title: "Synthetic shared file",
  claimNumber: null,
  revision: 1,
  status: "preview_ready",
  createdAt: 1,
  updatedAt: 1,
  draft: {
    tl: null,
    recipients: [],
    fields: [],
    routing: "parallel",
    attachments: emptyAttachments(),
  },
  currentVersion: null,
  versions: [],
  assets: [
    {
      id: "asset",
      slot: "document",
      filename: "Synthetic original.pdf",
      mimeType: "application/pdf",
      pages: 1,
      size: 1,
      sha256: "original-hash",
      url: "/api/avowprint/assets/asset/file",
      createdAt: 1,
    },
  ],
  events: [
    {
      id: "event",
      type: "version_frozen",
      description: "Native immutable preview retained",
      occurredAt: 1,
      actorName: "Example employee",
    },
  ],
};
function request(status: AvowRequest["status"]): AvowRequest {
  return {
    id: "request",
    documentId: file.id,
    avowId: "AVOW-REQUEST",
    title: file.title,
    claimNumber: null,
    versionId: "version",
    versionNumber: 1,
    sourceSha256: "source-hash",
    status,
    routing: "parallel",
    createdAt: 1,
    expiresAt: 2,
    fields: [],
    nextRecipientIds: ["recipient"],
    trust: "self-issued",
    completedUrl: "/api/avowprint/requests/request/completed",
    auditUrl: "/api/avowprint/requests/request/audit",
    events: [
      {
        id: "signing-event",
        type: "viewed",
        occurredAt: 1,
        description: "Native recipient link opened",
      },
    ],
    recipients: [
      {
        id: "recipient",
        name: "Example recipient",
        email: "recipient@example.test",
        role: "signer",
        order: 1,
        authentication: "email",
        status: status === "completed" ? "signed" : "viewed",
        delivery: "accepted",
        viewedAt: 1,
        signedAt: status === "completed" ? 2 : undefined,
        resend: { allowed: true, invitationAttempts: 1 },
        correction: { allowed: true, invitationAttempts: 1 },
      },
    ],
  };
}
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
describe("company shared file read-only evidence", () => {
  it.each(["active", "completed"] as const)(
    "retains native %s status but never renders sender controls",
    async status => {
      await act(async () =>
        root.render(
          <CompanyAvowReadOnlyContent
            file={file}
            requests={[request(status)]}
            onBack={vi.fn()}
          />
        )
      );
      expect(host.textContent).toContain(status);
      expect(host.textContent).toContain("Example recipient");
      expect(host.textContent).toContain(
        "Email accepted by Gmail; inbox delivery not confirmed"
      );
      expect(host.textContent).toContain(
        "Not tracked. Opening the signing link is recorded separately"
      );
      expect(host.textContent).toContain("Native recipient link opened");
      const controls = Array.from(host.querySelectorAll("button")).map(
        button => button.textContent
      );
      expect(controls).toEqual(["Company files"]);
      expect(host.querySelector("input")).toBeNull();
      expect(
        host.querySelector(
          'a[href="/api/avowprint/requests/request/completed"]'
        )
      ).not.toBeNull();
      expect(
        host.querySelector('a[href="/api/avowprint/requests/request/audit"]')
      ).not.toBeNull();
      expect(host.textContent).toContain("Synthetic original.pdf");
      expect(host.textContent).toContain("Native immutable preview retained");
    }
  );
});
