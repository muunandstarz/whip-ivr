// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRESENTER_MODULE_IDS } from "@shared/academyPresenter";
const h = vi.hoisted(() => ({
  user: { id: 1, role: "admin", openId: "fixture-owner" } as any,
  loading: false,
  error: null as any,
  preview: false,
  impersonating: null as any,
  query: {} as any,
  refetch: vi.fn(),
  useQuery: vi.fn(),
  renew: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: h.user, loading: h.loading, error: h.error }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    isImpersonating: h.preview,
    impersonating: h.impersonating,
  }),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    academyPresenter: {
      access: {
        useQuery: (...args: any[]) => {
          h.useQuery(...args);
          return { ...h.query, refetch: h.refetch };
        },
      },
      renew: { useMutation: () => ({ mutateAsync: h.renew }) },
    },
  },
}));
import ClaimsAcademyPresenter from "./ClaimsAcademyPresenter";
import { readPresenterEvent } from "@shared/academyPresenterProtocol";
import { useAcademyPresenter } from "@/hooks/useAcademyPresenter";
let root: Root;
let host: HTMLDivElement;
const grant = (nonce = "fresh-fixture-nonce", viewerId = 1) => ({
  path: `/api/academy-presenter/${"a".repeat(43)}/index.html`,
  nonce,
  viewerId,
  expiresAt: Date.now() + 300000,
  absoluteExpiresAt: Date.now() + 7200000,
});
const render = async () => {
  await act(async () =>
    root.render(React.createElement(ClaimsAcademyPresenter))
  );
};
const frame = () => {
  const f = host.querySelector<HTMLIFrameElement>("iframe");
  if (f && !f.contentWindow)
    Object.defineProperty(f, "contentWindow", {
      value: { postMessage: vi.fn() },
    });
  return f;
};
async function message(
  data: any,
  origin = "null",
  source?: MessageEventSource | null
) {
  await act(async () =>
    window.dispatchEvent(
      new MessageEvent("message", {
        origin,
        source: source === undefined ? frame()?.contentWindow : source,
        data,
      })
    )
  );
}
const event = (extra: any = {}) => ({
  source: "whip-claims-academy",
  mode: "presenter",
  version: 1,
  nonce: h.query.data.nonce,
  type: "ready",
  module: "o-teams",
  modules: PRESENTER_MODULE_IDS.length,
  ...extra,
});
const button = (text: string) =>
  Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
    b => b.textContent === text
  )!;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).React = React;
  const consoleError = console.error.bind(console);
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (!String(args[0]).includes("Iframe page loading is disabled"))
      consoleError(...args);
  });
  vi.clearAllMocks();
  h.user = { id: 1, role: "admin", openId: "fixture-owner" };
  h.loading = false;
  h.error = null;
  h.preview = false;
  h.impersonating = null;
  h.query = { data: grant(), isFetching: false, error: null, dataUpdatedAt: 1 };
  h.refetch.mockImplementation(async () => ({
    data: h.query.data,
    error: h.query.error,
    dataUpdatedAt: h.query.dataUpdatedAt,
  }));
  h.renew.mockImplementation(async () => ({
    ...h.query.data,
    expiresAt: Date.now() + 300000,
  }));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
describe("private presenter identity and message lifecycle", () => {
  it("does not renew a catalog/card-only hook and disposes its expiry timer", async () => {
    vi.useFakeTimers();
    h.query.data = grant();
    function CatalogProbe() {
      const { access } = useAcademyPresenter();
      return React.createElement("span", null, access ? "allowed" : "denied");
    }
    await act(async () => root.render(React.createElement(CatalogProbe)));
    expect(host.textContent).toBe("allowed");
    await act(async () => vi.advanceTimersByTimeAsync(300_000));
    expect(host.textContent).toBe("denied");
    expect(h.renew).not.toHaveBeenCalled();
    expect(h.refetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("mounts only after fresh native-owner capability and isolates source iframe", async () => {
    await render();
    expect(frame()).not.toBeNull();
    expect(frame()?.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame()?.getAttribute("allow")).toBe("fullscreen");
    expect(frame()?.src).toContain("/api/academy-presenter/");
    expect(host.textContent).toContain("separate snapshot");
    expect(h.useQuery).toHaveBeenCalledWith(
      expect.objectContaining({ viewerId: 1 }),
      expect.objectContaining({
        staleTime: 0,
        gcTime: 0,
        retry: false,
        enabled: false,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
      })
    );
  });
  it("ignores foreign origins/windows, stale nonce, wrong mode/source, unknown module, malformed and extra fields", async () => {
    await render();
    const target = frame()!.contentWindow!;
    for (const data of [
      null,
      [],
      {},
      event({ nonce: "old" }),
      event({ module: "i-am-not-allowlisted" }),
      event({ mode: "learner" }),
      event({ source: "untrusted" }),
      event({ url: "https://evil.test" }),
      event({ modules: 999 }),
      event({ type: "complete" }),
    ])
      await message(data);
    await message(event(), "https://foreign.test");
    await message(event(), "null", window);
    expect(button("Present").disabled).toBe(true);
    await message(event());
    expect(button("Present").disabled).toBe(false);
    expect(
      readPresenterEvent(
        {
          origin: "null",
          source: target,
          data: event({ type: "present", modules: undefined, on: "true" }),
        },
        target,
        h.query.data.nonce
      )
    ).toBeNull();
    const post = vi.spyOn(target, "postMessage");
    await act(async () => button("Present").click());
    expect(post).toHaveBeenCalledWith(
      {
        source: "whip-claims-desk",
        nonce: h.query.data.nonce,
        type: "open",
        module: "o-teams",
        present: true,
      },
      "*"
    );
    await act(async () =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    );
    expect(post).toHaveBeenLastCalledWith(
      {
        source: "whip-claims-desk",
        nonce: h.query.data.nonce,
        type: "exit-present",
      },
      "*"
    );
  });
  it("removes iframe immediately in preview and never revives stale capability on preview exit", async () => {
    await render();
    const oldWindow = frame()!.contentWindow;
    const oldRequestId = h.useQuery.mock.lastCall![0].requestId;
    h.preview = true;
    h.impersonating = { id: 7 };
    await render();
    expect(frame()).toBeNull();
    let resolve: (value: any) => void = () => {};
    h.refetch.mockImplementationOnce(() => new Promise(r => (resolve = r)));
    h.preview = false;
    h.impersonating = null;
    await render();
    expect(frame()).toBeNull();
    expect(h.useQuery.mock.lastCall![0].requestId).not.toBe(oldRequestId);
    await message(event(), "null", oldWindow);
    await act(async () =>
      resolve({ data: grant("new-nonce"), error: null, dataUpdatedAt: 2 })
    );
    // Only the response from this scope's explicit fresh request is adopted;
    // stale shared-query data is not authoritative and cannot replace it.
    expect(frame()).not.toBeNull();
    expect(frame()!.contentWindow).not.toBe(oldWindow);
  });
  it("enters fullscreen without reopening an active module or resetting its current slide", async () => {
    await render();
    const original = frame()!;
    const target = original.contentWindow!;
    const post = vi.spyOn(target, "postMessage");
    const request = vi.fn(async () => {});
    Object.defineProperty(original.parentElement!, "requestFullscreen", {
      configurable: true,
      value: request,
    });
    await message(event());
    const { modules: _modules, ...presentEvent } = event({
      type: "present",
      on: true,
    });
    await message(presentEvent);
    post.mockClear();
    await act(async () => button("Fullscreen").click());
    expect(request).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
    expect(frame()).toBe(original);
    expect(button("Exit present").disabled).toBe(false);
    await act(async () => button("Present").click());
    expect(post).not.toHaveBeenCalled();
    expect(frame()).toBe(original);
  });
  it("starts present mode before requesting fullscreen from rehearsal", async () => {
    await render();
    const original = frame()!;
    const post = vi.spyOn(original.contentWindow!, "postMessage");
    const request = vi.fn(async () => {});
    Object.defineProperty(original.parentElement!, "requestFullscreen", {
      configurable: true,
      value: request,
    });
    await message(event());
    await act(async () => button("Fullscreen").click());
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ type: "open", module: "o-teams", present: true }),
      "*"
    );
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("keeps valid frame during transient fetching but fails closed for auth, query errors, expiry or another account", async () => {
    await render();
    const original = frame();
    expect(frame()).not.toBeNull();
    h.query.isFetching = true;
    await render();
    expect(frame()).toBe(original);
    h.query.isFetching = false;
    h.loading = true;
    await render();
    expect(frame()).toBeNull();
    h.loading = false;
    h.query.error = new Error("Offline");
    await render();
    expect(frame()).toBeNull();
    h.query.error = null;
    h.user = { id: 2, role: "admin", openId: "another-owner" };
    await render();
    expect(frame()).toBeNull();
    h.user = { id: 1, role: "user" };
    await render();
    expect(frame()).toBeNull();
    h.user = null;
    await render();
    expect(frame()).toBeNull();
    h.user = { id: 1, role: "admin" };
    h.query.data = { ...grant(), expiresAt: Date.now() - 1 };
    await render();
    expect(frame()).toBeNull();
  });
  it("drops in-flight refresh if identity changes before response and removes listeners on unmount", async () => {
    let resolve: (value: any) => void = () => {};
    h.refetch.mockImplementationOnce(() => new Promise(r => (resolve = r)));
    await render();
    expect(frame()).toBeNull();
    h.preview = true;
    h.impersonating = { id: 8 };
    await render();
    await act(async () => resolve({ data: grant(), error: null }));
    expect(frame()).toBeNull();
    h.preview = false;
    h.impersonating = null;
    await render();
    await message(event());
    const remove = vi.spyOn(window, "removeEventListener");
    await act(async () => root.unmount());
    expect(remove).toHaveBeenCalledWith("message", expect.any(Function));
    root = createRoot(host);
  });
  it("keeps the same iframe, nonce, module, hash and fullscreen for more than ten minutes of renewals", async () => {
    vi.useFakeTimers();
    h.query.data = grant();
    const absolute = h.query.data.absoluteExpiresAt;
    await render();
    const original = frame()!;
    const source = original.getAttribute("src");
    const win = original.contentWindow;
    const stage = original.parentElement!;
    const exit = vi.fn(async () => {});
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: stage,
    });
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      value: exit,
    });
    await message(event());
    const { modules: _modules, ...presentEvent } = event({
      type: "present",
      on: true,
    });
    await message(presentEvent);
    for (let minute = 0; minute < 13; minute++) {
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(frame()).toBe(original);
      expect(frame()!.contentWindow).toBe(win);
      expect(frame()!.getAttribute("src")).toBe(source);
      expect(button("Exit present").disabled).toBe(false);
      expect(document.fullscreenElement).toBe(stage);
    }
    expect(h.renew).toHaveBeenCalledTimes(3);
    expect(h.refetch).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();
    expect(h.renew).toHaveBeenLastCalledWith({
      origin: window.location.origin,
      viewerId: 1,
      capability: "a".repeat(43),
    });
    expect(h.query.data.absoluteExpiresAt).toBe(absolute);
    // Unmount must exit fullscreen, remove listeners and all UI timers.
    await act(async () => root.unmount());
    expect(exit).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: null,
    });
    root = createRoot(host);
  });
  it.each(["denial", "network"])(
    "tears down immediately on renewal %s without issuing a fallback grant",
    async failure => {
      vi.useFakeTimers();
      h.query.data = grant();
      h.renew.mockRejectedValueOnce(new Error(failure));
      await render();
      await act(async () => vi.advanceTimersByTimeAsync(240_000));
      expect(frame()).toBeNull();
      expect(h.refetch).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      await act(async () => vi.advanceTimersByTimeAsync(600_000));
      expect(h.renew).toHaveBeenCalledTimes(1);
      expect(frame()).toBeNull();
    }
  );
  it("expires a hung renewal and never revives it from a late success", async () => {
    vi.useFakeTimers();
    h.query.data = grant();
    let resolve: (value: any) => void = () => {};
    h.renew.mockImplementationOnce(() => new Promise(r => (resolve = r)));
    await render();
    await act(async () => vi.advanceTimersByTimeAsync(240_000));
    expect(frame()).not.toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(frame()).toBeNull();
    await act(async () =>
      resolve({ ...h.query.data, expiresAt: Date.now() + 300000 })
    );
    expect(frame()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("does not revive an expired grant after a suspended tab misses its renewal timer", async () => {
    vi.useFakeTimers();
    h.query.data = grant();
    await render();
    vi.setSystemTime(Date.now() + 600_000);
    await act(async () => vi.advanceTimersByTimeAsync(240_000));
    expect(frame()).toBeNull();
    expect(h.renew).not.toHaveBeenCalled();
  });
  it("stops at the absolute two-hour deadline without a new access request", async () => {
    vi.useFakeTimers();
    h.query.data = grant();
    const deadline = h.query.data.absoluteExpiresAt;
    h.renew.mockImplementation(async () => ({
      ...h.query.data,
      expiresAt: Math.min(Date.now() + 300000, deadline),
    }));
    await render();
    const original = frame();
    for (let minute = 0; minute < 119; minute++)
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(frame()).toBe(original);
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(frame()).toBeNull();
    expect(h.refetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["preview", "account", "unmount"])(
    "ignores in-flight renewal after %s and cancels its timers",
    async change => {
      vi.useFakeTimers();
      h.query.data = grant();
      let resolve: (value: any) => void = () => {};
      h.renew.mockImplementationOnce(() => new Promise(r => (resolve = r)));
      await render();
      await act(async () => vi.advanceTimersByTimeAsync(240_000));
      if (change === "unmount") {
        await act(async () => root.unmount());
        root = createRoot(host);
      } else {
        if (change === "preview") h.preview = true;
        else h.user = { ...h.user, id: 2 };
        await render();
      }
      expect(frame()).toBeNull();
      await act(async () =>
        resolve({ ...h.query.data, expiresAt: Date.now() + 300000 })
      );
      expect(frame()).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    }
  );
  it.each(["path", "nonce", "absoluteExpiresAt"])(
    "rejects a renewal that rotates %s",
    async field => {
      vi.useFakeTimers();
      h.query.data = grant();
      h.renew.mockImplementationOnce(async () => ({
        ...h.query.data,
        expiresAt: Date.now() + 300000,
        [field]:
          field === "absoluteExpiresAt" ? Date.now() + 7200000 : "rotated",
      }));
      await render();
      await act(async () => vi.advanceTimersByTimeAsync(240_000));
      expect(frame()).toBeNull();
    }
  );
});
