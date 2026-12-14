// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { emptyAttachments, type AvowDocument } from "@shared/avowprint";
import type { AvowRequest } from "@shared/avowprintNative";
import { CompanyAvowReadOnlyContent } from "./CompanyAvowReadOnly";
vi.mock("@/components/DocgenPdfPreview", () => ({
  default: (props: { src: string }) => <div data-pdf-source={props.src}>Native PDF preview</div>,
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
      expect(host.textContent).not.toContain(file.avowId);
      expect(host.textContent).not.toContain("AVOW-REQUEST");
      expect(host.textContent).toContain("Signing request · Version 1");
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
describe("company visibility before and after PDF generation", () => {
  it.each(["written draft", "preview", "awaiting signatures", "completed"] as const)(
    "shows saved wording read-only at the %s stage without modifying frozen evidence",
    async stage => {
      const draft = stage === "written draft";
      const version = {
        id: "frozen-version", number: 1, sha256: "frozen-sha", size: 1,
        pages: 1, filename: "frozen.pdf", url: "/api/avowprint/versions/frozen-version/file",
        revision: 1, createdAt: 1, build: "synthetic-test",
      };
      const current: AvowDocument = {
        ...file, status: draft ? "draft" : "preview_ready",
        draft: { ...file.draft, composition: { body: "Saved wording\n\n  Indented line\n<script>not executable</script>" } },
        currentVersion: draft ? null : version, versions: draft ? [] : [version],
      };
      const retained = JSON.stringify(current);
      await act(async () => root.render(
        <CompanyAvowReadOnlyContent
          file={current}
          requests={stage === "awaiting signatures" ? [request("active")] : stage === "completed" ? [request("completed")] : []}
          onBack={vi.fn()}
        />
      ));
      const text = host.querySelector('[aria-label="Saved draft text"]');
      expect(text?.textContent).toContain(current.draft.composition!.body);
      expect(text?.querySelector(".whitespace-pre-wrap")).not.toBeNull();
      expect(host.querySelector("script")).toBeNull();
      expect(host.querySelector("input,textarea,[contenteditable=true]")).toBeNull();
      expect(Array.from(host.querySelectorAll("button")).map(button => button.textContent)).toEqual(["Company files"]);
      expect(host.querySelector('[data-pdf-source]')?.getAttribute("data-pdf-source")).toBe(draft ? undefined : version.url);
      expect(host.querySelector('a[href="/api/avowprint/assets/asset/file"]')).not.toBeNull();
      expect(JSON.stringify(current)).toBe(retained);
    }
  );
  it("shows an honest empty written draft before any text or originals exist", async () => {
    await act(async () => root.render(
      <CompanyAvowReadOnlyContent
        file={{ ...file, status: "draft", draft: { ...file.draft, composition: { body: "" } }, assets: [] }}
        requests={[]} onBack={vi.fn()}
      />
    ));
    expect(host.textContent).toContain("No document text saved yet.");
    expect(host.textContent).toContain("No originals uploaded yet.");
    expect(host.querySelector("input,textarea")).toBeNull();
    expect(host.querySelector('[data-pdf-source]')).toBeNull();
  });
  it("does not invent written content for an upload-only draft", async () => {
    await act(async () => root.render(
      <CompanyAvowReadOnlyContent file={{ ...file, status: "draft" }} requests={[]} onBack={vi.fn()} />
    ));
    expect(host.querySelector('[aria-label="Saved draft text"]')).toBeNull();
    expect(host.querySelector('a[href="/api/avowprint/assets/asset/file"]')).not.toBeNull();
  });
});

describe("versioned saved wording stays separate from frozen company evidence", () => {
  it("renders only the supported safe subset without changing the saved source or PDF", async () => {
    const frozen = { id: "frozen", number: 2, sha256: "frozen-hash", size: 1, pages: 1, filename: "frozen.pdf", url: "/api/avowprint/versions/frozen/file", revision: 1, createdAt: 1, build: "synthetic" };
    const current: AvowDocument = { ...file, currentVersion: frozen, versions: [frozen], draft: { ...file.draft, composition: { format: "formatted-v1", body: "# Saved heading\nExact **bold** text\n- One\n7. Seven\n<script>inert()</script>" } } };
    const retained = JSON.stringify(current);
    await act(async () => root.render(<CompanyAvowReadOnlyContent file={current} requests={[]} onBack={vi.fn()} />));
    const wording = host.querySelector('[aria-label="Saved draft text"]')!;
    expect(wording.querySelector("h2.font-bold")?.textContent).toBe("Saved heading");
    expect(wording.querySelector("strong")?.textContent).toBe("bold");
    expect(wording.querySelector("ul li")?.textContent).toBe("One");
    expect(wording.querySelector("ol li")?.getAttribute("value")).toBe("7");
    expect(wording.textContent).toContain("<script>inert()</script>");
    expect(wording.textContent).toContain("not the frozen PDF");
    expect(host.querySelector("script,textarea,input,[contenteditable]")).toBeNull();
    expect(host.querySelector('[data-pdf-source]')?.getAttribute("data-pdf-source")).toBe(frozen.url);
    expect(JSON.stringify(current)).toBe(retained);
  });
  it("fails closed on unknown saved formats instead of rendering guessed markup", async () => {
    await act(async () => root.render(<CompanyAvowReadOnlyContent file={{ ...file, draft: { ...file.draft, composition: { body: "# Saved", format: "future" as any } } }} requests={[]} onBack={vi.fn()} />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("unsupported composition format");
    expect(host.querySelector("textarea,input,[contenteditable]")).toBeNull();
  });
});
