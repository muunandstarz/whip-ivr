// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ClaimsDeskAskCitation,
  ClaimsDeskAskResponse,
} from "@shared/claimsDeskAsk";
const api = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  reset: vi.fn(),
  useMutation: vi.fn(),
  auth: {
    user: { id: 1, role: "admin", handlerProfileId: null as number | null },
    loading: false,
  },
  preview: null as { id: number; name: string; email: string } | null,
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    claimsDeskAsk: {
      ask: {
        useMutation: (options: unknown) => {
          api.useMutation(options);
          return { mutateAsync: api.mutateAsync, reset: api.reset };
        },
      },
    },
  },
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => api.auth }));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ impersonating: api.preview }),
}));
import AskClaimsDesk, {
  hasVerifiedClaimsDeskAnswer,
  safeClaimsDeskCitationHref,
} from "./AskClaimsDesk";

// All answers, counts, dates and citations are synthetic fixtures, not live reference verification.
const synthetic: ClaimsDeskAskResponse = {
  answer:
    "SYNTHETIC MOCK ONLY — No verified percentage is asserted. [model link](https://untrusted.example/claim) stays plain text.",
  citations: [
    {
      sourceId: "mock:government",
      title: "Synthetic government source",
      url: "https://dor.georgia.gov/synthetic-test-only",
      kind: "verified_reference",
      verifiedAt: "2026-12-02T04:00:00.000Z",
    },
    {
      sourceId: "mock:metrics",
      title: "Synthetic captured inbound aggregates",
      url: "/call-tracking",
      kind: "app_metrics",
    },
  ],
  uncertainty: [
    "Synthetic uncertainty — tax basis and effective date need verification.",
  ],
  limitations: ["Synthetic evidence only; not a claim decision."],
  provenance: {
    provider: "anthropic",
    model: "claude-synthetic-fixture",
    sourceBasis: "Synthetic authorized snapshot + mock reference metadata only",
    runAt: "2026-12-02T04:00:01.000Z",
    humanReviewRequired: true,
    scope: { kind: "all", handlerId: null, sourceHandlerIds: [] },
    snapshotAt: "2026-12-02T04:00:00.000Z",
    referenceDate: "2026-12-02",
    referenceStatus: "verified",
    state: "GA",
  },
};
let container: HTMLDivElement, root: Root;
let onOpen: ReturnType<typeof vi.fn>;
const allButtons = () => [
  ...document.querySelectorAll<HTMLButtonElement>("button"),
];
function button(text: string) {
  const found = allButtons().find(
    element => element.textContent?.trim() === text
  );
  if (!found) throw new Error(`Button missing: ${text}`);
  return found;
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const textarea = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
const result = () => document.querySelector('[aria-label="Claude answer"]');
async function render() {
  await act(async () =>
    root.render(
      React.createElement(AskClaimsDesk, {
        onOpen,
        triggerClassName: "synthetic-trigger",
      })
    )
  );
}
async function click(text: string) {
  await act(async () => button(text).click());
}
async function open() {
  await click("Ask Claims Desk");
}
async function setValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
) {
  await act(async () => {
    const proto =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : element instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
const statePicker = () =>
  document.querySelectorAll<HTMLSelectElement>("select")[0];
const periodPicker = () =>
  document.querySelectorAll<HTMLSelectElement>("select")[1];
function pending() {
  let resolve!: (value: ClaimsDeskAskResponse) => void;
  let reject!: (reason: Error) => void;
  api.mutateAsync.mockImplementationOnce(
    () =>
      new Promise<ClaimsDeskAskResponse>((done, fail) => {
        resolve = done;
        reject = fail;
      })
  );
  return {
    resolve: (value = synthetic) => resolve(value),
    reject: (error: Error) => reject(error),
  };
}
beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.auth = {
    user: { id: 1, role: "admin", handlerProfileId: null },
    loading: false,
  };
  api.preview = null;
  api.mutateAsync.mockReset().mockResolvedValue(synthetic);
  api.reset.mockReset();
  api.useMutation.mockReset();
  onOpen = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await render();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Ask Claims Desk — component with synthetic API only", () => {
  it("opens an accessible non-floating dialog without any mutation; suggestions and edits populate draft only", async () => {
    expect(dialog()).toBeNull();
    expect(button("Ask Claims Desk").className).toContain("synthetic-trigger");
    expect(api.mutateAsync).not.toHaveBeenCalled();
    await open();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(dialog()?.getAttribute("aria-labelledby")).toBeTruthy();
    expect(dialog()?.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.activeElement).toBe(textarea());
    expect(dialog()?.textContent).toContain("Each question is independent");
    await click("What's the TL tax percentage for GA?");
    expect(textarea().value).toBe("What's the TL tax percentage for GA?");
    expect(statePicker().value).toBe("GA");
    await setValue(periodPicker(), "q2");
    await setValue(
      document.querySelector<HTMLInputElement>('input[type="number"]')!,
      "2026"
    );
    expect(dialog()?.textContent).toContain(
      "Before asking: state GA · Q2 2026"
    );
    expect(api.mutateAsync).not.toHaveBeenCalled();
    expect(api.useMutation).toHaveBeenCalledWith({ retry: false, gcTime: 0 });
  });
  it("sends only explicit trimmed question and selected context, no records, handler input or history", async () => {
    await open();
    await setValue(textarea(), "  Synthetic unanswered question  ");
    await setValue(statePicker(), "GA");
    await setValue(periodPicker(), "q1");
    await setValue(
      document.querySelector<HTMLInputElement>('input[type="number"]')!,
      "2026"
    );
    await click("Ask Claude");
    expect(api.mutateAsync).toHaveBeenCalledTimes(1);
    expect(api.mutateAsync).toHaveBeenCalledWith({
      question: "Synthetic unanswered question",
      state: "GA",
      period: "q1",
      year: 2026,
    });
    expect(result()?.textContent).toContain("claude-synthetic-fixture");
    expect(result()?.textContent).toContain("anthropic");
    expect(result()?.textContent).toContain("Data as of");
    expect(result()?.textContent).toContain(synthetic.provenance.sourceBasis);
    expect(result()?.textContent).toContain(synthetic.uncertainty[0]);
    expect(result()?.textContent).toContain(synthetic.limitations[0]);
    expect(
      result()?.querySelector('a[href="https://untrusted.example/claim"]')
    ).toBeNull();
    const external = result()?.querySelector<HTMLAnchorElement>(
      'a[href^="https://dor.georgia.gov"]'
    );
    expect(external?.target).toBe("_blank");
    expect(external?.rel).toBe("noopener noreferrer");
    expect(
      result()
        ?.querySelector('a[href="/call-tracking"]')
        ?.getAttribute("target")
    ).toBeNull();
  });
  it("uses an explicit month payload, leaves unknown state absent, and retains unsupported-reference uncertainty", async () => {
    api.mutateAsync.mockResolvedValueOnce({
      ...synthetic,
      citations: [],
      provenance: {
        ...synthetic.provenance,
        state: null,
        referenceStatus: "unavailable",
      },
    });
    await open();
    await setValue(textarea(), "Synthetic question without state");
    await setValue(
      document.querySelector<HTMLInputElement>('input[type="month"]')!,
      "2025-09"
    );
    await click("Ask Claude");
    expect(api.mutateAsync).toHaveBeenCalledTimes(1);
    expect(api.mutateAsync).toHaveBeenCalledWith({
      question: "Synthetic question without state",
      period: "month",
      month: "2025-09",
    });
    expect(result()?.textContent).toContain("unknown");
    expect(result()?.textContent).toContain(
      "Verified reference evidence is unavailable"
    );
    expect(result()?.textContent).toContain(
      "No verified citations were supplied"
    );
    expect(result()?.querySelectorAll("a")).toHaveLength(0);
  });
  it("shows real availability failure, preserves draft and offers manual sources and explicit retry without substitute answer", async () => {
    api.mutateAsync.mockRejectedValueOnce(
      new Error("Synthetic Claude unavailable")
    );
    await open();
    await setValue(textarea(), "Synthetic retry question");
    await click("Ask Claude");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "Synthetic Claude unavailable"
    );
    expect(dialog()?.textContent).toContain(
      "No substitute answer was generated"
    );
    expect(textarea().value).toBe("Synthetic retry question");
    expect(result()).toBeNull();
    expect(
      document.querySelector(
        '[aria-label="Manual source access"] a[href="/reference-hub"]'
      )
    ).not.toBeNull();
    await click("Retry Ask Claude");
    expect(api.mutateAsync).toHaveBeenCalledTimes(2);
    expect(result()).not.toBeNull();
  });
  it("announces loading, prevents duplicate submits, and allows Reset to abandon a pending response", async () => {
    const deferred = pending();
    await open();
    await setValue(textarea(), "Synthetic pending question");
    await click("Ask Claude");
    expect(dialog()?.textContent).toContain("Waiting for a verified response");
    expect(button("Asking Claude…").disabled).toBe(true);
    await act(async () =>
      document
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    );
    expect(api.mutateAsync).toHaveBeenCalledTimes(1);
    await click("Reset");
    expect(textarea().value).toBe("");
    expect(result()).toBeNull();
    await act(async () => deferred.resolve());
    expect(result()).toBeNull();
    expect(dialog()?.textContent).toContain("No answer yet");
    expect(api.reset).toHaveBeenCalled();
  });
  it("ignores stale close responses and clears drafts/answers on reopen", async () => {
    const deferred = pending();
    await open();
    await setValue(textarea(), "Synthetic closing question");
    await click("Ask Claude");
    await click("Close");
    expect(dialog()).toBeNull();
    await open();
    expect(textarea().value).toBe("");
    await act(async () => deferred.resolve());
    expect(result()).toBeNull();
    await setValue(textarea(), "Synthetic answered question");
    await click("Ask Claude");
    expect(result()).not.toBeNull();
    await click("Close");
    await open();
    expect(result()).toBeNull();
    expect(textarea().value).toBe("");
  });
  it("clears a response on field changes and ignores old success/error after a newer question", async () => {
    await open();
    await setValue(textarea(), "Synthetic answered context");
    await click("Ask Claude");
    expect(result()).not.toBeNull();
    await setValue(statePicker(), "FL");
    expect(result()).toBeNull();
    expect(api.mutateAsync).toHaveBeenCalledTimes(1);
    const deferred = pending();
    await click("Ask Claude");
    await setValue(textarea(), "Synthetic newer context");
    await click("Ask Claude");
    expect(result()?.textContent).toContain("Synthetic newer context");
    await act(async () =>
      deferred.reject(new Error("Stale error must not show"))
    );
    expect(dialog()?.textContent).not.toContain("Stale error");
    expect(result()).not.toBeNull();
  });
  it("synchronously isolates native admin and preview/other handler/sign-in scopes with no persistent question history", async () => {
    const writes = vi.spyOn(Storage.prototype, "setItem");
    await open();
    await setValue(textarea(), "Synthetic admin secret");
    await click("Ask Claude");
    expect(result()).not.toBeNull();
    api.preview = {
      id: 7,
      name: "Synthetic Handler",
      email: "synthetic@example.invalid",
    };
    await render();
    expect(dialog()).toBeNull();
    await open();
    expect(textarea().value).toBe("");
    expect(result()).toBeNull();
    expect(dialog()?.textContent).toContain(
      "Handler preview · Synthetic Handler"
    );
    const deferred = pending();
    await setValue(textarea(), "Synthetic handler question");
    await click("Ask Claude");
    api.preview = {
      id: 8,
      name: "Other Synthetic Handler",
      email: "other@example.invalid",
    };
    await render();
    await open();
    await act(async () =>
      deferred.resolve({
        ...synthetic,
        provenance: {
          ...synthetic.provenance,
          scope: { kind: "handler", handlerId: 7, sourceHandlerIds: [7] },
        },
      })
    );
    expect(result()).toBeNull();
    expect(textarea().value).toBe("");
    api.preview = null;
    api.auth = {
      user: { id: 2, role: "user", handlerProfileId: 8 },
      loading: false,
    };
    await render();
    await open();
    expect(result()).toBeNull();
    expect(textarea().value).toBe("");
    expect(writes).not.toHaveBeenCalled();
    writes.mockRestore();
  });
  it("allows generic reference questions from a linked handler while rejecting a response in the wrong operational scope", async () => {
    api.auth = {
      user: { id: 2, role: "user", handlerProfileId: 7 },
      loading: false,
    };
    await render();
    await open();
    await click("What's the TL tax percentage for GA?");
    expect(button("Ask Claude").disabled).toBe(false);
    await click("Ask Claude");
    expect(result()).toBeNull();
    expect(dialog()?.textContent).toContain(
      "active record scope could not be verified"
    );
    api.mutateAsync.mockResolvedValueOnce({
      ...synthetic,
      provenance: {
        ...synthetic.provenance,
        scope: { kind: "handler", handlerId: 7, sourceHandlerIds: [7] },
      },
    });
    await click("Retry Ask Claude");
    expect(result()).not.toBeNull();
    expect(api.mutateAsync.mock.calls[1][0]).not.toHaveProperty("handlerId");
  });
  it.each(["user", "preview"])(
    "accepts only the server-owned canonical reporting alias for %s and displays partial audit separately from current metrics",
    async mode => {
      if (mode === "user") {
        api.auth = {
          user: { id: 2, role: "user", handlerProfileId: 1 },
          loading: false,
        };
      } else {
        api.preview = {
          id: 1,
          name: "Synthetic alias",
          email: "alias@example.invalid",
        };
      }
      api.mutateAsync.mockResolvedValueOnce({
        ...synthetic,
        provenance: {
          ...synthetic.provenance,
          scope: { kind: "handler", handlerId: 2, sourceHandlerIds: [1, 2] },
          referenceDate: "2026-12-01",
          referenceStatus: "partial",
        },
      });
      await render();
      await open();
      await click("What's the TL tax percentage for GA?");
      await click("Ask Claude");
      expect(result()).not.toBeNull();
      expect(result()?.textContent).toContain("2026-12-01 · partial · GA");
      expect(result()?.textContent).toContain(synthetic.provenance.snapshotAt);
      expect(result()?.textContent).toContain(
        "not complete certification or live current-law verification"
      );
      expect(api.mutateAsync.mock.calls[0][0]).not.toHaveProperty("handlerId");
      expect(api.mutateAsync.mock.calls[0][0]).not.toHaveProperty(
        "sourceHandlerIds"
      );
    }
  );
  it("still clears a pending response when raw alias profiles switch within the same canonical group", async () => {
    api.preview = {
      id: 1,
      name: "Synthetic alias",
      email: "alias@example.invalid",
    };
    await render();
    await open();
    const deferred = pending();
    await setValue(textarea(), "Synthetic alias pending question");
    await click("Ask Claude");
    api.preview = {
      id: 2,
      name: "Synthetic canonical",
      email: "canonical@example.invalid",
    };
    await render();
    await open();
    await act(async () =>
      deferred.resolve({
        ...synthetic,
        provenance: {
          ...synthetic.provenance,
          scope: { kind: "handler", handlerId: 2, sourceHandlerIds: [1, 2] },
        },
      })
    );
    expect(textarea().value).toBe("");
    expect(result()).toBeNull();
    expect(dialog()?.textContent).toContain("No answer yet");
  });
  it.each([
    { kind: "all", handlerId: null, sourceHandlerIds: [] },
    { kind: "handler", handlerId: 2, sourceHandlerIds: [2] },
    { kind: "handler", handlerId: 2, sourceHandlerIds: [1] },
    { kind: "handler", handlerId: 1, sourceHandlerIds: [] },
    { kind: "handler", handlerId: 1 },
    { kind: "handler", handlerId: 1, sourceHandlerIds: [1, 1] },
    { kind: "handler", handlerId: 1, sourceHandlerIds: [1, -2] },
    { kind: "handler", handlerId: 1, sourceHandlerIds: [1, "2"] },
    { kind: "handler", handlerId: 1, sourceHandlerIds: [1, 2.5] },
  ])(
    "rejects missing, malformed, foreign or broader server scope metadata %j",
    async scope => {
      api.auth = {
        user: { id: 2, role: "user", handlerProfileId: 1 },
        loading: false,
      };
      api.mutateAsync.mockResolvedValueOnce({
        ...synthetic,
        provenance: { ...synthetic.provenance, scope },
      });
      await render();
      await open();
      await setValue(textarea(), "Synthetic invalid scope question");
      await click("Ask Claude");
      expect(result()).toBeNull();
      expect(dialog()?.textContent).toContain(
        "active record scope could not be verified"
      );
    }
  );
  it.each([
    { ...synthetic, answer: " " },
    { ...synthetic, provenance: { ...synthetic.provenance, model: "generic" } },
    {
      ...synthetic,
      provenance: { ...synthetic.provenance, provider: "openai" },
    },
    {
      ...synthetic,
      provenance: { ...synthetic.provenance, runAt: "not-a-date" },
    },
    { ...synthetic, provenance: { ...synthetic.provenance, sourceBasis: "" } },
  ])("never relabels empty or unverified provenance as Claude", async bad => {
    api.mutateAsync.mockResolvedValueOnce(bad);
    await open();
    await setValue(textarea(), "Synthetic invalid provenance");
    await click("Ask Claude");
    expect(result()).toBeNull();
    expect(dialog()?.textContent).toContain("could not be verified");
    expect(
      hasVerifiedClaimsDeskAnswer(bad as ClaimsDeskAskResponse, {
        kind: "all",
        handlerId: null,
      })
    ).toBe(false);
  });
  it("keeps mobile semantic controls and bounded scrolling, keyboard line breaks, shortcut and close focus restoration", async () => {
    await open();
    expect(dialog()?.className).toContain("100dvh");
    expect(dialog()?.className).toContain("w-[calc(100%-1rem)]");
    expect(
      document.querySelector("[data-ask-desk-scroll]")?.className
    ).toContain("overflow-y-auto");
    expect(document.querySelectorAll("select")).toHaveLength(2);
    for (const select of document.querySelectorAll("select")) {
      expect(select.closest("label")).not.toBeNull();
      expect(select.className).toContain("min-h-11");
      expect(select.className).toContain("focus-visible:ring-ring");
    }
    expect(textarea().id).toBeTruthy();
    expect(
      document.querySelector(`label[for="${textarea().id}"]`)
    ).not.toBeNull();
    await setValue(textarea(), "Synthetic keyboard question");
    await act(async () =>
      textarea().dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        })
      )
    );
    expect(api.mutateAsync).not.toHaveBeenCalled();
    await act(async () =>
      textarea().dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        })
      )
    );
    expect(api.mutateAsync).toHaveBeenCalledTimes(1);
    await click("Close");
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(button("Ask Claims Desk"))
    );
  });
  it("validates question and calendar limits without an automatic request", async () => {
    await open();
    await setValue(textarea(), "ab");
    expect(button("Ask Claude").disabled).toBe(true);
    await setValue(textarea(), "Synthetic valid question");
    await setValue(periodPicker(), "q1");
    await setValue(
      document.querySelector<HTMLInputElement>('input[type="number"]')!,
      "1899"
    );
    expect(button("Ask Claude").disabled).toBe(true);
    await setValue(
      document.querySelector<HTMLInputElement>('input[type="number"]')!,
      "2026"
    );
    expect(button("Ask Claude").disabled).toBe(false);
    expect(textarea().maxLength).toBe(2000);
    expect(api.mutateAsync).not.toHaveBeenCalled();
  });
});

describe("Server citation links are checked again client-side", () => {
  const verified = synthetic.citations[0];
  it.each([
    "javascript:alert(1)",
    "data:text/html,hello",
    "https://dor.georgia.gov.evil.example/",
    "https://evil.example/",
    "https://user:pass@dor.georgia.gov/",
    "//dor.georgia.gov/",
    "https://dor.georgia.gov/ bad",
    "https://dor.georgia.gov\\@evil.example/",
  ])("rejects unsafe/non-government external URL %s", url => {
    expect(safeClaimsDeskCitationHref({ ...verified, url })).toBeNull();
  });
  it.each([
    "//evil.example/",
    "/admin",
    "/call-tracking/unknown",
    "https://evil.example/call-tracking",
    "/\\evil.example",
    "/kb/not-a-source",
  ])("rejects unknown or protocol-relative internal URL %s", url => {
    expect(
      safeClaimsDeskCitationHref({
        sourceId: "mock:internal",
        title: "Synthetic",
        kind: "internal_resource",
        url,
      })
    ).toBeNull();
  });
  it("accepts actual known internal routes and government verification only, never invents hrefs", () => {
    expect(safeClaimsDeskCitationHref(verified)).toBe(verified.url);
    expect(
      safeClaimsDeskCitationHref({ ...verified, verifiedAt: undefined })
    ).toBeNull();
    expect(
      safeClaimsDeskCitationHref({
        ...verified,
        kind: "unknown" as ClaimsDeskAskCitation["kind"],
      })
    ).toBeNull();
    expect(safeClaimsDeskCitationHref(synthetic.citations[1])).toBe(
      "/call-tracking"
    );
  });
});

describe("sidebar icon-only Ask trigger", () => {
  it("keeps a native 44px labelled icon trigger and opens the unchanged dialog without submitting", async () => {
    await act(async () => root.render(React.createElement(AskClaimsDesk, { iconOnly: true, onOpen })));
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Ask Claims Desk"]')!;
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger.type).toBe("button");
    expect(trigger.title).toBe("Ask Claims Desk");
    expect(trigger.classList.contains("min-h-11")).toBe(true);
    expect(trigger.classList.contains("min-w-11")).toBe(true);
    expect(trigger.querySelector("span")?.className).toBe("sr-only");
    await act(async () => trigger.click());
    expect(dialog()).not.toBeNull();
    expect(onOpen).toHaveBeenCalledOnce();
    expect(api.mutateAsync).not.toHaveBeenCalled();
  });
});
