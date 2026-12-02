// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  metrics: vi.fn(), extension: vi.fn(), mutation: vi.fn(), call: vi.fn(),
  softphone: {
    sdkReady: false, sdkError: null, aircallRef: { current: null }, callState: "idle",
    activeCallInfo: null, wrapUpCallInfo: null, callDuration: 0, lookupPhone: null,
    selectedDisposition: null, dispositionNote: "", savedDispositions: [], scriptCallerType: "unknown",
    setSelectedDisposition: vi.fn(), setDispositionNote: vi.fn(), handleSaveDisposition: vi.fn(),
    handleSkipDisposition: vi.fn(), setScriptCallerType: vi.fn(), setWidgetOpen: vi.fn(),
    setLinkedIntakeId: vi.fn(), setLinkedIntakeName: vi.fn(), setLinkedIntakePhone: vi.fn(), setAutoDialPending: vi.fn(),
  },
}));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("wouter", () => ({
  useParams: () => ({ id: "2" }), useSearch: () => "", useLocation: () => ["/softphone", vi.fn()],
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: { name: "Giovanni Cabrera", role: "handler", handlerProfileId: 2 } }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ impersonating: null, isImpersonating: false }) }));
vi.mock("@/contexts/SoftphoneContext", () => ({ useSoftphone: () => ({ ...mocks.softphone, handleClickToCall: mocks.call }) }));
vi.mock("@/lib/trpc", () => ({ trpc: {
  handlers: { list: { useQuery: () => ({ data: [{ id: 2, name: "Giovanni Cabrera" }] }) } },
  handlerMetrics: { byName: { useQuery: mocks.metrics } },
  qa: { handlerScorecards: { useQuery: () => ({ data: [{
    id: 99, weekOf: "2026-11-23", overallScore: 8, greetingScore: 8, holdManagementScore: 7,
    resolutionScore: 9, empathyScore: 8, callControlScore: 8,
    strengths: "Legacy strength retained", improvements: "Legacy opportunity retained",
    managerComments: "Legacy coaching retained", submittedBy: "Original manager", createdAt: new Date("2026-11-30T15:00:00Z"),
  }], isLoading: false }) } },
  intake: { get: { useQuery: () => ({ data: undefined }) }, list: { useQuery: () => ({ data: { records: [] } }) } },
  callers: { history: { useQuery: () => ({ data: undefined }) } },
  callbacks: { log: { useMutation: () => ({ mutate: mocks.mutation, isPending: false }) } },
  calls: { extensionCalls: { useQuery: mocks.extension } },
} }));
import Softphone from "../pages/Softphone";
import HandlerProfile from "../pages/HandlerProfile";
import ExtensionCallsTab from "./ExtensionCallsTab";

let root: Root;
let el: HTMLDivElement;
const reason = "Actual handler ringing-attempt/queue denominator is not stored; answering-agent history cannot supply it.";
const stats = { total: 2, answered: 1, inbound: 1, outbound: 1, avgDurationMin: 2, totalHours: 1,
  answerRate: null as number | null, answerRateAvailable: false, answerRateReason: reason };
const mount = async (component: React.ComponentType<any>, props = {}) => {
  await act(async () => root.render(React.createElement(component, props)));
};
const rateCard = () => {
  const label = [...el.querySelectorAll("span, div")].find(e => e.textContent === "Answer Rate");
  expect(label).toBeDefined();
  return label!.parentElement!.textContent === "Answer Rate" ? label!.parentElement!.parentElement! : label!.parentElement!;
};
beforeEach(() => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.metrics.mockReset(); mocks.extension.mockReset(); mocks.call.mockClear(); mocks.mutation.mockClear();
  mocks.metrics.mockReturnValue({ data: { stats } });
  mocks.extension.mockImplementation(({ view }: { view: string }) => ({
    data: { total: view === "answered" ? 1 : 1, calls: [] }, isLoading: false,
  }));
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
});
afterEach(async () => {
  await act(async () => root.unmount()); el.remove();
  expect(mocks.call).not.toHaveBeenCalled(); expect(mocks.mutation).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("Read-only handler rate displays without a ringing/offer/queue denominator", () => {
  it.each([Softphone, HandlerProfile])("renders unavailable rather than one inbound answered / two total calls in %s", async component => {
    await mount(component);
    expect(rateCard().textContent).toContain("Unavailable");
    expect(rateCard().textContent).toContain(reason);
    expect(rateCard().textContent).not.toMatch(/\d+%/);
    expect(mocks.metrics).toHaveBeenCalledWith({ handlerName: "Giovanni Cabrera" }, { enabled: true });
  });

  it.each([Softphone, HandlerProfile])("honors unavailable flags even for stale numeric zero in %s", async component => {
    mocks.metrics.mockReturnValue({ data: { stats: { ...stats, answerRate: 0 } } });
    await mount(component);
    expect(rateCard().textContent).toContain("Unavailable");
    expect(rateCard().textContent).not.toContain("0%");
  });

  it("Softphone shows explained unavailability while stats are absent", async () => {
    mocks.metrics.mockReturnValue({ data: undefined });
    await mount(Softphone);
    expect(rateCard().textContent).toContain("Unavailable");
    expect(rateCard().textContent).toContain("denominator is not available");
  });

  it("preserves all legacy QA detail alongside the corrected profile rate", async () => {
    await mount(HandlerProfile);
    for (const text of ["Week of 2026-11-23", "Legacy strength retained", "Legacy opportunity retained", "Legacy coaching retained", "Original manager", "Hold Mgmt", "Call Control"])
      expect(el.textContent).toContain(text);
    expect(el.querySelector('a[href="/claims-qa"]')).not.toBeNull();
  });

  it.each([[1, 1], [5, 0], [0, 0], [1, 9]])("extension lists with %i answered / %i pending cannot supply an answer-rate denominator", async (answered, pending) => {
    mocks.extension.mockImplementation(({ view }: { view: string }) => ({
      data: { total: view === "answered" ? answered : pending, calls: [] }, isLoading: false,
    }));
    await mount(ExtensionCallsTab, { handlerId: 2 });
    expect(rateCard().textContent).toContain("Unavailable");
    expect(rateCard().textContent).toContain("answered and pending callbacks cannot supply it");
    expect(rateCard().textContent).not.toMatch(/\d+%/);
    expect(mocks.extension).toHaveBeenCalledTimes(3);
    expect(el.textContent).toContain("Total Calls Today");
    expect(el.textContent).toContain("Pending Callback");
  });
});
