// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { notifyManager, QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyAttachments, type AvowDocument } from "@shared/avowprint";

// Real React Query observers with synthetic deferred query functions only. No
// cache seeding, network, database, uploads or providers are used in this proof.
const m = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), generate: vi.fn() }));
vi.mock("@/lib/trpc", () => ({
  trpc: { avowprint: {
    get: { useQuery: (input: { id: string }, options: { enabled: boolean; retry: false; refetchOnWindowFocus: false }) => useQuery<AvowDocument>({
      queryKey: ["synthetic-native-get", input.id], queryFn: () => m.get(input), ...options,
    }) },
    save: { useMutation: () => ({ mutateAsync: m.save }) },
    generate: { useMutation: () => ({ mutateAsync: m.generate }) },
  } },
}));
import { useAvowDocument } from "./useAvowDocument";

const ID = "11111111-1111-4111-8111-111111111111";
const sample = (title: string, id = ID): AvowDocument => ({
  id, avowId: "AVOW-SYNTHETIC", kind: "standalone", title, claimNumber: null,
  revision: 1, status: "draft", createdAt: 1, updatedAt: 1,
  draft: { tl: null, recipients: [], fields: [], routing: "parallel", attachments: emptyAttachments() },
  currentVersion: null, versions: [], assets: [], events: [],
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
let client: QueryClient;
let root: Root;
let host: HTMLDivElement;
let state: ReturnType<typeof useAvowDocument>;
function Harness({ initialDocument }: { initialDocument?: AvowDocument }) {
  state = useAvowDocument(ID, initialDocument);
  return <p>{state.title || "Waiting for a fresh document"}</p>;
}
async function render(key: string, initialDocument?: AvowDocument) {
  await act(async () => root.render(<QueryClientProvider client={client}><Harness key={key} initialDocument={initialDocument} /></QueryClientProvider>));
}
async function settled(check: () => void) {
  await vi.waitFor(async () => { await act(async () => {}); check(); });
}
beforeEach(() => {
  vi.resetAllMocks();
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected network access")));
  notifyManager.setNotifyFunction(callback => { act(callback); });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); client.clear(); host.remove();
  notifyManager.setNotifyFunction(callback => { callback(); });
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

describe("real query observer same-mount request counts", () => {
  it("starts zero native requests for a fresh handoff and performs exactly one delayed native request on explicit Reload", async () => {
    const initial = sample("Fresh company admission");
    const gate = deferred<AvowDocument>();
    m.get.mockReturnValueOnce(gate.promise);
    await render("company", initial);
    expect(state.document).toBe(initial);
    expect(m.get).not.toHaveBeenCalled();
    expect(client.getQueryData(["synthetic-native-get", ID])).toBeUndefined();
    await act(async () => {
      state.changeTitle("Keep local input"); state.changeClaim("TYPED-FULL-REFERENCE");
      state.change(previous => ({ ...previous, composition: { body: "Keep typed independent wording." }, recipients: [{ id: "typed-recipient", name: "Typed Recipient", email: "typed@example.invalid", role: "signer", order: 1, authentication: "email" }] }));
      state.setReviewedId("prior-exact-review");
    });
    const typed = structuredClone(state.draft);
    await render("company", sample("Later company response"));
    expect(state.title).toBe("Keep local input");
    expect(m.get).not.toHaveBeenCalled();
    let reload!: ReturnType<typeof state.reload>;
    await act(async () => { reload = state.reload(); void state.reload(); });
    expect(m.get).toHaveBeenCalledOnce();
    expect(m.get).toHaveBeenCalledWith({ id: ID });
    expect(state.busy).toBe(true);
    expect(state.title).toBe("Keep local input");
    const fresh = { ...sample("Authorized fresh native reload"), revision: 2, updatedAt: 2 };
    await act(async () => { gate.resolve(fresh); await reload; });
    expect(state.document).toEqual(fresh); expect(state.title).toBe("Keep local input");
    expect(state.draft).toEqual(typed); expect(state.claimNumber).toBe("TYPED-FULL-REFERENCE");
    expect(state.dirty).toBe(true); expect(state.busy).toBe(false); expect(state.reviewedId).toBeNull();
    expect(state.recoveryConflict).toEqual(fresh); expect(state.recoveryNotice).toContain("Your inputs were kept");
    expect(m.get).toHaveBeenCalledOnce();
    await act(async () => { await state.save(); });
    expect(state.error).toContain("choose which draft to keep");
    expect(m.save).not.toHaveBeenCalled(); expect(m.generate).not.toHaveBeenCalled();
    await act(async () => state.resolveRecovery("keep-local"));
    expect(state.recoveryConflict).toBeNull(); expect(state.error).toBeNull(); expect(state.dirty).toBe(true);
    expect(state.title).toBe("Keep local input"); expect(state.draft).toEqual(typed); expect(state.claimNumber).toBe("TYPED-FULL-REFERENCE");
    expect(state.document?.revision).toBe(2); expect(state.recoveryNotice).toContain("Save or Continue explicitly");
    expect(m.get).toHaveBeenCalledOnce(); expect(m.save).not.toHaveBeenCalled(); expect(m.generate).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });

  it("uses only the latest reviewed saved draft after an explicit choice, never a later company prop", async () => {
    await render("company", sample("Initial company admission"));
    await act(async () => { state.changeTitle("Typed title to retain until choice"); state.changeClaim("TYPED-REFERENCE"); state.change(previous => ({ ...previous, composition: { body: "Typed wording to retain." } })); });
    const typed = structuredClone(state.draft);
    const first = { ...sample("First saved conflict"), revision: 2 };
    const latest = { ...sample("Latest authorized saved conflict"), revision: 3, claimNumber: "SAVED-REFERENCE", draft: { ...sample("").draft, composition: { body: "Latest saved wording." } } };
    m.get.mockResolvedValueOnce(first).mockResolvedValueOnce(latest);
    await act(async () => { await state.reload(); });
    expect(state.recoveryConflict).toEqual(first); expect(state.title).toBe("Typed title to retain until choice");
    await act(async () => { await state.reload(); });
    expect(state.recoveryConflict).toEqual(latest); expect(state.document?.revision).toBe(3);
    expect(state.draft).toEqual(typed); expect(state.title).toBe("Typed title to retain until choice"); expect(state.claimNumber).toBe("TYPED-REFERENCE");
    await render("company", sample("Later prop must not replace either draft"));
    expect(state.recoveryConflict).toEqual(latest); expect(state.title).toBe("Typed title to retain until choice");
    await act(async () => state.resolveRecovery("use-saved"));
    expect(state.title).toBe(latest.title); expect(state.draft).toEqual(latest.draft); expect(state.claimNumber).toBe("SAVED-REFERENCE");
    expect(state.document).toEqual(latest); expect(state.dirty).toBe(false); expect(state.recoveryConflict).toBeNull(); expect(state.reviewedId).toBeNull();
    expect(m.get).toHaveBeenCalledTimes(2); expect(m.save).not.toHaveBeenCalled(); expect(m.generate).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps an ordinary native remount on a fresh delayed get instead of admitting the prior cached document", async () => {
    m.get.mockResolvedValueOnce(sample("Previous native account result"));
    await render("old-native");
    await settled(() => expect(state.title).toBe("Previous native account result"));
    expect(m.get).toHaveBeenCalledOnce();
    const gate = deferred<AvowDocument>();
    m.get.mockReturnValueOnce(gate.promise);
    await render("new-native");
    expect(m.get).toHaveBeenCalledTimes(2);
    expect(state.document).toBeNull();
    expect(host.textContent).toBe("Waiting for a fresh document");
    await act(async () => gate.resolve(sample("New authorized native result")));
    await settled(() => expect(state.title).toBe("New authorized native result"));
    expect(m.get).toHaveBeenCalledTimes(2);
  });

  it("does not suppress the native request for a wrong-ID handoff", async () => {
    const gate = deferred<AvowDocument>();
    m.get.mockReturnValueOnce(gate.promise);
    await render("wrong", sample("Must not be adopted", "22222222-2222-4222-8222-222222222222"));
    expect(m.get).toHaveBeenCalledOnce();
    expect(state.document).toBeNull();
    await act(async () => gate.resolve(sample("Fresh exact native result")));
    await settled(() => expect(state.title).toBe("Fresh exact native result"));
  });

  it("ignores a prior native observer error for a valid handoff and never falls back to initial input after a denied fresh Reload", async () => {
    m.get.mockRejectedValueOnce(new Error("Prior native read failure"));
    await render("failed-native");
    await settled(() => expect(state.query.error?.message).toBe("Prior native read failure"));
    const initial = sample("Fresh company-authorized result");
    await render("company-after-error", initial);
    expect(state.document).toBe(initial);
    expect(state.error).toBeNull();
    expect(m.get).toHaveBeenCalledOnce();
    await act(async () => state.changeTitle("Keep edits despite access loss"));
    const gate = deferred<AvowDocument>();
    m.get.mockReturnValueOnce(gate.promise);
    let reload!: ReturnType<typeof state.reload>;
    await act(async () => { reload = state.reload(); });
    expect(m.get).toHaveBeenCalledTimes(2);
    await act(async () => { gate.reject(new Error("Access revoked on native get")); await reload; });
    expect(state.error).toBe("Access revoked on native get");
    expect(state.title).toBe("Keep edits despite access loss");
    expect(state.document).toBe(initial);
    expect(state.dirty).toBe(true);
    await render("company-after-error", sample("Must not become a fallback"));
    expect(state.title).toBe("Keep edits despite access loss");
    expect(m.get).toHaveBeenCalledTimes(2);
  });
});
