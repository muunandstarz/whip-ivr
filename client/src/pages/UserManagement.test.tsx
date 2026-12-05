// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// All identities are fictional. Every tRPC hook is mocked; no server or DB imports.
type MutationOptions = {
  onSuccess?: () => void;
  onError?: (error: { message: string }) => void;
};
const mocks = vi.hoisted(() => ({
  auth: {
    user: {
      id: 1,
      role: "admin",
      name: "Test Admin",
      openId: "synthetic-admin",
    } as {
      id: number;
      role: string;
      name: string;
      openId: string;
      handlerProfileId?: number | null;
    } | null,
    loading: false,
  },
  preview: {
    isImpersonating: false,
    impersonating: null as { id: number; name: string; email: string } | null,
    setImpersonating: vi.fn(),
  },
  navigate: vi.fn(),
  layout: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  network: vi.fn(),
  queries: { users: vi.fn(), handlers: vi.fn(), pending: vi.fn() },
  data: {
    users: [] as Record<string, unknown>[],
    handlers: [] as Record<string, unknown>[],
    pending: [] as Record<string, unknown>[],
  },
  queryErrors: { users: null, handlers: null, pending: null } as Record<
    string,
    { message: string } | null
  >,
  queryLoading: { users: false, handlers: false, pending: false } as Record<
    string,
    boolean
  >,
  mutations: {
    create: vi.fn(),
    addPreAuth: vi.fn(),
    removePreAuth: vi.fn(),
    updateRole: vi.fn(),
    remove: vi.fn(),
    linkToHandler: vi.fn(),
  },
  pending: {
    create: false,
    addPreAuth: false,
    removePreAuth: false,
    updateRole: false,
    remove: false,
    linkToHandler: false,
  } as Record<string, boolean>,
  options: {} as Record<string, MutationOptions>,
  invalidate: { users: vi.fn(), pending: vi.fn(), handlers: vi.fn() },
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => mocks.preview,
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.error },
}));
vi.mock("wouter", () => ({
  useLocation: () => ["/users", mocks.navigate],
  Link: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => React.createElement("a", { href, ...props }, children),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => {
    mocks.layout();
    return React.createElement("main", null, children);
  },
}));
vi.mock("@/lib/trpc", () => {
  const query = (key: "users" | "handlers" | "pending") => ({
    useQuery: (
      input: unknown,
      options: { enabled: boolean; retry: boolean }
    ) => {
      mocks.queries[key](input, options);
      if (options.enabled) mocks.network(key);
      return {
        data: mocks.data[key],
        isLoading: mocks.queryLoading[key],
        error: mocks.queryErrors[key],
      };
    },
  });
  const mutation = (key: keyof typeof mocks.mutations) => ({
    useMutation: (options: MutationOptions) => {
      mocks.options[key] = options;
      return { mutate: mocks.mutations[key], isPending: mocks.pending[key] };
    },
  });
  return {
    trpc: {
      useUtils: () => ({
        userManagement: {
          list: { invalidate: mocks.invalidate.users },
          listPreAuths: { invalidate: mocks.invalidate.pending },
        },
        handlers: { list: { invalidate: mocks.invalidate.handlers } },
      }),
      userManagement: {
        list: query("users"),
        listPreAuths: query("pending"),
        create: mutation("create"),
        addPreAuth: mutation("addPreAuth"),
        removePreAuth: mutation("removePreAuth"),
        updateRole: mutation("updateRole"),
        remove: mutation("remove"),
        linkToHandler: mutation("linkToHandler"),
      },
      handlers: { list: query("handlers") },
    },
  };
});
import UserManagement from "./UserManagement";

let root: Root;
let container: HTMLDivElement;
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const select = (id: string) => document.getElementById(id) as HTMLSelectElement;
const button = (text: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    element => element.textContent?.trim() === text
  )!;
const form = () =>
  document.querySelector<HTMLFormElement>('form[aria-label="Add user"]')!;
async function render() {
  await act(async () => {
    root.render(<UserManagement />);
  });
}
async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
}
async function change(
  element: HTMLInputElement | HTMLSelectElement,
  value: string
) {
  await act(async () => {
    const prototype =
      element.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      element,
      value
    );
    element.dispatchEvent(
      new Event(element.tagName === "SELECT" ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function submit() {
  await act(async () => {
    form().dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
  });
}
async function fillHandler(extension = "007") {
  await change(input("add-user-name"), "  Fictional New User  ");
  await change(input("add-user-email"), "NEW.USER@EXAMPLE.COM");
  await change(input("add-user-team"), "  Claims Department  ");
  await change(input("add-user-extension"), extension);
}
function assertNoManagementTraffic() {
  for (const query of Object.values(mocks.queries)) {
    expect(query).toHaveBeenCalled();
    expect(
      query.mock.calls.every(
        ([, options]) => options.enabled === false && options.retry === false
      )
    ).toBe(true);
  }
  expect(mocks.network).not.toHaveBeenCalled();
  for (const mutation of Object.values(mocks.mutations))
    expect(mutation).not.toHaveBeenCalled();
  expect(mocks.layout).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.auth.user = {
    id: 1,
    role: "admin",
    name: "Test Admin",
    openId: "synthetic-admin",
  };
  mocks.auth.loading = false;
  mocks.preview.isImpersonating = false;
  mocks.preview.impersonating = null;
  mocks.data.users = [];
  mocks.data.handlers = [];
  mocks.data.pending = [];
  for (const key of Object.keys(mocks.pending)) mocks.pending[key] = false;
  for (const key of Object.keys(mocks.queryErrors)) {
    mocks.queryErrors[key] = null;
    mocks.queryLoading[key] = false;
  }
  mocks.options = {};
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("User Management direct Add user", () => {
  it("starts closed and provides a labeled, keyboard-focusable native form with user/profile defaults", async () => {
    await render();
    expect(form()).toBeNull();
    expect(container.querySelector('a[href="/settings"]')?.textContent).toBe(
      "Settings"
    );
    const trigger = button("Add user");
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    await click(trigger);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(form().noValidate).toBe(false);
    for (const [id, label] of [
      ["add-user-name", "Name"],
      ["add-user-email", "Work email"],
      ["add-user-role", "Access role"],
      ["add-user-handler", "Create handler profile"],
      ["add-user-team", "Team or specialty"],
      ["add-user-extension", "Extension"],
    ]) {
      expect(document.querySelector(`label[for="${id}"]`)?.textContent).toBe(
        label
      );
    }
    expect(select("add-user-role").value).toBe("user");
    expect(input("add-user-handler").checked).toBe(true);
    expect(input("add-user-email").type).toBe("email");
    expect(input("add-user-name").maxLength).toBe(128);
    expect(input("add-user-email").maxLength).toBe(255);
    expect(input("add-user-team").maxLength).toBe(64);
    expect(input("add-user-extension").type).toBe("text");
    expect(input("add-user-extension").inputMode).toBe("numeric");
    expect(input("add-user-extension").required).toBe(true);
    expect(button("Save user").type).toBe("submit");
    expect(form().textContent).toContain("not a signed-in account");
    await click(button("Cancel"));
    expect(form()).toBeNull();
  });

  it("normalizes identity/title text, preserves leading zeros, closes/clears on success and invalidates all directories", async () => {
    await render();
    await click(button("Add user"));
    await fillHandler();
    await change(select("add-user-role"), "admin");
    await submit();
    expect(mocks.mutations.create).toHaveBeenCalledTimes(1);
    expect(mocks.mutations.create).toHaveBeenCalledWith({
      name: "Fictional New User",
      email: "new.user@example.com",
      role: "admin",
      createHandler: true,
      handlerRole: "Claims Department",
      extension: "007",
    });
    expect(mocks.invalidate.users).not.toHaveBeenCalled();
    await act(async () => {
      mocks.options.create.onSuccess!();
    });
    for (const invalidate of Object.values(mocks.invalidate))
      expect(invalidate).toHaveBeenCalledTimes(1);
    expect(form()).toBeNull();
    expect(mocks.success).toHaveBeenCalledWith(
      expect.stringContaining("Awaiting first SSO sign-in")
    );
    expect(mocks.success.mock.calls.flat().join(" ")).not.toMatch(
      /invitation sent|signed in successfully/i
    );
    await click(button("Add user"));
    for (const id of [
      "add-user-name",
      "add-user-email",
      "add-user-team",
      "add-user-extension",
    ])
      expect(input(id).value).toBe("");
    expect(select("add-user-role").value).toBe("user");
    expect(input("add-user-handler").checked).toBe(true);
  });

  it("creates account-only pending access without handler fields when profile creation is unchecked", async () => {
    await render();
    await click(button("Add user"));
    await fillHandler();
    await click(input("add-user-handler"));
    expect(input("add-user-team")).toBeNull();
    expect(input("add-user-extension")).toBeNull();
    await submit();
    expect(mocks.mutations.create).toHaveBeenCalledTimes(1);
    expect(mocks.mutations.create).toHaveBeenCalledWith({
      name: "Fictional New User",
      email: "new.user@example.com",
      role: "user",
      createHandler: false,
    });
  });

  it("keeps all input after a server error and allows a corrected retry", async () => {
    await render();
    await click(button("Add user"));
    await fillHandler("012");
    await submit();
    await act(async () => {
      mocks.options.create.onError!({ message: "Extension already used" });
    });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "Extension already used"
    );
    expect(input("add-user-name").value).toBe("  Fictional New User  ");
    expect(input("add-user-email").value).toBe("NEW.USER@EXAMPLE.COM");
    expect(input("add-user-team").value).toBe("  Claims Department  ");
    expect(input("add-user-extension").value).toBe("012");
    for (const invalidate of Object.values(mocks.invalidate))
      expect(invalidate).not.toHaveBeenCalled();
    await change(input("add-user-extension"), "013");
    await submit();
    expect(mocks.mutations.create).toHaveBeenCalledTimes(2);
    expect(mocks.mutations.create.mock.calls[1][0].extension).toBe("013");
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("disables the entire form while pending and ignores duplicate submit and close attempts", async () => {
    await render();
    await click(button("Add user"));
    await fillHandler();
    await submit();
    mocks.pending.create = true;
    await render();
    expect(form().getAttribute("aria-busy")).toBe("true");
    expect(
      form().querySelector<HTMLFieldSetElement>("fieldset")!.disabled
    ).toBe(true);
    expect(form().querySelectorAll("input, select, button").length).toBe(8);
    expect(document.querySelector('[data-slot="dialog-close"]')).toBeNull();
    await submit();
    await click(button("Cancel"));
    expect(mocks.mutations.create).toHaveBeenCalledTimes(1);
    expect(form()).not.toBeNull();
  });

  it.each(["000", "12", "1234", "0a7", "-07", " 07"])(
    "rejects invalid handler extension %s without a mutation",
    async extension => {
      await render();
      await click(button("Add user"));
      await fillHandler(extension);
      await submit();
      expect(form().checkValidity()).toBe(false);
      expect(mocks.mutations.create).not.toHaveBeenCalled();
    }
  );

  it("requires a nonblank name/team and a valid work email with native validation", async () => {
    await render();
    await click(button("Add user"));
    await submit();
    expect(form().checkValidity()).toBe(false);
    await fillHandler();
    await change(input("add-user-team"), " ".repeat(5));
    await submit();
    expect(mocks.mutations.create).not.toHaveBeenCalled();
    await change(input("add-user-team"), "x".repeat(65));
    await submit();
    expect(mocks.mutations.create).not.toHaveBeenCalled();
    await change(input("add-user-team"), "Claims");
    await change(input("add-user-email"), "not-an-email");
    await submit();
    expect(mocks.mutations.create).not.toHaveBeenCalled();
    await change(input("add-user-email"), "test@example.com");
    await change(input("add-user-name"), "   ");
    await submit();
    expect(mocks.mutations.create).not.toHaveBeenCalled();
  });
});

describe("Native-admin and handler-preview access gates", () => {
  it("does not query, mutate, mount the layout or redirect while auth is loading", async () => {
    mocks.auth.loading = true;
    mocks.auth.user = null;
    await render();
    assertNoManagementTraffic();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Checking admin access");
  });
  it.each([
    null,
    {
      id: 2,
      role: "user",
      name: "Fictional Handler",
      openId: "synthetic-handler",
    },
  ])(
    "disables every page query/mutation for non-admin %j and redirects from an effect",
    async user => {
      mocks.auth.user = user;
      await render();
      assertNoManagementTraffic();
      expect(mocks.navigate).toHaveBeenCalledWith("/");
      expect(button("Add user")).toBeUndefined();
    }
  );
  it("blocks admin preview without redirecting, leaking cached account data or running page/layout queries", async () => {
    mocks.preview.isImpersonating = true;
    mocks.preview.impersonating = {
      id: 9,
      name: "Fictional Preview Handler",
      email: "preview@example.com",
    };
    mocks.data.users = [{ name: "Private Cached Identity" }];
    await render();
    assertNoManagementTraffic();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("blocked in handler preview");
    expect(container.textContent).not.toContain("Private Cached Identity");
    expect(button("Add user")).toBeUndefined();
    await click(button("Exit handler view"));
    expect(mocks.preview.setImpersonating).toHaveBeenCalledWith(null);
  });
  it("also blocks when the preview object is set before the boolean flag", async () => {
    mocks.preview.impersonating = {
      id: 9,
      name: "Fictional Handler",
      email: "test@example.com",
    };
    await render();
    assertNoManagementTraffic();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
  it("blocks an admin-shaped auth identity with a handler profile id even without local preview state", async () => {
    mocks.auth.user = { ...mocks.auth.user!, handlerProfileId: 9 };
    mocks.data.users = [{ name: "Private Cached Identity" }];
    await render();
    assertNoManagementTraffic();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("requires an unlinked native admin account");
    expect(container.textContent).toContain("stored handler link");
    expect(button("Exit handler view")).toBeUndefined();
    expect(container.textContent).not.toContain("Private Cached Identity");
    expect(button("Add user")).toBeUndefined();
  });
  it("stops querying after entering preview with the Add user dialog open and cannot submit it", async () => {
    await render();
    await click(button("Add user"));
    await fillHandler();
    mocks.network.mockClear();
    mocks.layout.mockClear();
    for (const query of Object.values(mocks.queries)) query.mockClear();
    mocks.preview.isImpersonating = true;
    await render();
    assertNoManagementTraffic();
    expect(form()).toBeNull();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});

describe("Pending accounts and preserved management capabilities", () => {
  beforeEach(() => {
    mocks.data.users = [
      {
        id: 1,
        openId: "synthetic-admin",
        name: "Test Admin",
        email: "admin@example.com",
        role: "admin",
        handlerProfileId: null,
        lastSignedIn: new Date("2026-12-01T14:00:00Z"),
      },
      {
        id: 2,
        openId: "synthetic-user",
        name: "Test Signed-in User",
        email: "user@example.com",
        role: "user",
        handlerProfileId: 9,
        lastSignedIn: null,
      },
    ];
    mocks.data.handlers = [
      {
        id: 9,
        name: "Fictional Profile",
        role: "Claims",
        extension: "007",
        active: true,
      },
      {
        id: 10,
        name: "Fictional Inactive Profile",
        role: "Support",
        extension: "008",
        active: false,
      },
    ];
    mocks.data.pending = [
      {
        id: 15,
        email: "pending@example.com",
        role: "user",
        handlerProfileId: 9,
        createdAt: new Date("2026-12-03T14:00:00Z"),
      },
    ];
  });
  it("resolves older pending response fields via handler id and never fabricates a pending sign-in", async () => {
    await render();
    const pending = container.querySelector("ul li")!;
    expect(pending.textContent).toContain("Fictional Profile");
    expect(pending.textContent).toContain("Claims");
    expect(pending.textContent).toContain("Extension 007");
    expect(pending.textContent).toContain("Awaiting first SSO sign-in");
    expect(pending.textContent).not.toMatch(
      /last sign-in|last signed|invitation sent/i
    );
    expect(container.querySelector("table caption")?.textContent).toContain(
      "completed SSO sign-in"
    );
    expect(container.querySelector("table")?.textContent).toContain(
      "Not recorded"
    );
    const stats = container.querySelector(
      '[aria-label="Account and profile totals"]'
    )!;
    expect(stats.textContent).toContain("2Signed-in accounts");
    expect(stats.textContent).toContain("1User accounts");
    expect(stats.textContent).toContain("1Active handler profiles");
  });
  it("uses optional stored name/title/extension when available and tolerates an email-only pending record", async () => {
    mocks.data.pending[0] = {
      ...mocks.data.pending[0],
      name: "Saved Pending Name",
      handlerRole: "Saved Team",
      extension: "012",
    };
    mocks.data.pending.push({
      id: 16,
      email: "email-only@example.com",
      role: "admin",
      handlerProfileId: null,
      createdAt: new Date("2026-12-03T14:00:00Z"),
    });
    await render();
    const rows = container.querySelectorAll("ul li");
    expect(rows[0].textContent).toContain("Saved Pending Name");
    expect(rows[0].textContent).toContain("Saved Team");
    expect(rows[0].textContent).toContain("Extension 012");
    expect(rows[1].textContent).toContain("Name not recorded");
    expect(rows[1].textContent).toContain("No handler profile linked");
  });
  it("preserves role updates, self-demotion protection and handler linking/unlinking", async () => {
    await render();
    const selfRole = container.querySelector<HTMLSelectElement>(
      '[aria-label="Access role for Test Admin"]'
    )!;
    await change(selfRole, "user");
    expect(mocks.mutations.updateRole).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledWith("You cannot demote yourself");
    await change(
      container.querySelector<HTMLSelectElement>(
        '[aria-label="Access role for Test Signed-in User"]'
      )!,
      "admin"
    );
    expect(mocks.mutations.updateRole).toHaveBeenCalledWith({
      userId: 2,
      role: "admin",
    });
    const link = container.querySelector<HTMLSelectElement>(
      '[aria-label="Handler profile for Test Signed-in User"]'
    )!;
    expect(link.querySelector('option[value="9"]')?.textContent).toContain(
      "Ext 007"
    );
    expect(link.querySelector('option[value="10"]')).toBeNull();
    await change(link, "none");
    await change(link, "9");
    expect(
      mocks.mutations.linkToHandler.mock.calls.map(([payload]) => payload)
    ).toEqual([
      { userId: 2, handlerProfileId: null },
      { userId: 2, handlerProfileId: 9 },
    ]);
  });
  it("preserves confirmed removal and pending access removal, with accessible action names", async () => {
    await render();
    expect(
      container.querySelector('[aria-label="Remove Test Admin"]')
    ).toBeNull();
    await click(
      container.querySelector<HTMLElement>(
        '[aria-label="Remove pending access for pending@example.com"]'
      )!
    );
    expect(mocks.mutations.removePreAuth).toHaveBeenCalledWith({ id: 15 });
    await click(
      container.querySelector<HTMLElement>(
        '[aria-label="Remove Test Signed-in User"]'
      )!
    );
    expect(mocks.mutations.remove).not.toHaveBeenCalled();
    expect(
      document.querySelector('[role="alertdialog"]')?.textContent
    ).toContain("does not disable their work SSO identity");
    await click(button("Remove"));
    expect(mocks.mutations.remove).toHaveBeenCalledWith({ userId: 2 });
  });
  it("preserves advanced email-only preauthorization with native validation, normalized email and no invitation claim", async () => {
    await render();
    const advanced = container.querySelector("details")!;
    expect(advanced.open).toBe(false);
    await click(advanced.querySelector("summary")!);
    await change(input("pending-email"), "PENDING.EMAIL@EXAMPLE.COM");
    await change(select("pending-role"), "admin");
    await act(async () => {
      container
        .querySelector<HTMLFormElement>(
          'form[aria-label="Email-only pending access"]'
        )!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true })
        );
    });
    expect(mocks.mutations.addPreAuth).toHaveBeenCalledWith({
      email: "pending.email@example.com",
      role: "admin",
    });
    await act(async () => {
      mocks.options.addPreAuth.onError!({ message: "Email already pending" });
    });
    expect(input("pending-email").value).toBe("PENDING.EMAIL@EXAMPLE.COM");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Email already pending"
    );
    await act(async () => {
      mocks.options.addPreAuth.onSuccess!();
    });
    expect(input("pending-email").value).toBe("");
    expect(select("pending-role").value).toBe("user");
    expect(mocks.invalidate.pending).toHaveBeenCalledTimes(1);
  });
  it("renders query failures without silently retrying or reporting unavailable totals as zero", async () => {
    mocks.queryErrors.users = { message: "Users unavailable" };
    mocks.queryErrors.handlers = { message: "Profiles unavailable" };
    mocks.queryErrors.pending = { message: "Pending unavailable" };
    await render();
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(3);
    const stats = container.querySelector(
      '[aria-label="Account and profile totals"]'
    )!;
    expect(stats.textContent).toContain("—Signed-in accounts");
    for (const query of Object.values(mocks.queries))
      expect(
        query.mock.calls.every(([, options]) => options.retry === false)
      ).toBe(true);
  });
});
