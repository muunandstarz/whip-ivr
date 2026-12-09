// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  user: {
    id: 1,
    role: "admin",
    name: "Admin",
    handlerProfileId: null as number | null,
  },
  preview: null as { id: number; name: string } | null,
  list: vi.fn(),
  counts: vi.fn(),
  get: vi.fn(),
  all: vi.fn(),
  snapshot: vi.fn(),
  focus: vi.fn(),
  updateHook: vi.fn(),
  logHook: vi.fn(),
  mutate: vi.fn(),
  log: vi.fn(),
  invalidate: vi.fn(),
  refetch: vi.fn(),
  error: null as Error | null,
  scope: { kind: "all", handlerId: null as number | null, sourceHandlerIds: [] as number[] },
  records: [] as any[],
  detail: null as any,
  callbacks: [] as any[],
  success: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: m.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    isImpersonating: !!m.preview,
    impersonating: m.preview,
  }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: any) => <div data-testid="layout">{children}</div>,
}));
vi.mock("./HandlerQueue", () => ({
  default: ({ active }: any) => (
    <div data-testid="handler-queue" data-active={String(active)}>
      Native admin queue
    </div>
  ),
}));
vi.mock("@/components/PolicyLookupTooltip", () => ({
  PolicyLookupZone: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("sonner", () => ({ toast: { success: m.success, error: vi.fn() } }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    handlers: {
      list: {
        useQuery: () => ({
          data: [
            { id: 10, name: "Morgan Handler", role: "handler" },
            { id: 11, name: "Alex Processor", role: "processor" },
          ],
        }),
      },
    },
    intake: {
      list: { useQuery: m.list },
      cohortCounts: { useQuery: m.counts },
      get: { useQuery: m.get },
      update: { useMutation: m.updateHook },
    },
    callbacks: {
      all: { useQuery: m.all },
      history: { useQuery: () => ({ data: m.callbacks, refetch: m.refetch }) },
      log: { useMutation: m.logHook },
    },
    settings: { getCallScripts: { useQuery: () => ({ data: [] }) } },
    claimsDesk: {
      snapshot: { useQuery: m.snapshot },
      focus: { useQuery: m.focus },
    },
    useUtils: () => ({
      intake: { list: { invalidate: m.invalidate }, cohortCounts: { invalidate: m.invalidate } },
      callbacks: { all: { invalidate: m.invalidate } },
      claimsDesk: {
        focus: { invalidate: m.invalidate },
        snapshot: { invalidate: m.invalidate },
        intakeToReturnCount: { invalidate: m.invalidate },
      },
    }),
  },
}));
vi.mock("@/components/ui/select", async () => {
  const R = await import("react");
  const C = R.createContext({ value: "", onValueChange: (_v: string) => {} });
  return {
    Select: ({ value, onValueChange, children }: any) => (
      <C.Provider value={{ value, onValueChange }}>{children}</C.Provider>
    ),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: ({ children }: any) => {
      const c = R.useContext(C);
      return (
        <select value={c.value} onChange={e => c.onValueChange(e.target.value)}>
          {children}
        </select>
      );
    },
    SelectItem: ({ value, children }: any) => (
      <option value={value}>{children}</option>
    ),
  };
});
import IntakeWorkspace, {
  HandlerQueueWorkspaceRoute,
  CallbackHistoryWorkspaceRoute,
  intakeWorkspaceHref,
  resolveIntakeWorkspaceView,
} from "./IntakeWorkspace";
import IntakeDetail from "./IntakeDetail";
import { resolveIntakeCohort } from "./IntakeRecords";
import { intakeRecordIsOwn, intakeScopeMatches } from "./IntakeScope";
let root: Root;
let container: HTMLDivElement;
const fixture = () => ({
  id: 7,
  callerName: "Caller Seven",
  callerPhone: "5550101234",
  callerOrg: "Insurance Co",
  callerType: "carrier",
  whipClaimNumber: "WH-100",
  handlerId: 10,
  handlerName: "Morgan Handler",
  priority: "urgent",
  source: "voicemail",
  status: "open",
  message: "Preserved message",
  notes: "Preserved audit notes",
  rawTranscript: "Preserved transcript",
  callbackPhone: "+15550101234",
  callbackEmail: "caller@example.test",
  createdAt: new Date("2026-11-30T16:00:00Z"),
  claimMatchConfidence: 99,
  reportingSlaState: "overdue",
  reportingCallbackDueAt: new Date("2026-11-30T20:00:00Z"),
  callbackAt: null,
});
const btn = (text: string, parent: ParentNode = document) =>
  Array.from(parent.querySelectorAll<HTMLButtonElement>("button")).find(
    e => e.textContent?.trim() === text
  )!;
async function click(e: HTMLElement | null | undefined) {
  expect(e).toBeTruthy();
  await act(async () => e!.click());
}
async function mount(el: React.ReactNode = <IntakeWorkspace />) {
  await act(async () => root.render(el));
}
async function change(el: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value"
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const input = () =>
  m.list.mock.calls.filter(([i]) => i.limit === 20).at(-1)?.[0];
const personal = () => {
  m.user = {
    id: 2,
    role: "user",
    name: "Different display name",
    handlerProfileId: 10,
  };
  m.scope = { kind: "handler", handlerId: 10, sourceHandlerIds: [10] };
};
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  m.user = { id: 1, role: "admin", name: "Admin", handlerProfileId: null };
  m.preview = null;
  m.scope = { kind: "all", handlerId: null as number | null, sourceHandlerIds: [] };
  m.error = null;
  m.records = [fixture()];
  m.detail = fixture();
  m.callbacks = [];
  m.list.mockImplementation(i => ({
    data: {
      records: m.records,
      total: i.limit === 1 ? (i.age === "older" ? 8 : 3) : 45,
    },
    isLoading: false,
    error: m.error,
    refetch: m.refetch,
  }));
  m.counts.mockImplementation(() => ({
    data: { recent: 3, older: 8 },
    error: m.error,
    isLoading: false,
  }));
  m.get.mockImplementation(() => ({
    data: m.detail,
    isLoading: false,
    error: m.error,
    refetch: m.refetch,
  }));
  m.all.mockImplementation(() => ({
    data: {
      rows: [
        {
          id: 1,
          intakeId: 7,
          handlerName: "Morgan Handler",
          callerName: "Caller Seven",
          disposition: "emailed",
          outcome: "follow_up",
          receivedAt: new Date("2026-11-30T16:00:00Z"),
          calledAt: new Date("2026-11-30T18:00:00Z"),
          slaStatus: "first_on_time",
          slaReason: "First valid contact attempt · Within SLA",
          minutesToCallback: 120,
        },
      ],
      total: 30,
    },
    isLoading: false,
    error: m.error,
    refetch: m.refetch,
  }));
  m.focus.mockImplementation(() => ({
    data: { scope: m.scope, overdue: 4, dueSoon: 2 },
    error: m.error,
    isLoading: false,
    refetch: m.refetch,
  }));
  m.snapshot.mockImplementation(i => ({
    data: {
      scope: m.scope,
      records: {
        rows: [
          {
            key: "intake:99",
            intakeId: 99,
            callerName: "Exact canonical caller",
            callerPhone: "5550101234",
            handlerId: 10,
            handlerName: "Morgan Handler",
            source: "voicemail",
            status: "open",
            category: "carrier",
            receivedAt: new Date("2026-11-30T16:00:00Z"),
            slaState: "overdue",
          },
        ],
        total: 45,
        offset: i.offset,
        limit: 20,
      },
    },
    error: m.error,
    isLoading: false,
    refetch: m.refetch,
  }));
  m.updateHook.mockReturnValue({ mutate: m.mutate, isPending: false });
  m.logHook.mockReturnValue({ mutate: m.log, isPending: false });
  window.history.replaceState(null, "", "/intake");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("consolidated intake workspace", () => {
  it("loads cards with one narrow aggregate instead of two normalized limit-one lists", async () => {
    personal();
    await mount();
    expect(m.list.mock.calls.every(([input]) => input.limit === 20)).toBe(true);
    expect(m.counts).toHaveBeenLastCalledWith(
      { handlerId: 10, handlerName: "Morgan Handler" },
      { enabled: true, retry: false, refetchInterval: 60_000 }
    );
    const card = (label: string) => Array.from(container.querySelectorAll(".intake-priority")).find(node => node.querySelector("span")?.textContent === label)!;
    expect(card("Open · last 30 days").querySelector("strong")?.textContent).toBe("3");
    expect(card("Older history").querySelector("strong")?.textContent).toBe("8");
    m.error = new Error("Synthetic count failure");
    await mount();
    for (const label of ["Open · last 30 days", "Older history"]) {
      expect(card(label).textContent).toContain("Count unavailable");
      expect(card(label).querySelector("strong")?.textContent).toBe("—");
    }
  });
  it("defaults to a real scannable open recent table, no duplicate workspace, and never writes on load", async () => {
    await mount();
    expect(input()).toMatchObject({ status: "open", age: "recent", limit: 20 });
    expect(container.querySelector("table thead")).not.toBeNull();
    expect(container.querySelector<HTMLElement>("tbody tr")?.textContent).toContain(
      "Caller Seven"
    );
    expect(container.textContent).not.toContain("All records and tools");
    expect(container.querySelectorAll('[data-testid="layout"]')).toHaveLength(
      1
    );
    expect(m.mutate).not.toHaveBeenCalled();
    expect(m.log).not.toHaveBeenCalled();
  });
  it("exposes all-age Closed and Older history without claiming closure is a return", async () => {
    await mount();
    await click(btn("Closed history"));
    expect(input()).toMatchObject({ status: "closed", age: "all" });
    expect(container.textContent).toContain("Closed without contact attempt");
    await click(btn("Older history"));
    expect(input()).toMatchObject({ age: "older", status: undefined });
  });
  it.each(["user", "preview"])(
    "hides By handler and team selectors for %s including a direct handler alias",
    async mode => {
      if (mode === "user") personal();
      else {
        m.preview = { id: 10, name: "Morgan Handler" };
        m.scope = { kind: "handler", handlerId: 10, sourceHandlerIds: [10] };
      }
      window.history.replaceState(null, "", "/intake?view=handlers");
      await mount();
      expect(btn("By handler")).toBeUndefined();
      expect(
        container.querySelector('[aria-label="Filter intake handler"]')
      ).toBeNull();
      expect(
        container.querySelector('[data-testid="handler-queue"]')
      ).toBeNull();
      expect(input()).toMatchObject({
        handlerId: 10,
        handlerName: "Morgan Handler",
      });
      await click(btn("Callback history"));
      expect(m.all.mock.calls.at(-1)?.[0]).toMatchObject({
        handlerId: 10,
        handlerName: "Morgan Handler",
      });
      expect(
        container.querySelector('[aria-label="Callback handler"]')
      ).toBeNull();
    }
  );
  it("retains native administrator By handler and stable legacy routes", async () => {
    await mount(<HandlerQueueWorkspaceRoute />);
    expect(
      container.querySelector('[data-testid="handler-queue"]')
    ).not.toBeNull();
    await mount(<CallbackHistoryWorkspaceRoute />);
    expect(
      container.querySelector('[role="tab"][aria-selected="true"]')?.textContent
    ).toContain("Callback history");
  });
  it("fails closed for unlinked accounts and conflicting own rows", async () => {
    personal();
    m.user.handlerProfileId = null;
    await mount();
    expect(
      m.list.mock.calls.every(([, options]) => options.enabled === false)
    ).toBe(true);
    expect(container.querySelector<HTMLElement>("tbody tr")).toBeNull();
    expect(container.textContent).toContain("No team records");
    m.user.handlerProfileId = 10;
    m.records = [
      { ...fixture(), handlerId: 11, handlerName: "Alex Processor" },
    ];
    await mount();
    expect(container.querySelector<HTMLElement>("tbody tr")).toBeNull();
  });
  it.each(["Enter", " "])(
    "opens complete quick detail on %s and restores row focus on close",
    async key => {
      await mount();
      const row = container.querySelector<HTMLElement>("tbody tr")!;
      row.focus();
      await act(async () =>
        row.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
      );
      expect(
        document.querySelector('[data-slot="sheet-content"]')
      ).not.toBeNull();
      expect(document.body.textContent).toContain("Preserved transcript");
      expect(document.body.textContent).toContain("Preserved audit notes");
      expect(btn("Log Callback")).toBeTruthy();
      expect(
        document.querySelector('a[href^="/intake/7?back="]')
      ).not.toBeNull();
      await click(
        btn("Close", document.querySelector('[data-slot="sheet-content"]')!)
      );
      await vi.waitFor(() => expect(document.activeElement).toBe(row));
    }
  );
  it("keeps in-row real links without nested button/link controls or accidental preview", async () => {
    await mount();
    const link = container.querySelector<HTMLAnchorElement>(
      'tbody a[href^="/softphone?"]'
    )!;
    expect(link.querySelector("button")).toBeNull();
    expect(new URL(link.href).searchParams.get("autoCall")).toBe("1");
    await act(async () =>
      link.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      )
    );
    expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull();
  });
  it("preserves return=1 exact cohort, pagination, details and full-route links", async () => {
    window.history.replaceState(null, "", "/intake?return=1&q=preserved#keep");
    await mount();
    expect(
      container.querySelector<HTMLElement>("tbody tr")?.getAttribute("data-record-key")
    ).toBe("intake:99");
    expect(m.snapshot.mock.calls.at(-1)?.[0]).toMatchObject({
      selection: "intake_to_return",
      offset: 0,
    });
    expect(
      m.list.mock.calls.filter(([i]) => i.limit === 20).at(-1)?.[1].enabled
    ).toBe(false);
    await click(btn("Next"));
    expect(m.snapshot.mock.calls.at(-1)?.[0].offset).toBe(20);
    await click(container.querySelector<HTMLElement>("tbody tr"));
    expect(m.get.mock.calls.at(-1)?.[0]).toEqual({ id: 99 });
  });
  it("drills focus cards into exact canonical rows and clears unrelated intake filters for count equality", async () => {
    window.history.replaceState(
      null,
      "",
      "/intake?q=wrong&priority=urgent&status=closed"
    );
    await mount();
    await click(
      container.querySelector<HTMLButtonElement>(".intake-priority")!
    );
    expect(m.snapshot.mock.calls.at(-1)?.[0]).toMatchObject({
      selection: "focus_overdue",
      period: "all",
    });
    expect(new URLSearchParams(window.location.search).has("q")).toBe(false);
    expect(container.querySelector<HTMLElement>("tbody tr")?.textContent).toContain(
      "Exact canonical caller"
    );
  });
  it("suppresses stale admin focus/snapshot on handler preview and clears preview drawer on exit", async () => {
    m.preview = { id: 10, name: "Morgan Handler" };
    await mount();
    expect(container.querySelector(".intake-priority")?.textContent).toContain(
      "Count unavailable"
    );
    m.scope = { kind: "handler", handlerId: 10, sourceHandlerIds: [10] };
    await mount();
    await click(container.querySelector<HTMLElement>("tbody tr"));
    expect(
      document.querySelector('[data-slot="sheet-content"]')
    ).not.toBeNull();
    m.preview = null;
    m.scope = { kind: "all", handlerId: null as number | null, sourceHandlerIds: [] };
    await mount();
    expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull();
    expect(btn("By handler")).toBeTruthy();
  });
  it("uses captured source filters only and paginates closed data", async () => {
    await mount();
    await change(
      container.querySelector('[aria-label="Captured intake source"]')!,
      "extension_missed"
    );
    expect(input().intakeSource).toBe("extension_missed");
    await click(btn("Closed history"));
    await click(btn("Next"));
    expect(input()).toMatchObject({ status: "closed", age: "all", offset: 20 });
  });
  it("renders recoverable errors without stale rows, false zero counts or broadened scope", async () => {
    personal();
    m.error = new Error("offline");
    await mount();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Your scope and filters are unchanged"
    );
    expect(container.querySelector<HTMLElement>("tbody tr")).toBeNull();
    expect(container.querySelector(".intake-priority")?.textContent).toContain(
      "Count unavailable"
    );
    await click(btn("Retry"));
    expect(m.refetch).toHaveBeenCalledOnce();
    expect(input().handlerId).toBe(10);
  });
  it("retains callback dispositions, server contact evidence and personal paging", async () => {
    personal();
    window.history.replaceState(null, "", "/intake?view=history");
    await mount();
    const select = container.querySelector<HTMLSelectElement>(
      '[aria-label="Callback disposition"]'
    )!;
    expect(select.options.length).toBe(8);
    expect(container.textContent).toContain("First valid contact attempt · Within SLA");
    await change(select, "sent_sms");
    await click(btn("Next"));
    expect(m.all.mock.calls.at(-1)?.[0]).toMatchObject({
      disposition: "sent_sms",
      offset: 25,
      handlerId: 10,
    });
  });
  it("supports keyboard tabs without a hidden By handler stop for personal viewers", async () => {
    personal();
    await mount();
    const tab = container.querySelector('[role="tab"][aria-selected="true"]')!;
    await act(async () =>
      tab.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      )
    );
    expect(
      container.querySelector('[role="tab"][aria-selected="true"]')?.textContent
    ).toBe("Callback history");
  });
});
describe("retained detail editing and callback semantics", () => {
  it("full route uses a full-width page with editable status and admin reassignment", async () => {
    await mount(<IntakeDetail intakeId={7} />);
    expect(container.querySelector(".intake-detail-full")).not.toBeNull();
    expect(container.querySelector('[data-slot="sheet-content"]')).toBeNull();
    await click(btn("Edit"));
    const assignment = Array.from(
      container.querySelectorAll<HTMLSelectElement>("select")
    ).find(el =>
      Array.from(el.options).some(o => o.text === "Alex Processor")
    )!;
    await change(assignment, "Alex Processor");
    const status = Array.from(
      container.querySelectorAll<HTMLSelectElement>("select")
    ).find(el => Array.from(el.options).some(o => o.value === "escalated"))!;
    await change(status, "closed");
    await click(btn("Save"));
    expect(m.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 7,
        status: "closed",
        handlerName: "Alex Processor",
        notes: "Preserved audit notes",
      })
    );
  });
  it("retains all callback outcomes, notes and close-record mutation semantics", async () => {
    await mount(<IntakeDetail intakeId={7} embedded />);
    await click(btn("Log Callback"));
    const dialog = document.querySelector('[data-slot="dialog-content"]')!;
    const disposition = Array.from(
      dialog.querySelectorAll<HTMLSelectElement>("select")
    ).find(el => Array.from(el.options).some(o => o.value === "sent_sms"))!;
    await change(disposition, "emailed");
    const outcome = Array.from(
      dialog.querySelectorAll<HTMLSelectElement>("select")
    ).find(el => Array.from(el.options).some(o => o.value === "resolved"))!;
    await change(outcome, "resolved");
    await click(btn("Save Callback", dialog));
    expect(m.log).toHaveBeenCalledWith({
      intakeId: 7,
      disposition: "emailed",
      outcome: "resolved",
      notes: undefined,
      closeRecord: true,
      newNotes: undefined,
    });
  });
  it("never calls a closed record returned based only on stored callbackAt", async () => {
    m.detail = { ...fixture(), status: "closed", callbackAt: new Date() };
    await mount(<IntakeDetail intakeId={7} />);
    expect(container.textContent).toContain("Closed, not deleted");
    expect(container.textContent).not.toContain("Contact attempt logged");
    expect(container.textContent).not.toMatch(/\bReturned\b/);
  });
  it("hides reassignment in personal editing and blocks a foreign direct record", async () => {
    personal();
    await mount(<IntakeDetail intakeId={7} />);
    await click(btn("Edit"));
    expect(container.textContent).not.toContain("Alex Processor");
    m.detail = { ...fixture(), handlerId: 11, handlerName: "Alex Processor" };
    await mount(<IntakeDetail intakeId={8} />);
    expect(container.textContent).toContain(
      "Record unavailable in your current scope"
    );
    expect(container.textContent).not.toContain("Preserved message");
  });
});
describe("route and scope helpers", () => {
  it("preserves old deep links and all URL filters", () => {
    expect(resolveIntakeCohort("return=1")).toBe("intake_to_return");
    expect(resolveIntakeCohort("")).toBe("recent");
    expect(resolveIntakeCohort("status=closed")).toBe("closed");
    expect(resolveIntakeWorkspaceView("view=history")).toBe("history");
    const href = intakeWorkspaceHref(
      "/intake",
      "q=A%26B&return=1",
      "history",
      "#keep"
    );
    expect(href).toContain("q=A%26B");
    expect(href).toContain("return=1");
    expect(href).toContain("#keep");
  });
  it("uses exact recognized current owner before stale IDs and never fuzzy or shared-agent matches", () => {
    const roster = [{ id: 10, name: "Morgan Handler" }, { id: 11, name: "Alex Processor" }, { id: 12, name: "Mary Joy Badua" }, { id: 13, name: "MJ Badua" }, { id: 14, name: "D'emily" }, { id: 15, name: "Demily Flores" }];
    expect(intakeRecordIsOwn({ handlerId: 11, handlerName: "Morgan Handler" }, 10, "Morgan Handler", false, roster)).toBe(true);
    expect(intakeRecordIsOwn({ handlerId: 10, handlerName: "Alex Processor" }, 10, "Morgan Handler", false, roster)).toBe(false);
    expect(intakeRecordIsOwn({ handlerId: 10, handlerName: "MJ Badua" }, 12, "Mary Joy Badua", false, roster)).toBe(true);
    expect(intakeRecordIsOwn({ handlerId: null, handlerName: "Mary" }, 12, "Mary Joy Badua", false, roster)).toBe(false);
    expect(intakeRecordIsOwn({ handlerId: 14, handlerName: "Demily Flores" }, 14, "D'emily", false, roster)).toBe(false);
  });
  it("never treats absent or foreign identity as own scope", () => {
    expect(intakeScopeMatches(undefined, 10, false)).toBe(false);
    expect(
      intakeRecordIsOwn(
        { handlerId: 11, handlerName: "Morgan Handler" },
        10,
        "Morgan Handler",
        false
      )
    ).toBe(false);
    expect(
      intakeRecordIsOwn(
        { handlerName: "Morgan Handler" },
        undefined,
        "Morgan Handler",
        false
      )
    ).toBe(false);
  });
});

describe('owner-approved phone, email, and text callback workflow', () => {
  it.each(['emailed', 'sent_sms'])('opens the normal intake and records %s only after explicit Save Callback', async disposition => {
    await mount(<IntakeDetail intakeId={7} />);
    expect(container.querySelector('.intake-detail-full')).not.toBeNull(); expect(m.log).not.toHaveBeenCalled();
    await click(btn('Log Callback'));
    const dialog = document.querySelector('[data-slot="dialog-content"]')!;
    expect(dialog.textContent).toContain('Phone, email, and text count toward the four-business-hour callback SLA');
    const select = Array.from(dialog.querySelectorAll<HTMLSelectElement>('select')).find(el => Array.from(el.options).some(option => option.value === 'sent_sms'))!;
    expect(Array.from(select.options).map(option => option.value)).toEqual(expect.arrayContaining(['reached', 'emailed', 'sent_sms']));
    await change(select, disposition); expect(m.log).not.toHaveBeenCalled();
    await click(btn('Save Callback', dialog)); expect(m.log).toHaveBeenCalledTimes(1); expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ intakeId: 7, disposition }));
  });
  it.each(['emailed', 'sent_sms'])('shows a logged %s contact without claiming a telephone attempt', async disposition => {
    m.callbacks = [{ id: 90, intakeId: 7, disposition, calledAt: new Date('2026-11-30T18:00:00Z'), handlerName: 'Morgan Handler', notes: 'Actual recorded contact', outcome: 'follow_up' }];
    await mount(<IntakeDetail intakeId={7} />);
    expect(container.textContent).toContain('Contact attempt logged'); expect(container.textContent).not.toContain('Telephone attempt logged'); expect(m.log).not.toHaveBeenCalled();
  });
});
