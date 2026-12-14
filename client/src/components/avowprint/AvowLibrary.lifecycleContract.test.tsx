// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyAttachments, type AvowLibraryScope, type AvowSummary } from "@shared/avowprint";
import type { AvowDocumentRow } from "../../../../drizzle/avowprintSchema";
import {
  createAvowPrintService, type AvowContext, type AvowListSigningRow,
  type AvowPermissionPolicy, type AvowRepository, type AvowTeamListRow,
} from "../../../../server/avowprintService";
import { AvowLibrary } from "./AvowLibrary";

// Execute the real service projection and real component filter together. Every
// repository is in memory; forbid database, storage, RPC and provider access.
vi.mock("../../../../server/db", () => ({ getDb: () => { throw new Error("No database authorized"); } }));
vi.mock("@/lib/trpc", () => ({ trpc: { avowprintSigning: { teamRequest: { useQuery: () => { throw new Error("No signing RPC authorized"); } } } } }));
const NOW = 1_800_000_000_000;
const context: AvowContext = { user: { id: 41, role: "user", email: " Staff@Example.Test " } };
const cases: Array<{ id: string; status: AvowListSigningRow["status"]; expired?: boolean; hasCompleted?: boolean; hasAudit?: boolean }> = [
  { id: "pending", status: "active" },
  { id: "finalizing", status: "completing" },
  { id: "finalizing-expired", status: "completing", expired: true },
  { id: "expired-active", status: "active", expired: true },
  { id: "active-incomplete", status: "active", hasCompleted: true, hasAudit: true },
  { id: "completed", status: "completed", hasCompleted: true, hasAudit: true },
  { id: "completed-unavailable", status: "completed" },
  { id: "declined", status: "declined" },
  { id: "voided", status: "voided" },
];
function fixture(kind: "standalone" | "total_loss", variant: "my" | "team" | "incoming") {
  const signing: AvowListSigningRow[] = cases.map(item => ({
    id: `request-${item.id}`, documentId: `document-${item.id}`, versionId: `version-${item.id}`,
    versionNumber: 1, status: item.status, createdAt: NOW - 100,
    expiresAt: item.expired ? NOW - 1 : NOW + 1000,
    completedAt: item.status === "completed" ? NOW - 10 : null,
    hasCompleted: item.hasCompleted === true, hasAudit: item.hasAudit === true,
  }));
  const sent: AvowTeamListRow[] = signing.map((row, index) => ({
    ...row, avowId: `AVOW-${cases[index].id}`, title: cases[index].id,
    claimNumber: "SYNTHETIC", kind, ownerName: "Fictional sender",
  }));
  const docs: AvowDocumentRow[] = signing.map((row, index) => ({
    id: row.documentId, ownerUserId: 41, avowId: `AVOW-${cases[index].id}`,
    title: cases[index].id, kind, claimNumber: "SYNTHETIC", revision: 1,
    currentVersionId: row.versionId, createdAt: NOW - 100, updatedAt: NOW,
    draft: { tl: null, recipients: [], fields: [], routing: "parallel", attachments: emptyAttachments() },
  }));
  const mutations = { insertDocument: vi.fn(), insertAssets: vi.fn(), insertVersion: vi.fn(), event: vi.fn(), cas: vi.fn(), transaction: vi.fn() };
  const repo = {
    documents: vi.fn(async () => variant === "my" ? docs : []),
    listSigningRequests: vi.fn(async () => signing),
    listTeamRequests: vi.fn(async () => variant === "my" ? [] : sent),
    document: vi.fn(), assets: vi.fn(), versions: vi.fn(), events: vi.fn(), artifact: vi.fn(),
    ...mutations,
  };
  const permissions: AvowPermissionPolicy = {
    applications: vi.fn(async () => ({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false })),
    scope: vi.fn(async () => false), resource: vi.fn(async () => undefined),
  };
  const put = vi.fn(), read = vi.fn(), render = vi.fn();
  const service = createAvowPrintService({ repository: async () => repo as unknown as AvowRepository, permissions, now: () => NOW, put, read, render });
  return { service, repo, permissions, unchanged: () => {
    [...Object.values(mutations), repo.document, repo.assets, repo.versions, repo.events, repo.artifact, put, read, render].forEach(fn => expect(fn).not.toHaveBeenCalled());
  } };
}
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("No network authorized"); }));
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function show(files: AvowSummary[], kind: "standalone" | "total_loss", scope: AvowLibraryScope) {
  await act(async () => root.render(<AvowLibrary files={files} kind={kind} scope={scope} query="" onQuery={vi.fn()} onCreate={vi.fn()} onOpen={vi.fn()} onRetry={vi.fn()} creating={false} loading={false} error={null} />));
}
async function filter(label: string) {
  const button = Array.from(host.querySelectorAll<HTMLButtonElement>('[aria-label="Filter files by status"] button')).find(node => node.textContent === label)!;
  expect(button).toBeDefined(); await act(async () => button.click());
}
const titles = () => Array.from(host.querySelectorAll(".avow-file-row")).map(row => row.querySelector(".break-words")?.textContent);

describe.each(["standalone", "total_loss"] as const)("%s native server-to-client pending contract", kind => {
  it.each(["my", "team", "incoming"] as const)("keeps %s finalization pending even after expiry with no fabricated completed links", async variant => {
    const f = fixture(kind, variant);
    const scope = variant === "team" ? "team_files" : "my_files";
    const files = await f.service.list(context, { kind, scope });
    expect(files).toHaveLength(cases.length);
    for (const item of cases) {
      const file = files.find(row => row.title === item.id)!;
      expect(file.signing?.awaitingSignatures).toBe(item.status === "completing" || (item.status === "active" && !item.expired));
      expect(file.signing?.latestCompleted != null).toBe(item.status === "completed");
      if (item.status !== "completed") expect(JSON.stringify(file.signing)).not.toMatch(/completedUrl|auditUrl/);
      if (variant !== "my") expect(file.viewOnly).toBe(true);
    }
    const readCounts = [f.repo.documents.mock.calls.length, f.repo.listSigningRequests.mock.calls.length, f.repo.listTeamRequests.mock.calls.length];
    await show(files, kind, scope);
    expect(titles()).toHaveLength(cases.length);
    await filter("Awaiting signatures");
    expect(titles().sort()).toEqual(["pending", "finalizing", "finalizing-expired", "active-incomplete"].sort());
    for (const row of Array.from(host.querySelectorAll(".avow-file-row"))) {
      const title = row.querySelector(".break-words")?.textContent;
      expect(row.querySelector('a[href$="/completed"], a[href$="/audit"]')).toBeNull();
      if (title?.startsWith("finalizing")) {
        expect(row.textContent).toContain("Finalizing signed PDF");
        expect(row.textContent).not.toContain("Earlier request awaiting signatures");
        expect(row.textContent).not.toContain("Completed ·");
      }
    }
    await filter("Completed");
    expect(titles().sort()).toEqual(["completed", "completed-unavailable"].sort());
    expect(host.querySelectorAll('a[href$="/completed"]')).toHaveLength(1);
    expect(host.querySelector('a[href$="/completed"]')?.getAttribute("href")).toBe("/api/avowprint/requests/request-completed/completed");
    expect(host.querySelectorAll('a[href$="/audit"]')).toHaveLength(1);
    expect(host.textContent).toContain(variant === "my" ? "Reopen file for completed request details" : "Signed PDF unavailable");
    expect([f.repo.documents.mock.calls.length, f.repo.listSigningRequests.mock.calls.length, f.repo.listTeamRequests.mock.calls.length]).toEqual(readCounts);
    if (variant === "team") {
      expect(f.repo.documents).not.toHaveBeenCalled(); expect(f.repo.listSigningRequests).not.toHaveBeenCalled();
      expect(f.repo.listTeamRequests.mock.calls).toEqual([[{ kind, query: undefined }]]);
    } else {
      expect(f.repo.documents).toHaveBeenCalledOnce();
      expect(f.repo.listTeamRequests.mock.calls).toEqual([[{ kind, query: undefined, incoming: { email: "staff@example.test", actorId: 41 } }]]);
      expect(f.repo.listSigningRequests).toHaveBeenCalledTimes(variant === "my" ? 1 : 0);
    }
    f.unchanged(); expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

it("honors finalization on a legacy summary even when its old pending boolean is false", async () => {
  const f = fixture("total_loss", "incoming");
  const files = await f.service.list(context, { kind: "total_loss" });
  await show(files.map(row => ({ ...row, signing: { ...row.signing!, awaitingSignatures: false } })), "total_loss", "my_files");
  await filter("Awaiting signatures");
  expect(titles().sort()).toEqual(["finalizing", "finalizing-expired"].sort());
  expect(host.querySelector('a[href$="/completed"]')).toBeNull(); f.unchanged();
});

it("keeps an older completing request pending behind a later declined preview without claiming completed evidence", async () => {
  const f = fixture("standalone", "my");
  f.repo.documents.mockResolvedValueOnce([{
    id: "document-finalizing", ownerUserId: 41, avowId: "AVOW-SYNTHETIC", kind: "standalone", title: "Older finalization",
    claimNumber: null, revision: 2, currentVersionId: "new-preview", createdAt: NOW - 200, updatedAt: NOW,
    draft: { tl: null, recipients: [], fields: [], routing: "parallel", attachments: emptyAttachments() },
  }]);
  f.repo.listSigningRequests.mockResolvedValueOnce([
    { id: "old-finalizing", documentId: "document-finalizing", versionId: "old-preview", versionNumber: 1, status: "completing", createdAt: NOW - 200, expiresAt: NOW - 10, completedAt: null, hasCompleted: false, hasAudit: false },
    { id: "new-declined", documentId: "document-finalizing", versionId: "new-preview", versionNumber: 2, status: "declined", createdAt: NOW - 100, expiresAt: NOW + 100, completedAt: null, hasCompleted: false, hasAudit: false },
  ]);
  const files = await f.service.list(context);
  expect(files[0].signing).toMatchObject({ awaitingSignatures: true, latestRequest: { status: "declined" } });
  await show(files, "standalone", "my_files"); await filter("Awaiting signatures");
  expect(titles()).toEqual(["Older finalization"]);
  expect(host.textContent).toContain("Earlier request awaiting signatures or finalizing");
  expect(host.querySelector('a[href$="/completed"]')).toBeNull(); f.unchanged();
});

it.each(["team_files", "my_files"] as const)("does not expose native %s after Claims admission is revoked during its list read", async scope => {
  const f = fixture("standalone", scope === "team_files" ? "team" : "incoming");
  vi.mocked(f.permissions.applications).mockResolvedValueOnce({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false }).mockResolvedValue({ claimsDesk: false, workspace: true, workspaceAdmin: false, companyOwner: false });
  await expect(f.service.list(context, { scope })).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(host.querySelector(".avow-file-row")).toBeNull(); f.unchanged();
});
