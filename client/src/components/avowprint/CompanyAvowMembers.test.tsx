// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  members: [] as {
    userId: number;
    name: string;
    email: string;
    role: string;
    active: boolean;
    revision: number;
    lastSignedIn: null;
  }[],
  invitations: [] as {
    id: string;
    name: string;
    email: string;
    status: string;
    createdAt: number;
    expiresAt: number;
  }[],
  fetched: true,
  fetching: false,
  listError: null as Error | null,
  previewData: undefined as
    | { from: string; subject: string; html: string; text: string }
    | undefined,
  membersRefetch: vi.fn(),
  invitationsRefetch: vi.fn(),
  preview: vi.fn(),
  invite: vi.fn(),
  change: vi.fn(),
  revoke: vi.fn(),
  mutationOptions: vi.fn(),
  previewOptions: vi.fn(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    avowWorkspace: {
      members: {
        useQuery: () => ({
          data: mocks.members,
          isFetchedAfterMount: mocks.fetched,
          isFetching: mocks.fetching,
          isLoading: !mocks.fetched,
          error: mocks.listError,
          refetch: mocks.membersRefetch,
        }),
      },
      invitations: {
        useQuery: () => ({
          data: mocks.invitations,
          isFetchedAfterMount: mocks.fetched,
          isFetching: mocks.fetching,
          isLoading: !mocks.fetched,
          error: mocks.listError,
          refetch: mocks.invitationsRefetch,
        }),
      },
      preview: {
        useQuery: (
          input: { name: string; email: string },
          options: unknown
        ) => {
          mocks.previewOptions(options);
          return {
            data: mocks.previewData,
            isFetching: false,
            refetch: () => mocks.preview(input),
          };
        },
      },
      invite: {
        useMutation: (options: unknown) => {
          mocks.mutationOptions(options);
          return { mutateAsync: mocks.invite, isPending: false };
        },
      },
      changeMember: {
        useMutation: () => ({ mutateAsync: mocks.change, isPending: false }),
      },
      revokeInvitation: {
        useMutation: () => ({ mutateAsync: mocks.revoke, isPending: false }),
      },
    },
  },
}));
import { CompanyAvowMembers } from "./CompanyAvowMembers";

let root: Root;
let host: HTMLDivElement;
let unmounted: boolean;
let props: { owner: boolean; currentUserId: number; senderReady: boolean };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function button(label: string, scope: ParentNode = host) {
  const found = Array.from(
    scope.querySelectorAll<HTMLButtonElement>("button")
  ).find(node => node.textContent === label);
  if (!found) throw new Error(`Missing ${label}: ${scope.textContent}`);
  return found;
}
async function click(label: string, scope?: ParentNode) {
  await act(async () => button(label, scope).click());
}
async function render(updates: Partial<typeof props> = {}) {
  Object.assign(props, updates);
  await act(async () => root.render(<CompanyAvowMembers {...props} />));
}
async function edit(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
) {
  await act(async () => {
    const prototype =
      element.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      element,
      value
    );
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const nameInput = () => host.querySelectorAll<HTMLInputElement>("input")[0];
const emailInput = () => host.querySelectorAll<HTMLInputElement>("input")[1];
const bulkInput = () => host.querySelector<HTMLTextAreaElement>("textarea")!;
async function single(
  name = "Synthetic Member",
  email = "member@drivewhip.com"
) {
  await edit(nameInput(), name);
  await edit(emailInput(), email);
  await click("Preview invitation email");
}
async function bulk(raw: string, preview = true) {
  await click("Paste many emails");
  await edit(bulkInput(), raw);
  if (preview) await click("Preview batch invitation email");
}
function invitation(email: string, status: string) {
  return {
    id: email,
    name: "Synthetic",
    email,
    status,
    createdAt: 1,
    expiresAt: 9999999999999,
  };
}
function member(userId: number, role = "member", active = true) {
  return {
    userId,
    name: `Member ${userId}`,
    email: `m${userId}@drivewhip.com`,
    role,
    active,
    revision: 3,
    lastSignedIn: null,
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.members = [];
  mocks.invitations = [];
  mocks.fetched = true;
  mocks.fetching = false;
  mocks.listError = null;
  mocks.previewData = undefined;
  mocks.membersRefetch
    .mockReset()
    .mockImplementation(async () => ({ data: mocks.members }));
  mocks.invitationsRefetch
    .mockReset()
    .mockImplementation(async () => ({ data: mocks.invitations }));
  mocks.preview.mockReset().mockImplementation(async () => {
    mocks.previewData = {
      from: "synthetic-sender@drivewhip.com",
      subject: "Synthetic invitation preview",
      html: "<p>Inert synthetic email</p>",
      text: "Synthetic email",
    };
    return { data: mocks.previewData };
  });
  mocks.invite
    .mockReset()
    .mockResolvedValue({ id: "synthetic-id", status: "pending" });
  mocks.change.mockReset().mockResolvedValue({ success: true });
  mocks.revoke.mockReset().mockResolvedValue({ success: true });
  vi.spyOn(HTMLFormElement.prototype, "reportValidity").mockReturnValue(true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  unmounted = false;
  props = { owner: true, currentUserId: 1, senderReady: true };
});
afterEach(async () => {
  if (!unmounted) await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("single invitation draft lifecycle", () => {
  it("requires exact preview and explicit send, then clears name/email/preview on pending acceptance", async () => {
    await render();
    expect(mocks.invite).not.toHaveBeenCalled();
    await edit(nameInput(), "Synthetic Member");
    await edit(emailInput(), "MEMBER@DRIVEWHIP.COM");
    expect(button("Send member invitation").disabled).toBe(true);
    await click("Preview invitation email");
    expect(mocks.preview).toHaveBeenCalledWith({
      name: "Synthetic Member",
      email: "member@drivewhip.com",
    });
    expect(mocks.invite).not.toHaveBeenCalled();
    expect(button("Send member invitation").disabled).toBe(false);
    expect(host.querySelector("iframe")?.getAttribute("sandbox")).toBe("");
    await click("Send member invitation");
    expect(mocks.invite).toHaveBeenCalledWith({
      name: "Synthetic Member",
      email: "member@drivewhip.com",
    });
    expect(nameInput().value).toBe("");
    expect(emailInput().value).toBe("");
    expect(host.querySelector("iframe")).toBeNull();
    expect(host.textContent).toContain("not confirmation of inbox delivery");
    expect(mocks.mutationOptions).toHaveBeenCalledWith({ retry: false });
    expect(mocks.previewOptions).toHaveBeenCalledWith({
      enabled: false,
      retry: false,
    });
  });
  it("clears immediately before a post-send list refresh resolves or fails", async () => {
    const refresh = deferred<{ data: typeof mocks.invitations }>();
    mocks.invitationsRefetch
      .mockResolvedValueOnce({ data: [] })
      .mockReturnValueOnce(refresh.promise);
    await render();
    await single();
    await click("Send member invitation");
    expect(nameInput().value).toBe("");
    expect(emailInput().value).toBe("");
    expect(host.querySelector("iframe")).toBeNull();
    await act(async () => refresh.reject(new Error("Synthetic list failure")));
    expect(nameInput().value).toBe("");
    expect(emailInput().value).toBe("");
    expect(host.textContent).toContain(
      "Confirmed provider acceptance still stands"
    );
  });
  it.each(["failed", "uncertain"])(
    "retains %s draft and blocks same-address resend across modes",
    async status => {
      mocks.invite.mockResolvedValue({ id: "synthetic-id", status });
      await render();
      await single();
      await click("Send member invitation");
      expect(nameInput().value).toBe("Synthetic Member");
      expect(emailInput().value).toBe("member@drivewhip.com");
      expect(button("Send member invitation").disabled).toBe(true);
      await click("Send member invitation");
      await bulk("MEMBER@DRIVEWHIP.COM", false);
      expect(host.textContent).toContain("0 eligible · 1 excluded");
      expect(host.textContent).toContain("Already attempted");
      expect(mocks.invite).toHaveBeenCalledOnce();
    }
  );
  it("retains an ambiguous rejected mutation without network retry", async () => {
    mocks.invite.mockRejectedValue(new Error("Synthetic network interruption"));
    await render();
    await single();
    await click("Send member invitation");
    expect(emailInput().value).toBe("member@drivewhip.com");
    expect(host.textContent).toContain("may have been accepted");
    expect(button("Send member invitation").disabled).toBe(true);
    expect(mocks.invite).toHaveBeenCalledOnce();
  });
  it("invalidates preview on any draft edit and still validates company domain", async () => {
    await render();
    await single();
    await edit(nameInput(), "Changed Member");
    expect(button("Send member invitation").disabled).toBe(true);
    expect(host.querySelector("iframe")).toBeNull();
    await edit(emailInput(), "outside@example.invalid");
    await click("Preview invitation email");
    expect(mocks.preview).toHaveBeenCalledOnce();
    expect(mocks.invite).not.toHaveBeenCalled();
  });
});

describe("explicit reviewed bulk invitations", () => {
  it("normalizes/dedupes, displays invalid/existing exclusions, previews only on click, then sends separate calls", async () => {
    mocks.invitations = [
      invitation("live@drivewhip.com", "pending"),
      invitation("unknown@drivewhip.page", "uncertain"),
    ];
    await render();
    await bulk(
      "A@DRIVEWHIP.COM, a@drivewhip.com; Sam Lee <sam@drivewhip.page>\noutside@example.invalid;live@drivewhip.com;unknown@drivewhip.page",
      false
    );
    expect(host.textContent).toContain("2 eligible · 4 excluded");
    expect(host.textContent).toContain("company email");
    expect(host.textContent).toContain("Existing pending invitation");
    expect(host.textContent).toContain("Existing uncertain invitation");
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(mocks.invite).not.toHaveBeenCalled();
    expect(button("Send 2 member invitations").disabled).toBe(true);
    await click("Preview batch invitation email");
    expect(mocks.preview).toHaveBeenCalledWith({
      name: "Team member",
      email: "a@drivewhip.com",
    });
    expect(mocks.invite).not.toHaveBeenCalled();
    expect(host.textContent).toContain(
      "Sample for the first eligible recipient"
    );
    expect(button("Send 2 member invitations").disabled).toBe(false);
    await click("Send 2 member invitations");
    expect(mocks.invite.mock.calls).toEqual([
      [{ name: "Team member", email: "a@drivewhip.com" }],
      [{ name: "Sam Lee", email: "sam@drivewhip.page" }],
    ]);
    expect(bulkInput().value).toBe(
      "outside@example.invalid\nlive@drivewhip.com\nunknown@drivewhip.page"
    );
    expect(host.querySelector("iframe")).toBeNull();
    expect(host.textContent).toContain("Processed 2 of 2");
    expect(
      host.querySelector('[aria-label="Individual invitation outcomes"]')
        ?.textContent
    ).toContain("provider accepted");
  });
  it("fully successful batch clears textarea and stale preview even if refresh fails", async () => {
    mocks.invitationsRefetch
      .mockResolvedValueOnce({ data: [] })
      .mockRejectedValueOnce(new Error("Synthetic refresh failure"));
    await render();
    await bulk("a@drivewhip.com;b@drivewhip.page");
    await click("Send 2 member invitations");
    expect(bulkInput().value).toBe("");
    expect(host.querySelector("iframe")).toBeNull();
    expect(host.textContent).toContain("2 of 2 invitations accepted");
    expect(host.textContent).toContain(
      "Confirmed provider acceptance still stands"
    );
  });
  it("continues partial failures sequentially, displays progress and retains failed/uncertain/rejected drafts", async () => {
    const first = deferred<{ id: string; status: string }>();
    const third = deferred<{ id: string; status: string }>();
    mocks.invite
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ id: "two", status: "failed" })
      .mockReturnValueOnce(third.promise)
      .mockRejectedValueOnce(new Error("Synthetic network error"))
      .mockResolvedValueOnce({ id: "five", status: "pending" });
    await render();
    await bulk(
      "a@drivewhip.com;b@drivewhip.com;c@drivewhip.page;d@drivewhip.com;e@drivewhip.com;invalid"
    );
    await click("Send 5 member invitations");
    expect(mocks.invite).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("Processed 0 of 5");
    expect(bulkInput().disabled).toBe(true);
    expect(button("One member").disabled).toBe(true);
    await act(async () => first.resolve({ id: "one", status: "pending" }));
    expect(mocks.invite).toHaveBeenCalledTimes(3);
    expect(host.textContent).toContain("Processed 2 of 5");
    expect(
      host.querySelector('[aria-label="Individual invitation outcomes"]')
        ?.textContent
    ).toContain("b@drivewhip.com: failed");
    await act(async () => third.resolve({ id: "three", status: "uncertain" }));
    expect(mocks.invite).toHaveBeenCalledTimes(5);
    expect(host.textContent).toContain("Processed 5 of 5");
    expect(bulkInput().value).toBe(
      "b@drivewhip.com\nc@drivewhip.page\nd@drivewhip.com\ninvalid"
    );
    expect(host.textContent).toContain("0 eligible · 4 excluded");
    expect(button("Send 0 member invitations").disabled).toBe(true);
    await click("Preview batch invitation email");
    await click("Refresh members");
    expect(mocks.invite).toHaveBeenCalledTimes(5);
    expect(host.textContent).toContain("Already attempted");
  });
  it("invalidates review on paste changes or mode changes", async () => {
    await render();
    await bulk("a@drivewhip.com");
    await edit(bulkInput(), "b@drivewhip.com");
    expect(button("Send 1 member invitations").disabled).toBe(true);
    expect(host.querySelector("iframe")).toBeNull();
    await click("Preview batch invitation email");
    await click("One member");
    await click("Paste many emails");
    expect(button("Send 1 member invitations").disabled).toBe(true);
    expect(bulkInput().value).toBe("b@drivewhip.com");
    expect(mocks.invite).not.toHaveBeenCalled();
  });
  it.each([Array(501).fill("a@drivewhip.com").join(";"), " ".repeat(256001)])(
    "blocks oversized paste without partial preview/send",
    async raw => {
      await render();
      await bulk(raw, false);
      expect(host.textContent).toContain("Nothing will be sent");
      expect(button("Preview batch invitation email").disabled).toBe(true);
      expect(button("Send 0 member invitations").disabled).toBe(true);
      expect(mocks.preview).not.toHaveBeenCalled();
      expect(mocks.invite).not.toHaveBeenCalled();
    }
  );
});

describe("live record, readiness and synchronous single-flight guards", () => {
  it.each(["single", "bulk"])(
    "locks %s same-tick double send and mode/edit events before async preflight completes",
    async mode => {
      const records = deferred<{ data: typeof mocks.members }>();
      mocks.membersRefetch.mockReturnValueOnce(records.promise);
      await render();
      if (mode === "single") await single();
      else await bulk("a@drivewhip.com;b@drivewhip.page");
      const send = button(
        mode === "single"
          ? "Send member invitation"
          : "Send 2 member invitations"
      );
      await act(async () => {
        send.click();
        send.click();
        button(mode === "single" ? "Paste many emails" : "One member").click();
      });
      expect(mocks.membersRefetch).toHaveBeenCalledOnce();
      expect(mocks.invitationsRefetch).toHaveBeenCalledOnce();
      expect(mocks.invite).not.toHaveBeenCalled();
      expect(!!host.querySelector("textarea")).toBe(mode === "bulk");
      await act(async () => records.resolve({ data: [] }));
      expect(mocks.invite).toHaveBeenCalledTimes(mode === "single" ? 1 : 2);
    }
  );
  it("single-flights same-tick preview clicks without sending", async () => {
    const preview = deferred<{ data: typeof mocks.previewData }>();
    mocks.preview.mockReturnValueOnce(preview.promise);
    await render();
    await edit(nameInput(), "Synthetic");
    await edit(emailInput(), "a@drivewhip.com");
    await act(async () => {
      button("Preview invitation email").click();
      button("Preview invitation email").click();
    });
    expect(mocks.preview).toHaveBeenCalledOnce();
    await act(async () => preview.resolve({ data: undefined }));
    expect(mocks.invite).not.toHaveBeenCalled();
  });
  it.each(["pending", "uncertain"])(
    "fresh %s remote record prevents an already reviewed batch from starting",
    async status => {
      await render();
      await bulk("a@drivewhip.com;b@drivewhip.page");
      mocks.invitationsRefetch.mockResolvedValueOnce({
        data: [invitation("a@drivewhip.com", status)],
      });
      await click("Send 2 member invitations");
      expect(mocks.invite).not.toHaveBeenCalled();
      expect(host.textContent).toContain("Review and preview again");
      expect(host.querySelector("iframe")).toBeNull();
    }
  );
  it("refuses send when current records are cached before mount, loading or errored", async () => {
    mocks.fetched = false;
    await render();
    await single();
    expect(button("Send member invitation").disabled).toBe(true);
    mocks.fetched = true;
    mocks.fetching = true;
    await render();
    expect(button("Send member invitation").disabled).toBe(true);
    mocks.fetching = false;
    mocks.listError = new Error("Synthetic unavailable list");
    await render();
    expect(button("Send member invitation").disabled).toBe(true);
    expect(mocks.invite).not.toHaveBeenCalled();
  });
  it("keeps preview available with sender unready, but disables send", async () => {
    await render({ senderReady: false });
    await single();
    expect(mocks.preview).toHaveBeenCalledOnce();
    expect(button("Send member invitation").disabled).toBe(true);
    expect(host.textContent).toContain("shared email sender is not ready");
    expect(mocks.invite).not.toHaveBeenCalled();
  });
  it("rechecks current readiness after async preflight, not its stale starting prop", async () => {
    const records = deferred<{ data: typeof mocks.members }>();
    mocks.membersRefetch.mockReturnValueOnce(records.promise);
    await render();
    await bulk("a@drivewhip.com;b@drivewhip.page");
    await click("Send 2 member invitations");
    await render({ senderReady: false });
    await act(async () => records.resolve({ data: [] }));
    expect(mocks.invite).not.toHaveBeenCalled();
    expect(bulkInput().value).toBe("a@drivewhip.com;b@drivewhip.page");
  });
  it("stops unlaunched recipients on sender readiness loss, retaining them for explicit review", async () => {
    const first = deferred<{ id: string; status: string }>();
    mocks.invite.mockReturnValueOnce(first.promise);
    await render();
    await bulk("a@drivewhip.com;b@drivewhip.page;c@drivewhip.com");
    await click("Send 3 member invitations");
    await render({ senderReady: false });
    await act(async () => first.resolve({ id: "one", status: "pending" }));
    expect(mocks.invite).toHaveBeenCalledOnce();
    expect(bulkInput().value).toBe("b@drivewhip.page\nc@drivewhip.com");
    expect(host.textContent).toContain("not sent");
    await render({ senderReady: true });
    expect(button("Send 2 member invitations").disabled).toBe(true);
    expect(mocks.invite).toHaveBeenCalledOnce();
  });
  it("does not silently resume the batch if readiness returns before an in-flight call completes", async () => {
    const first = deferred<{ id: string; status: string }>();
    mocks.invite.mockReturnValueOnce(first.promise);
    await render();
    await bulk("a@drivewhip.com;b@drivewhip.page");
    await click("Send 2 member invitations");
    await render({ senderReady: false });
    await render({ senderReady: true });
    await act(async () => first.resolve({ id: "one", status: "pending" }));
    expect(mocks.invite).toHaveBeenCalledOnce();
    expect(bulkInput().value).toBe("b@drivewhip.page");
    expect(host.textContent).toContain("not sent");
    expect(button("Send 1 member invitations").disabled).toBe(true);
    await click("Preview batch invitation email");
    expect(mocks.invite).toHaveBeenCalledOnce();
    await click("Send 1 member invitations");
    expect(mocks.invite.mock.calls).toEqual([
      [{ name: "Team member", email: "a@drivewhip.com" }],
      [{ name: "Team member", email: "b@drivewhip.page" }],
    ]);
    expect(bulkInput().value).toBe("");
  });
  it("stops unlaunched recipients after unmount during an in-flight individual send", async () => {
    const first = deferred<{ id: string; status: string }>();
    mocks.invite.mockReturnValueOnce(first.promise);
    await render();
    await bulk("a@drivewhip.com;b@drivewhip.page");
    await click("Send 2 member invitations");
    expect(mocks.invite).toHaveBeenCalledOnce();
    await act(async () => root.unmount());
    unmounted = true;
    await act(async () => first.resolve({ id: "one", status: "pending" }));
    expect(mocks.invite).toHaveBeenCalledOnce();
  });
  it("does not start any sends when unmounted during preflight", async () => {
    const records = deferred<{ data: typeof mocks.members }>();
    mocks.membersRefetch.mockReturnValueOnce(records.promise);
    await render();
    await bulk("a@drivewhip.com");
    await click("Send 1 member invitations");
    await act(async () => root.unmount());
    unmounted = true;
    await act(async () => records.resolve({ data: [] }));
    expect(mocks.invite).not.toHaveBeenCalled();
  });
  it("failed preflight sends nothing and retains all drafts", async () => {
    mocks.invitationsRefetch.mockResolvedValueOnce({
      error: new Error("Synthetic preflight failure"),
    });
    await render();
    await bulk("a@drivewhip.com;b@drivewhip.page");
    await click("Send 2 member invitations");
    expect(mocks.invite).not.toHaveBeenCalled();
    expect(bulkInput().value).toBe("a@drivewhip.com;b@drivewhip.page");
    expect(host.textContent).toContain("Synthetic preflight failure");
  });
});

describe("unchanged member permissions and revoke dialogs", () => {
  it("only owner can change roles and protects the current user's role", async () => {
    mocks.members = [member(1, "admin"), member(2), member(3, "admin")];
    await render({ owner: false });
    expect(host.textContent).not.toContain("Make administrator");
    expect(host.textContent).not.toContain("Remove administrator role");
    expect(mocks.change).not.toHaveBeenCalled();
    await render({ owner: true });
    expect(
      host.querySelectorAll(
        'section[aria-label="Company workspace members"] button'
      )
    ).toHaveLength(3);
    await click("Make administrator");
    expect(mocks.change).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      "Verified company Google sign-in remains open"
    );
    await click("Confirm change", document.body);
    expect(mocks.change).toHaveBeenCalledWith({
      userId: 2,
      role: "admin",
      active: true,
      revision: 3,
    });
    expect(mocks.invite).not.toHaveBeenCalled();
  });
  it("revokes only through existing explicit confirmation, without changing company admission", async () => {
    mocks.invitations = [invitation("a@drivewhip.com", "pending")];
    await render();
    await click("Revoke invitation");
    expect(mocks.revoke).not.toHaveBeenCalled();
    await click(
      "Revoke invitation",
      document.querySelector('[role="dialog"]')!
    );
    expect(mocks.revoke).toHaveBeenCalledWith({ id: "a@drivewhip.com" });
    expect(host.textContent).toContain(
      "verified company Google sign-in remains open"
    );
    expect(mocks.invite).not.toHaveBeenCalled();
  });
  it("excludes existing active members and administrators from bulk without changing roles", async () => {
    mocks.members = [member(2), member(3, "admin", false)];
    await render();
    await bulk("m2@drivewhip.com;m3@drivewhip.com;new@drivewhip.page");
    expect(host.textContent).toContain("1 eligible · 2 excluded");
    await click("Send 1 member invitations");
    expect(mocks.invite).toHaveBeenCalledWith({
      name: "Team member",
      email: "new@drivewhip.page",
    });
    expect(mocks.change).not.toHaveBeenCalled();
  });
});
