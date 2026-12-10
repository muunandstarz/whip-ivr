import React, { useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Change = {
  userId: number;
  name: string;
  role: "member" | "admin";
  active: boolean;
  revision: number;
};
export function CompanyAvowMembers({
  owner,
  currentUserId,
  senderReady,
}: {
  owner: boolean;
  currentUserId: number;
  senderReady: boolean;
}) {
  const members = trpc.avowWorkspace.members.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
  });
  const invitations = trpc.avowWorkspace.invitations.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
  });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const input = { name: name.trim(), email: email.trim() };
  const fingerprint = JSON.stringify(input);
  const [previewed, setPreviewed] = useState<string | null>(null);
  const preview = trpc.avowWorkspace.preview.useQuery(input, {
    enabled: false,
    retry: false,
  });
  const invite = trpc.avowWorkspace.invite.useMutation();
  const change = trpc.avowWorkspace.changeMember.useMutation();
  const revoke = trpc.avowWorkspace.revokeInvitation.useMutation();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [attempted, setAttempted] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<Change | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const lock = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const isBusy =
    working || invite.isPending || change.isPending || revoke.isPending;
  const previewReady =
    previewed === fingerprint && !!preview.data && !preview.isFetching;
  const alreadyInvited =
    invitations.isFetchedAfterMount &&
    invitations.data?.some(
      row =>
        row.email.toLowerCase() === input.email.toLowerCase() &&
        (row.status === "pending" || row.status === "uncertain")
    );
  const cannotSend =
    !senderReady ||
    !previewReady ||
    isBusy ||
    alreadyInvited ||
    attempted.has(input.email.toLowerCase());
  async function refresh() {
    await Promise.all([members.refetch(), invitations.refetch()]);
  }
  async function showPreview() {
    if (lock.current || !form.current?.reportValidity()) return;
    lock.current = true;
    setWorking(true);
    setError(null);
    setPreviewed(null);
    try {
      const result = await preview.refetch();
      if (result.error) throw result.error;
      if (result.data) setPreviewed(fingerprint);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not preview this invitation."
      );
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  async function sendInvitation(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current || cannotSend || !form.current?.reportValidity()) return;
    lock.current = true;
    setWorking(true);
    setError(null);
    setNotice(null);
    // A second click or uncertain network response must never blindly resend.
    setAttempted(previous => new Set(previous).add(input.email.toLowerCase()));
    try {
      const result = await invite.mutateAsync(input);
      setNotice(
        result.status === "uncertain"
          ? "The sender's acceptance is uncertain. Do not resend. Refresh invitations and ask the owner to review delivery."
          : result.status === "failed"
            ? "The invitation email failed. Review the invitation record before a new send."
            : `Invitation status: ${result.status}. Email acceptance is not confirmation of inbox delivery. This invitation is optional; verified company Google sign-in is open without acceptance.`
      );
      try {
        await invitations.refetch();
      } catch {
        setNotice(
          "The invitation attempt was recorded. Refresh invitations to check its current status before another attempt."
        );
      }
    } catch (failure) {
      setError(
        `${failure instanceof Error ? failure.message : "Could not confirm the invitation."} The email may have been accepted. Refresh invitations before deciding whether another send is safe.`
      );
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  async function confirmChange() {
    if (lock.current || !selected) return;
    lock.current = true;
    setWorking(true);
    setDialogError(null);
    const target = selected;
    try {
      await change.mutateAsync({
        userId: target.userId,
        role: target.role,
        active: target.active,
        revision: target.revision,
      });
      setSelected(null);
      setNotice(
        `Administrative role settings updated for ${target.name}. Company Google sign-in remains open.`
      );
      await refresh();
    } catch (failure) {
      setDialogError(
        failure instanceof Error
          ? failure.message
          : "Could not update this member. Refresh members if the record changed."
      );
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  async function confirmRevoke() {
    if (lock.current || !revokeId) return;
    lock.current = true;
    setWorking(true);
    setDialogError(null);
    try {
      await revoke.mutateAsync({ id: revokeId });
      setRevokeId(null);
      setNotice(
        "Invitation revoked. Its link can no longer be accepted; verified company Google sign-in remains open."
      );
      await invitations.refetch();
    } catch (failure) {
      setDialogError(
        failure instanceof Error
          ? failure.message
          : "Could not revoke the invitation."
      );
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  const visibleMembers =
    members.isFetchedAfterMount && !members.error
      ? members.data?.flatMap(member =>
          member.role === "none"
            ? []
            : [{ ...member, role: member.role as "member" | "admin" }]
        )
      : undefined;
  const visibleInvitations =
    invitations.isFetchedAfterMount && !invitations.error
      ? invitations.data
      : undefined;
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Team settings
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Verified Google accounts at drivewhip.com or drivewhip.page are
            admitted automatically, without an invitation or administrator
            approval. Only the company owner manages administrator roles. These
            settings never block ordinary company sign-in or grant Claims
            access.
          </p>
        </div>
        <Button
          variant="outline"
          disabled={isBusy || members.isFetching || invitations.isFetching}
          onClick={() => void refresh()}
        >
          Refresh members
        </Button>
      </header>
      {notice && (
        <p
          role="status"
          className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-sm text-teal-900 dark:bg-teal-950/30 dark:text-teal-100"
        >
          {notice}
        </p>
      )}
      {(error || members.error || invitations.error) && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 p-4 text-sm text-red-700 dark:text-red-300"
        >
          {error || members.error?.message || invitations.error?.message}
        </p>
      )}
      <section className="rounded-xl border border-border bg-card p-5 text-card-foreground">
        <h2 className="text-lg font-semibold">Optional sharing invitation</h2>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          Company accounts can sign in now; an invitation is not required for
          entry. Preview the exact branded email before sending. Preview never
          creates a member, reserves a token or sends an email.
        </p>
        <form
          ref={form}
          className="mt-4 space-y-4"
          onSubmit={event => void sendInvitation(event)}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Full name
              <Input
                required
                maxLength={128}
                value={name}
                disabled={isBusy}
                onChange={event => {
                  setName(event.target.value);
                  setError(null);
                }}
                autoComplete="off"
              />
            </label>
            <label className="text-sm font-medium">
              Work email
              <Input
                required
                type="email"
                maxLength={320}
                value={email}
                disabled={isBusy}
                onChange={event => {
                  setEmail(event.target.value);
                  setError(null);
                }}
                autoComplete="off"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={isBusy || preview.isFetching}
              onClick={() => void showPreview()}
            >
              {preview.isFetching
                ? "Preparing preview…"
                : "Preview invitation email"}
            </Button>
            <Button
              type="submit"
              className="bg-orange-600 text-white hover:bg-orange-700"
              disabled={cannotSend}
            >
              {invite.isPending ? "Sending…" : "Send member invitation"}
            </Button>
          </div>
          {!senderReady && (
            <p
              role="status"
              className="text-sm text-amber-800 dark:text-amber-200"
            >
              The shared email sender is not ready. Preview is available;
              sending is disabled. Ask the owner to configure the sender.
            </p>
          )}
          {(alreadyInvited || attempted.has(input.email.toLowerCase())) && (
            <p role="status" className="text-xs text-muted-foreground">
              An invitation or send attempt already exists for this address.
              Review its status below; do not blindly resend.
            </p>
          )}
          {!previewReady && (
            <p className="text-xs text-muted-foreground">
              Preview the current name and email to enable sending.
            </p>
          )}
        </form>
        {previewReady && (
          <section
            aria-label="Invitation email preview"
            className="mt-5 overflow-hidden rounded-lg border border-border"
          >
            <div className="border-b border-border bg-secondary p-4 text-xs">
              <p className="break-all">
                <strong>To:</strong> {input.name} &lt;{input.email}&gt;
              </p>
              <p className="mt-1 break-all">
                <strong>From:</strong>{" "}
                {preview.data?.from || "Sender not configured"}
              </p>
              <p className="mt-1">
                <strong>Subject:</strong> {preview.data?.subject}
              </p>
              <p className="mt-2 text-muted-foreground">
                Exact server-generated preview. Links, forms and scripts are
                disabled.
              </p>
            </div>
            <iframe
              title="Branded invitation email preview"
              srcDoc={preview.data!.html}
              sandbox=""
              referrerPolicy="no-referrer"
              className="h-[540px] w-full bg-white"
            />
            <details className="border-t border-border p-4 text-xs">
              <summary className="cursor-pointer font-medium">
                Plain-text email
              </summary>
              <pre className="mt-3 whitespace-pre-wrap font-sans">
                {preview.data!.text}
              </pre>
            </details>
          </section>
        )}
      </section>
      <section aria-label="Company workspace members" className="space-y-3">
        <h2 className="text-lg font-semibold">Members</h2>
        {members.isLoading && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading members…
          </p>
        )}
        {visibleMembers?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No member records available.
          </p>
        )}
        {visibleMembers?.map(member => {
          const protectedRow =
            member.userId === currentUserId ||
            (!owner && member.role === "admin");
          return (
            <article
              key={member.userId}
              className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-4 text-card-foreground"
            >
              <div className="min-w-0">
                <h3 className="break-words font-semibold">
                  {member.name || member.email}
                  {member.userId === currentUserId ? " (you)" : ""}
                </h3>
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  {member.email}
                </p>
                <p className="mt-2 text-xs">
                  {member.role === "admin"
                    ? `Administrator role ${member.active ? "enabled" : "disabled"}`
                    : "Company member"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Last signed in:{" "}
                  {member.lastSignedIn
                    ? new Date(member.lastSignedIn).toLocaleString()
                    : "Not recorded"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {owner && !protectedRow && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => {
                      setDialogError(null);
                      setSelected({
                        ...member,
                        role: member.role === "admin" ? "member" : "admin",
                      });
                    }}
                  >
                    {member.role === "admin"
                      ? "Remove administrator role"
                      : "Make administrator"}
                  </Button>
                )}
                {owner && member.role === "admin" && !protectedRow && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => {
                      setDialogError(null);
                      setSelected({ ...member, active: !member.active });
                    }}
                  >
                    {member.active
                      ? "Disable administrator role"
                      : "Enable administrator role"}
                  </Button>
                )}
              </div>
            </article>
          );
        })}
      </section>
      <section aria-label="Employee invitation records" className="space-y-3">
        <h2 className="text-lg font-semibold">Invitations</h2>
        <p className="text-xs text-muted-foreground">
          These optional invitation records do not control company admission.
          Pending means invitation acceptance is outstanding, not that the email
          reached their inbox. Failed and uncertain sends are shown; no
          automatic retries are made.
        </p>
        {invitations.isLoading && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading invitations…
          </p>
        )}
        {visibleInvitations?.length === 0 && (
          <p className="text-sm text-muted-foreground">No invitations yet.</p>
        )}
        {visibleInvitations?.map(row => (
          <article
            key={row.id}
            className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-4 text-card-foreground"
          >
            <div className="min-w-0">
              <h3 className="break-words font-semibold">{row.name}</h3>
              <p className="mt-1 break-all text-xs text-muted-foreground">
                {row.email}
              </p>
              <p className="mt-2 text-sm">{row.status}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Created {new Date(row.createdAt).toLocaleString()} · Expires{" "}
                {new Date(row.expiresAt).toLocaleString()}
              </p>
            </div>
            {["pending", "uncertain", "failed"].includes(row.status) && (
              <Button
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => {
                  setDialogError(null);
                  setRevokeId(row.id);
                }}
              >
                Revoke invitation
              </Button>
            )}
          </article>
        ))}
      </section>
      <Dialog
        open={!!selected}
        onOpenChange={open => {
          if (!open && !isBusy) setSelected(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm administrative role change</DialogTitle>
            <DialogDescription>
              Update {selected?.name} to{" "}
              {selected?.role === "admin"
                ? `administrator role ${selected.active ? "enabled" : "disabled"}`
                : "company member"}
              . Verified company Google sign-in remains open. Their Claims role
              is unchanged.
            </DialogDescription>
          </DialogHeader>
          {dialogError && (
            <p role="alert" className="text-sm text-red-700">
              {dialogError}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={isBusy}
              onClick={() => setSelected(null)}
            >
              Cancel
            </Button>
            <Button disabled={isBusy} onClick={() => void confirmChange()}>
              {isBusy ? "Updating…" : "Confirm change"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!revokeId}
        onOpenChange={open => {
          if (!open && !isBusy) setRevokeId(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke this invitation?</DialogTitle>
            <DialogDescription>
              This optional invitation link can no longer be accepted. Verified
              company Google sign-in remains open without an invitation.
            </DialogDescription>
          </DialogHeader>
          {dialogError && (
            <p role="alert" className="text-sm text-red-700">
              {dialogError}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={isBusy}
              onClick={() => setRevokeId(null)}
            >
              Cancel
            </Button>
            <Button disabled={isBusy} onClick={() => void confirmRevoke()}>
              {isBusy ? "Revoking…" : "Revoke invitation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
