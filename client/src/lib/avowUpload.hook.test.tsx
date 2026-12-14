// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { File as NodeFile } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyAttachments, type AvowDocument } from "@shared/avowprint";
import { AVOW_UPLOAD_REQUEST_TIMEOUT_MS } from "./avowUpload";
const m = vi.hoisted(() => ({ fetch: vi.fn(), save: vi.fn(), generate: vi.fn(), reload: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { avowprint: {
  get: { useQuery: () => ({ refetch: m.reload }) }, save: { useMutation: () => ({ mutateAsync: m.save }) }, generate: { useMutation: () => ({ mutateAsync: m.generate }) },
} } }));
import { useAvowDocument } from "@/components/avowprint/useAvowDocument";
const ID = "11111111-1111-4111-8111-111111111111", SESSION = "22222222-2222-4222-8222-222222222222";
const original: AvowDocument = { id: ID, avowId: "AVOW-SYNTHETIC", kind: "standalone", title: "Retained synthetic draft", revision: 7, status: "draft", claimNumber: null, draft: { tl: null, fields: [], recipients: [], routing: "parallel", attachments: { ...emptyAttachments(), document: ["retained-original"] } }, assets: [], currentVersion: null, versions: [], events: [], createdAt: 1, updatedAt: 1 };
let root: Root, host: HTMLDivElement, state: ReturnType<typeof useAvowDocument>;
function Harness() { state = useAvowDocument(ID, original); return <p>{state.error || state.title}</p>; }
const json = (value: unknown) => ({ ok: true, status: 200, json: async () => value });
beforeEach(() => {
  for (const name of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(name, "");
  vi.resetAllMocks(); vi.stubGlobal("crypto", webcrypto); vi.stubGlobal("fetch", m.fetch); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.useFakeTimers();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("actual document hook under bounded upload abort", () => {
  it.each(["multipart", "final commit"])("holds the lock until %s fetch actually aborts, then releases busy state without losing sources or resubmitting", async phase => {
    await act(async () => root.render(<Harness />));
    let aborted = false, resolveStarted!: () => void;
    const started = new Promise<void>(resolve => { resolveStarted = resolve; });
    m.fetch.mockImplementation(async (url: string, options: RequestInit) => {
      if (phase === "final commit" && url.endsWith("/uploads")) return json({ id: SESSION });
      if (phase === "final commit" && !url.endsWith("/commit")) return json({ accepted: true });
      resolveStarted();
      return new Promise((_resolve, reject) => options.signal!.addEventListener("abort", () => { aborted = true; reject(options.signal!.reason); }, { once: true }));
    });
    const file = phase === "multipart" ? new File(["synthetic"], "synthetic.pdf") : new NodeFile([new Uint8Array(25 * 1024 * 1024)], "synthetic.pdf") as unknown as File;
    let operation!: Promise<void>;
    await act(async () => { operation = state.upload("document", [file]); });
    await act(async () => { await started; });
    expect(state.busy).toBe(true); expect(aborted).toBe(false);
    await act(async () => { await state.upload("document", [file]); });
    const count = m.fetch.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(AVOW_UPLOAD_REQUEST_TIMEOUT_MS - 1); });
    expect(state.busy).toBe(true); expect(aborted).toBe(false); expect(m.fetch).toHaveBeenCalledTimes(count);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); await operation; });
    expect(aborted).toBe(true); expect(state.busy).toBe(false); expect(state.uploadProgress).toBeNull();
    expect(state.document).toBe(original); expect(state.draft!.attachments.document).toEqual(["retained-original"]);
    expect(state.error).toContain("refresh the document"); expect(m.fetch).toHaveBeenCalledTimes(count);
    expect(m.fetch.mock.calls.filter(([url]) => url.endsWith(phase === "multipart" ? "/assets" : "/commit"))).toHaveLength(1);
    expect(m.fetch.mock.calls.some(([, options]) => options.method === "DELETE")).toBe(false);
    expect(m.save).not.toHaveBeenCalled(); expect(m.generate).not.toHaveBeenCalled(); expect(m.reload).not.toHaveBeenCalled();
    // Explicit Reload remains available after actual abort; no automatic recovery.
    m.reload.mockResolvedValueOnce({ data: { ...original, revision: 8 } });
    await act(async () => { await state.reload(); });
    expect(m.reload).toHaveBeenCalledOnce(); expect(state.document!.revision).toBe(8); expect(state.error).toBeNull();
  });
});
