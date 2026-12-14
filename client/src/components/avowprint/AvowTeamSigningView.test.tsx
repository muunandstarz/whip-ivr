// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowTeamRequest } from "@shared/avowprintTeam";
const mocks = vi.hoisted(() => ({ query: vi.fn(), result: {} as any }));
vi.mock("@/lib/trpc", () => ({ trpc: { avowprintSigning: { teamRequest: { useQuery: (input: unknown, options: unknown) => { mocks.query(input, options); return mocks.result; } } } } }));
vi.mock("@/components/DocgenPdfPreview", () => ({ default: (props: { src: string; title: string; allowDownload: boolean }) => <div data-native-team-pdf={props.src} data-native-download={String(props.allowDownload)} aria-label={props.title} /> }));
import { AvowTeamSigningDetails, AvowTeamSigningView, teamArtifactUrl } from "./AvowTeamSigningView";
import { AvowLibrary } from "./AvowLibrary";
const ID = "10000000-0000-4000-8000-000000000001";
const NOW = 1_800_000_000_000;
const request = (overrides: Partial<AvowTeamRequest> = {}): AvowTeamRequest => ({
  id: ID, avowId: "AVOW-SYNTHETIC", title: "Frozen sent title", claimNumber: "LOCAL-123", versionNumber: 2,
  sourceSha256: "a".repeat(64), status: "active", routing: "sequential", createdAt: NOW - 10000, expiresAt: NOW + 10000,
  recipients: [
    { id: "first", name: "Earlier signer", email: "earlier@example.test", role: "signer", order: 1, status: "signed", signedAt: NOW - 5000, revoked: false },
    { id: "second", name: "Current signer", email: "current@example.test", role: "signer", order: 2, status: "viewed", viewedAt: NOW - 1000, invitedAt: NOW - 3000, delivery: "accepted", revoked: false },
    { id: "later", name: "Later signer", email: "later@example.test", role: "signer", order: 3, status: "waiting", revoked: false },
  ], nextRecipientIds: ["second"], sourceUrl: `/api/avowprint/requests/${ID}/source`, readOnly: true, canWrite: false, ...overrides,
});
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.clearAllMocks(); vi.spyOn(Date, "now").mockReturnValue(NOW);
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.result = { data: request(), isFetchedAfterMount: true, isFetching: false, error: null, refetch: vi.fn() };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });
async function render(node: React.ReactNode) { await act(async () => root.render(node)); }
async function click(label: string) { const button = Array.from(host.querySelectorAll("button")).find(b => b.textContent === label || b.getAttribute("aria-label") === label); expect(button).toBeDefined(); await act(async () => button!.click()); }
const library = { kind: "standalone" as const, query: "", onQuery: vi.fn(), onCreate: vi.fn(), onOpen: vi.fn(), onRetry: vi.fn(), creating: false, loading: false, error: null };
function file(id = ID, status: "active" | "completed" = "active") {
  return { id, title: "Frozen sent title", avowId: "AVOW-SYNTHETIC", claimNumber: "LOCAL-123", revision: 0, status: status === "completed" ? "completed" as const : "preview_ready" as const, viewOnly: true as const, updatedAt: NOW - 10000, ownerName: "Synthetic owner",
    signing: { awaitingSignatures: status === "active", latestRequest: { id, versionNumber: 2, status, createdAt: NOW - 10000, expiresAt: NOW + 10000, isCurrentVersion: false }, ...(status === "completed" ? { latestCompleted: { id, versionNumber: 2, completedUrl: `/api/avowprint/requests/${id}/completed` } } : {}) } };
}
describe("dedicated team signing viewer", () => {
  it("queries only staff DTO and renders viewed/signed/up next plus exact original PDF", async () => {
    const onBack = vi.fn(); await render(<AvowTeamSigningView id={ID} onBack={onBack} />);
    expect(mocks.query).toHaveBeenCalledWith({ id: ID }, expect.objectContaining({ retry: false, refetchOnMount: "always", refetchInterval: 30000 }));
    expect(host.textContent).toContain("Signing status · read only");
    expect(host.textContent).toContain("Current signer · viewed · up next");
    expect(host.textContent).toContain("Earlier signer · signed");
    expect(host.textContent).toContain("Viewed ·"); expect(host.textContent).toContain("Signed ·");
    expect(host.textContent).toContain("Waiting for signing turn");
    expect(host.textContent).toContain("Email accepted by Gmail; inbox delivery not confirmed.");
    expect(host.textContent).toContain("Not tracked. Signing-link views are recorded separately.");
    expect(host.querySelector("[data-native-team-pdf]")?.getAttribute("data-native-team-pdf")).toBe(`/api/avowprint/requests/${ID}/source`);
    expect(host.querySelector("iframe")).toBeNull();
    expect(host.querySelector("[data-native-team-pdf]")?.getAttribute("data-native-download")).toBe("false");
    expect(host.querySelector('[href$="/source"]')?.hasAttribute("download")).toBe(true);
    expect(host.textContent).toContain("original frozen PDF sent with this request, before signatures");
    expect(host.textContent).toContain("Viewing this page does not mark a recipient as viewed");
    for (const forbidden of ["Resend signing link", "Correct recipient", "Void request", "Retry failed delivery", "Schedule reminder", "Save draft", "Sign document"]) expect(host.textContent).not.toContain(forbidden);
    expect(host.querySelector("input, textarea, canvas")).toBeNull();
    await click("Refresh signing status"); expect(mocks.result.refetch).toHaveBeenCalledOnce();
    await click("Back to files"); expect(onBack).toHaveBeenCalledOnce();
  });
  it("hides cached metadata and PDF until this mount completes an authorized read", async () => {
    mocks.result.isFetchedAfterMount = false;
    await render(<AvowTeamSigningView id={ID} onBack={vi.fn()} />);
    expect(host.querySelector("[data-native-team-pdf]")).toBeNull(); expect(host.textContent).not.toContain("Frozen sent title");
    mocks.result.isFetchedAfterMount = true; mocks.result.error = new Error("private storage details");
    await render(<AvowTeamSigningView id={ID} onBack={vi.fn()} />);
    expect(host.querySelector("[data-native-team-pdf]")).toBeNull(); expect(host.textContent).not.toContain("Frozen sent title"); expect(host.textContent).not.toContain("private storage details"); expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });
  it("ignores wrong request cache entries and disables invalid request query", async () => {
    mocks.result.data.id = "20000000-0000-4000-8000-000000000001";
    await render(<AvowTeamSigningView id={ID} onBack={vi.fn()} />); expect(host.querySelector("[data-native-team-pdf]")).toBeNull();
    await render(<AvowTeamSigningView id="invalid" onBack={vi.fn()} />);
    expect(mocks.query).toHaveBeenLastCalledWith({ id: "invalid" }, expect.objectContaining({ enabled: false })); expect(host.querySelector('[role="alert"]')?.textContent).toContain("identifier is invalid");
  });
  it.each(["javascript:alert(1)", "https://unsafe.example.test/source", `/api/avowprint/requests/${ID}/source?token=private`, "/api/avowprint/requests/another/source"])("rejects untrusted source URL %#", async sourceUrl => {
    await render(<AvowTeamSigningDetails request={request({ sourceUrl })} />); expect(host.querySelector("[data-native-team-pdf]")).toBeNull(); expect(host.querySelector("a")).toBeNull(); expect(host.textContent).toContain("exact sent PDF is unavailable");
  });
  it("uses completed downloads only from existing authenticated request routes", async () => {
    await render(<AvowTeamSigningDetails request={request({ status: "completed", completedUrl: `/api/avowprint/requests/${ID}/completed`, auditUrl: `/api/avowprint/requests/${ID}/audit` })} />);
    expect(host.querySelector('[href$="/completed"]')).not.toBeNull(); expect(host.querySelector('[href$="/audit"]')).not.toBeNull();
    expect(teamArtifactUrl(ID, "https://unsafe.example.test/audit", "audit")).toBeUndefined(); expect(teamArtifactUrl("../../private", undefined, "source")).toBeUndefined();
  });
  it("shows expired/declined/revoked state honestly without fabricating signing timestamps", async () => {
    const value = request({ expiresAt: NOW }); value.recipients[0].signedAt = undefined; value.recipients[1].revoked = true; value.nextRecipientIds = [];
    await render(<AvowTeamSigningDetails request={value} />);
    expect(host.textContent).toContain("Expired"); expect(host.textContent).toContain("Signed — timestamp unavailable"); expect(host.textContent).toContain("Signing link revoked"); expect(host.textContent).not.toContain("up next");
    value.recipients[1].declinedAt = NOW - 5;
    await render(<AvowTeamSigningDetails request={value} />); expect(host.textContent).toContain("Declined ·");
  });

  it("keeps IDs and source hashes in closed details, with role and signing order available", async () => {
    await render(<AvowTeamSigningView id={ID} onBack={vi.fn()} />);
    const section = host.querySelector('[aria-label="Exact sent PDF"]')!;
    const details = section.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("AvowPrint ID: AVOW-SYNTHETIC");
    expect(details.textContent).toContain("Source SHA-256: " + "a".repeat(64));
    expect(host.querySelector("h3")?.parentElement?.textContent).not.toContain("AVOW-SYNTHETIC");
    expect(host.textContent).toContain("Signer · Order 2");
    const source = section.querySelector<HTMLAnchorElement>('a[href$="/source"]')!;
    const refresh = host.querySelector<HTMLButtonElement>('[aria-label="Refresh signing status"]')!;
    for (const action of [source, refresh]) {
      expect(action.title).toBe(action.getAttribute("aria-label"));
      expect(action.classList.contains("h-11")).toBe(true);
      expect(action.classList.contains("w-11")).toBe(true);
      expect(action.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(action.querySelector(".sr-only")).not.toBeNull();
    }
    expect(host.querySelectorAll("button")).toHaveLength(2);
  });

  it("labels completed and audit icon downloads without introducing sender actions", async () => {
    await render(<AvowTeamSigningDetails request={request({ status: "completed", completedUrl: `/api/avowprint/requests/${ID}/completed`, auditUrl: `/api/avowprint/requests/${ID}/audit` })} />);
    for (const kind of ["completed", "audit"]) {
      const link = host.querySelector<HTMLAnchorElement>(`a[href$="/${kind}"]`)!;
      expect(link.title).toBe(link.getAttribute("aria-label"));
      expect(link.getAttribute("aria-label")).toContain("version 2");
      expect(link.classList.contains("h-11")).toBe(true);
      expect(link.classList.contains("w-11")).toBe(true);
      expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(link.download).toBe("");
      expect(link.rel).toBe("noopener noreferrer");
    }
    expect(host.querySelector("button, input, textarea")).toBeNull();
  });
});

describe("team and incoming library read-only opening", () => {
  it.each(["team_files", "my_files"] as const)("clicking sent %s row opens staff viewer without editable document navigation", async scope => {
    await render(<AvowLibrary {...library} scope={scope} files={[file()]} />);
    await click("View signing status: Frozen sent title");
    expect(host.querySelector('[aria-label="Read-only team signing status"]')).not.toBeNull(); expect(host.querySelector("[data-native-team-pdf]")).not.toBeNull();
    expect(library.onOpen).not.toHaveBeenCalled();
    await click("Back to files"); expect(host.querySelector(".avow-file-row")).not.toBeNull(); expect(library.onOpen).not.toHaveBeenCalled();
  });
  it("filters Team files pending and completed rows instead of ignoring chosen filter", async () => {
    await render(<AvowLibrary {...library} scope="team_files" files={[file(), file("20000000-0000-4000-8000-000000000001", "completed")]} />);
    expect(host.querySelectorAll(".avow-file-row")).toHaveLength(2); expect(Array.from(host.querySelectorAll("button")).some(b => b.textContent === "Drafts")).toBe(false);
    await click("Awaiting signatures"); expect(host.querySelectorAll(".avow-file-row")).toHaveLength(1); expect(host.querySelector(".avow-file-row")?.textContent).toContain("Awaiting signatures");
    await click("Completed"); expect(host.querySelectorAll(".avow-file-row")).toHaveLength(1); expect(host.querySelector('[href$="/completed"]')).not.toBeNull();
    await click("All"); expect(host.querySelectorAll(".avow-file-row")).toHaveLength(2);
  });
  it("My files Awaiting signatures includes incoming rows but Drafts excludes them", async () => {
    await render(<AvowLibrary {...library} files={[file()]} />);
    await click("Awaiting signatures"); expect(host.querySelectorAll(".avow-file-row")).toHaveLength(1);
    expect(host.querySelector('[aria-label^="Delete draft:"]')).toBeNull(); expect(host.querySelector('[aria-label^="Open file:"]')).toBeNull();
    await click("Drafts"); expect(host.querySelectorAll(".avow-file-row")).toHaveLength(0);
  });
  it("team status renders expiry and sent timestamp instead of calling pending row completed", async () => {
    const value = file(); value.signing.latestRequest.expiresAt = NOW;
    await render(<AvowLibrary {...library} scope="team_files" files={[value]} />);
    expect(host.querySelector(".avow-file-row")?.textContent).toContain("Expired"); expect(host.querySelector(".avow-file-row")?.textContent).toContain("Sent"); expect(host.querySelector(".avow-file-row")?.textContent).not.toContain("Completed");
  });
});
