// @vitest-environment happy-dom
import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  type MutationKey,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ClaimsDeskCallbackQueue,
  ClaimsDeskScope,
} from "@shared/claimsDeskMetrics";

type Viewer = { id: number; role: string; handlerProfileId?: number | null };
type PreviewHandler = { id: number; name: string; email: string };
const mocks = vi.hoisted(() => ({
  user: null as Viewer | null,
  isImpersonating: false,
  impersonating: null as PreviewHandler | null,
  data: undefined as ClaimsDeskCallbackQueue | undefined,
  error: null as Error | null,
  isFetching: false,
  useQuery: vi.fn(),
  refetch: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    isImpersonating: mocks.isImpersonating,
    impersonating: mocks.impersonating,
  }),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: { claimsDesk: { callbackQueue: { useQuery: mocks.useQuery } } },
}));
import { useCallbackPriority } from "./useCallbackPriority";

const ownViewer: Viewer = { id: 1, role: "user", handlerProfileId: 11 };
const adminViewer: Viewer = { id: 2, role: "admin", handlerProfileId: null };
const previewHandler: PreviewHandler = {
  id: 22,
  name: "Synthetic preview",
  email: "preview@example.test",
};
function handlerScope(id = 11): ClaimsDeskScope {
  return {
    kind: "handler",
    handlerId: id,
    handlerName: "Synthetic handler",
    sourceHandlerIds: [id],
  };
}
const allScope: ClaimsDeskScope = {
  kind: "all",
  handlerId: null,
  handlerName: null,
  sourceHandlerIds: [],
};
function queue(
  scope: ClaimsDeskScope = handlerScope()
): ClaimsDeskCallbackQueue {
  return {
    now: new Date("2026-12-01T12:00:00Z"),
    scope,
    overdue: 2,
    dueSoon: 1,
    totalOpen: 3,
    rows: [],
    handlerSummary: [],
  };
}

let client: QueryClient;
let root: Root;
let container: HTMLDivElement;
let mounted: boolean;
const states = new Map<string, ReturnType<typeof useCallbackPriority>>();
function Consumer({ name }: { name: string }) {
  states.set(name, useCallbackPriority());
  return null;
}
async function render(names = ["home"], strict = false) {
  const consumers = names.map(name => <Consumer key={name} name={name} />);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        {strict ? <StrictMode>{consumers}</StrictMode> : consumers}
      </QueryClientProvider>
    );
  });
}
function current(name = "home") {
  return states.get(name)!;
}
async function execute(key: MutationKey | undefined) {
  // A real cache mutation with an entirely local function exercises actual
  // added/pending/success notifications, not a hand-built event lookalike.
  const mutation = client.getMutationCache().build(client, {
    mutationKey: key,
    mutationFn: async () => ({ ok: true }),
    retry: false,
    gcTime: Infinity,
  });
  await act(async () => {
    await mutation.execute(undefined);
  });
}
const invalidationTargets = ["callbackQueue", "focus", "snapshot", "intakeToReturnCount"].map(
  name => ({
    queryKey: [["claimsDesk", name]],
  })
).concat([{ queryKey: [["intake", "cohortCounts"]] }]);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockRejectedValue(
    new Error("Unexpected network call in isolated hook test")
  );
  mocks.user = { ...ownViewer };
  mocks.isImpersonating = false;
  mocks.impersonating = null;
  mocks.data = queue();
  mocks.error = null;
  mocks.isFetching = false;
  mocks.refetch.mockResolvedValue({ data: mocks.data });
  mocks.useQuery.mockImplementation(() => ({
    data: mocks.data,
    error: mocks.error,
    isFetching: mocks.isFetching,
    refetch: mocks.refetch,
  }));
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  states.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mounted = true;
});
afterEach(async () => {
  if (mounted)
    await act(async () => {
      root.unmount();
    });
  client.clear();
  container.remove();
  expect(mocks.fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useCallbackPriority shared mutation invalidation", () => {
  it.each(["callbacks.log", "intake.reassign", "intake.update", "intake.create", "handlerActions.calledBack"])(
    "invalidates each feed once for successful %s with two consumers",
    async path => {
      const subscribe = vi.spyOn(client.getMutationCache(), "subscribe");
      const invalidate = vi.spyOn(client, "invalidateQueries");
      for (const name of ["callbackQueue", "focus", "snapshot", "intakeToReturnCount", "other"]) {
        client.setQueryData(
          [
            ["claimsDesk", name],
            { input: { previewHandlerId: null }, type: "query" },
          ],
          { synthetic: true }
        );
      }
      for (const input of [{}, { handlerId: 11 }, { handlerId: 22 }])
        client.setQueryData([["intake", "cohortCounts"], { input, type: "query" }], { recent: 3, older: 8 });
      await render(["home", "navigation"]);
      expect(subscribe).toHaveBeenCalledTimes(1);
      expect(invalidate).not.toHaveBeenCalled();

      await execute([path.split(".")]);

      expect(invalidate.mock.calls).toEqual(
        invalidationTargets.map(target => [target])
      );
      for (const name of ["callbackQueue", "focus", "snapshot", "intakeToReturnCount"]) {
        expect(
          client.getQueryState([
            ["claimsDesk", name],
            { input: { previewHandlerId: null }, type: "query" },
          ])?.isInvalidated
        ).toBe(true);
      }
      for (const input of [{}, { handlerId: 11 }, { handlerId: 22 }])
        expect(client.getQueryState([["intake", "cohortCounts"], { input, type: "query" }])?.isInvalidated).toBe(true);
      expect(
        client.getQueryState([
          ["claimsDesk", "other"],
          { input: { previewHandlerId: null }, type: "query" },
        ])?.isInvalidated
      ).toBe(false);
    }
  );

  it.each([
    { label: "unrelated callback read", key: [["callbacks", "list"]] },
    { label: "unrelated settings write", key: [["settings", "update"]] },
    {
      label: "longer path sharing a prefix",
      key: [["callbacks", "log", "other"]],
    },
    { label: "flattened non-tRPC key", key: ["callbacks.log"] },
    { label: "missing key", key: undefined },
  ])("ignores successful $label mutations", async ({ key }) => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await render(["home", "navigation"]);
    await execute(key);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("ignores added/pending notifications and only invalidates on success", async () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await render(["home", "navigation"]);
    let resolve!: () => void;
    const gate = new Promise<void>(done => {
      resolve = done;
    });
    const mutation = client.getMutationCache().build(client, {
      mutationKey: [["callbacks", "log"]],
      mutationFn: () => gate,
      gcTime: Infinity,
    });
    expect(invalidate).not.toHaveBeenCalled();
    let operation!: Promise<void>;
    await act(async () => {
      operation = mutation.execute(undefined);
    });
    expect(mutation.state.status).toBe("pending");
    expect(invalidate).not.toHaveBeenCalled();
    await act(async () => {
      resolve();
      await operation;
    });
    expect(invalidate.mock.calls).toEqual(
      invalidationTargets.map(target => [target])
    );
    invalidate.mockClear();
    client.getMutationCache().remove(mutation);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it.each(["callbacks.log", "intake.reassign", "intake.update", "intake.create", "handlerActions.calledBack"])(
    "ignores failed %s mutations",
    async path => {
      const invalidate = vi.spyOn(client, "invalidateQueries");
      await render(["home", "navigation"]);
      const error = new Error("Synthetic mutation failure");
      const mutation = client.getMutationCache().build(client, {
        mutationKey: [path.split(".")],
        mutationFn: async () => {
          throw error;
        },
        retry: false,
        gcTime: Infinity,
      });
      await act(async () => {
        await expect(mutation.execute(undefined)).rejects.toBe(error);
      });
      expect(mutation.state.status).toBe("error");
      expect(invalidate).not.toHaveBeenCalled();
    }
  );

  it("keeps its sole listener until the last consumer leaves, then resubscribes cleanly", async () => {
    const cache = client.getMutationCache();
    const realSubscribe = cache.subscribe.bind(cache);
    const unsubscribes: ReturnType<typeof vi.fn>[] = [];
    const subscribe = vi
      .spyOn(cache, "subscribe")
      .mockImplementation(listener => {
        const unsubscribe = vi.fn(realSubscribe(listener));
        unsubscribes.push(unsubscribe);
        return unsubscribe;
      });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await render(["home", "navigation"]);
    expect(subscribe).toHaveBeenCalledTimes(1);
    await render(["home"]);
    expect(unsubscribes[0]).not.toHaveBeenCalled();
    await execute([["callbacks", "log"]]);
    expect(invalidate).toHaveBeenCalledTimes(5);
    await render([]);
    expect(unsubscribes[0]).toHaveBeenCalledTimes(1);
    invalidate.mockClear();
    await execute([["intake", "update"]]);
    expect(invalidate).not.toHaveBeenCalled();

    await render(["home", "navigation"]);
    expect(subscribe).toHaveBeenCalledTimes(2);
    await execute([["intake", "reassign"]]);
    expect(invalidate.mock.calls).toEqual(
      invalidationTargets.map(target => [target])
    );
    await act(async () => {
      root.unmount();
    });
    mounted = false;
    expect(unsubscribes[1]).toHaveBeenCalledTimes(1);
  });

  it("does not duplicate invalidation after React19 StrictMode effect replay", async () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await render(["home", "navigation"], true);
    await execute([["callbacks", "log"]]);
    expect(invalidate.mock.calls).toEqual(
      invalidationTargets.map(target => [target])
    );
    await act(async () => {
      root.unmount();
    });
    mounted = false;
    invalidate.mockClear();
    await execute([["callbacks", "log"]]);
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe("useCallbackPriority viewer and scope safety", () => {
  it("enables an authenticated own-scope feed with foreground-only hourly refresh", async () => {
    await render();
    expect(mocks.useQuery).toHaveBeenLastCalledWith(
      { previewHandlerId: null },
      {
        enabled: true,
        retry: false,
        staleTime: 3_600_000,
        refetchInterval: 3_600_000,
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
        refetchOnMount: "always",
      }
    );
    expect(current()).toMatchObject({
      data: mocks.data,
      loading: false,
      refreshing: false,
      error: false,
      missingProfile: false,
      preview: false,
      viewerKey: "1:user:native:11",
    });
    expect(current().refetch).toBe(mocks.refetch);
    expect(mocks.refetch).not.toHaveBeenCalled();
  });

  it("keeps explicit manual refetch available immediately for a fresh own-scope queue", async () => {
    await render();
    expect(current().data).toBe(mocks.data);
    expect(mocks.refetch).not.toHaveBeenCalled();
    await act(async () => {
      await current().refetch();
    });
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    expect(current().data).toBe(mocks.data);
    expect(current().viewerKey).toBe("1:user:native:11");
  });

  it("accepts the viewer among a merged handler scope's source identities", async () => {
    mocks.data = queue({ ...handlerScope(99), sourceHandlerIds: [99, 11] });
    await render();
    expect(current().data).toBe(mocks.data);
  });

  it.each([
    {
      label: "signed out with own cached scope",
      user: null,
      scope: handlerScope(),
      missing: false,
    },
    {
      label: "signed out with admin cached scope",
      user: null,
      scope: allScope,
      missing: false,
    },
    {
      label: "missing own profile",
      user: { ...ownViewer, handlerProfileId: null },
      scope: handlerScope(),
      missing: true,
    },
    {
      label: "absent own profile",
      user: { id: 1, role: "user" },
      scope: handlerScope(),
      missing: true,
    },
    {
      label: "zero own profile",
      user: { ...ownViewer, handlerProfileId: 0 },
      scope: handlerScope(),
      missing: true,
    },
  ])("fails closed for $label", async ({ user, scope, missing }) => {
    mocks.user = user;
    mocks.data = queue(scope);
    await render();
    expect(current()).toMatchObject({
      data: undefined,
      loading: false,
      missingProfile: missing,
    });
    expect(mocks.useQuery).toHaveBeenLastCalledWith(
      { previewHandlerId: null },
      expect.objectContaining({ enabled: false })
    );
    expect(mocks.refetch).not.toHaveBeenCalled();
  });

  it("lets a native admin without a handler profile see only all-handler scope", async () => {
    mocks.user = { ...adminViewer };
    mocks.data = queue(allScope);
    await render();
    expect(current()).toMatchObject({
      data: mocks.data,
      missingProfile: false,
      viewerKey: "2:admin:native:all",
    });
    expect(mocks.useQuery).toHaveBeenLastCalledWith(
      { previewHandlerId: null },
      expect.objectContaining({ enabled: true })
    );
    mocks.data = queue(handlerScope());
    await render();
    expect(current().data).toBeUndefined();
  });

  it.each([
    { label: "all-handler response for a handler", scope: allScope },
    { label: "another handler's response", scope: handlerScope(22) },
    {
      label: "matching handlerId without authorized source identity",
      scope: { ...handlerScope(), sourceHandlerIds: [] },
    },
  ])("hides $label", async ({ scope }) => {
    mocks.data = queue(scope);
    await render();
    expect(current().data).toBeUndefined();
    expect(current()).toMatchObject({
      loading: true,
      missingProfile: false,
      error: false,
    });
  });

  it("uses the preview identity rather than native admin or own scope", async () => {
    mocks.user = { ...adminViewer, handlerProfileId: 11 };
    mocks.isImpersonating = true;
    mocks.impersonating = { ...previewHandler };
    mocks.data = queue(handlerScope(22));
    await render();
    expect(current()).toMatchObject({
      data: mocks.data,
      preview: true,
      missingProfile: false,
      viewerKey: "2:admin:preview:22",
    });
    expect(mocks.useQuery).toHaveBeenLastCalledWith(
      { previewHandlerId: 22 },
      expect.objectContaining({ enabled: true })
    );
    for (const scope of [allScope, handlerScope(11), handlerScope(33)]) {
      mocks.data = queue(scope);
      await render();
      expect(current().data).toBeUndefined();
    }
  });

  it.each([
    {
      label: "active preview without identity",
      active: true,
      handler: null,
      input: null,
    },
    {
      label: "inactive preview retaining identity",
      active: false,
      handler: previewHandler,
      input: null,
    },
    {
      label: "active preview with zero identity",
      active: true,
      handler: { ...previewHandler, id: 0 },
      input: 0,
    },
  ])(
    "disables and hides cached admin data for $label",
    async ({ active, handler, input }) => {
      mocks.user = { ...adminViewer };
      mocks.isImpersonating = active;
      mocks.impersonating = handler;
      mocks.data = queue(allScope);
      await render();
      expect(current()).toMatchObject({
        data: undefined,
        loading: false,
        missingProfile: true,
      });
      expect(mocks.useQuery).toHaveBeenLastCalledWith(
        { previewHandlerId: input },
        expect.objectContaining({ enabled: false })
      );
    }
  );

  it("hides previously valid cached data on query error, and exposes fetch/loading state", async () => {
    await render();
    expect(current().data).toBe(mocks.data);
    mocks.error = new Error("Synthetic scope/auth query error");
    mocks.isFetching = true;
    await render();
    expect(current()).toMatchObject({
      data: undefined,
      error: true,
      loading: false,
      refreshing: true,
    });
    mocks.error = null;
    mocks.data = undefined;
    await render();
    expect(current()).toMatchObject({
      data: undefined,
      error: false,
      loading: true,
      refreshing: true,
    });
    mocks.data = {
      ...queue(),
      scope: undefined,
    } as unknown as ClaimsDeskCallbackQueue;
    await render();
    expect(current().data).toBeUndefined();
  });

  it("refreshes on viewer identity/handler changes, not ordinary rerenders or logout", async () => {
    await render();
    await render();
    expect(mocks.refetch).not.toHaveBeenCalled();
    mocks.user = { ...ownViewer, id: 3 };
    await render();
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    mocks.user = { ...mocks.user, handlerProfileId: 22 };
    await render();
    expect(current().data).toBeUndefined();
    expect(current().viewerKey).toBe("3:user:native:22");
    expect(mocks.refetch).toHaveBeenCalledTimes(2);
    mocks.data = queue(handlerScope(22));
    await render();
    expect(current().data).toBe(mocks.data);
    expect(mocks.refetch).toHaveBeenCalledTimes(2);
    mocks.user = null;
    await render();
    expect(current()).toMatchObject({
      data: undefined,
      loading: false,
      viewerKey: "signed-out::native:unlinked",
    });
    expect(mocks.refetch).toHaveBeenCalledTimes(2);
    mocks.user = { ...ownViewer, handlerProfileId: null };
    await render();
    expect(current().missingProfile).toBe(true);
    expect(mocks.refetch).toHaveBeenCalledTimes(2);
    mocks.user = { ...ownViewer };
    await render();
    expect(mocks.refetch).toHaveBeenCalledTimes(3);
  });

  it("refreshes on entering/switching/leaving preview and native role changes", async () => {
    mocks.user = { ...adminViewer, handlerProfileId: 11 };
    mocks.data = queue(allScope);
    await render();
    mocks.isImpersonating = true;
    mocks.impersonating = { ...previewHandler };
    await render();
    expect(current().data).toBeUndefined();
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    mocks.data = queue(handlerScope(22));
    await render();
    expect(current().data).toBe(mocks.data);
    mocks.impersonating = { ...previewHandler, id: 33 };
    await render();
    expect(current().data).toBeUndefined();
    expect(mocks.refetch).toHaveBeenCalledTimes(2);
    mocks.isImpersonating = false;
    mocks.impersonating = null;
    await render();
    expect(current()).toMatchObject({
      data: undefined,
      viewerKey: "2:admin:native:all",
    });
    expect(mocks.refetch).toHaveBeenCalledTimes(3);
    mocks.data = queue(allScope);
    mocks.user = { ...mocks.user!, role: "user" };
    await render();
    expect(current()).toMatchObject({
      data: undefined,
      viewerKey: "2:user:native:11",
    });
    expect(mocks.refetch).toHaveBeenCalledTimes(4);
  });
});
