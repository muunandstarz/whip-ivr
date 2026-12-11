import React, { useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { workspaceInviteInput } from "@shared/avowWorkspace";
import {
  MAX_MEMBER_INVITES,
  MAX_MEMBER_INVITE_INPUT,
  memberInviteExclusion,
  parseMemberInvites,
  removeAcceptedMemberInvites,
  reviewMemberInvites,
} from "./avowMemberInvites";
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
  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [bulk, setBulk] = useState("");
  const [attempted, setAttempted] = useState<Set<string>>(() => new Set());
  const attemptedRef = useRef(new Set<string>());
  const parsed = React.useMemo(() => parseMemberInvites(bulk), [bulk]);
  const review = reviewMemberInvites(
    parsed,
    invitations.isFetchedAfterMount ? invitations.data || [] : [],
    attempted,
    members.isFetchedAfterMount ? members.data || [] : []
  );
  const singleInput = { name: name.trim(), email: email.trim().toLowerCase() };
  const input =
    mode === "bulk" ? review.eligible[0] || singleInput : singleInput;
  const fingerprint = JSON.stringify(
    mode === "bulk" ? { mode, bulk, ...review } : { mode, ...input }
  );
  const [previewed, setPreviewed] = useState<string | null>(null);
  const previewedRef = useRef<string | null>(null);
  const preview = trpc.avowWorkspace.preview.useQuery(input, {
    enabled: false,
    retry: false,
  });
  const invite = trpc.avowWorkspace.invite.useMutation({ retry: false });
  const change = trpc.avowWorkspace.changeMember.useMutation();
  const revoke = trpc.avowWorkspace.revokeInvitation.useMutation();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [outcomes, setOutcomes] = useState<
    {
      email: string;
      status: "sending" | "pending" | "failed" | "uncertain" | "not sent";
      detail?: string;
    }[]
  >([]);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [selected, setSelected] = useState<Change | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const lock = useRef(false);
  const runReady = useRef(true);
  if (lock.current && !senderReady) runReady.current = false;
  const mounted = useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const form = useRef<HTMLFormElement>(null);
  const isBusy =
    working || invite.isPending || change.isPending || revoke.isPending;
  const listsReady =
    members.isFetchedAfterMount &&
    invitations.isFetchedAfterMount &&
    !!members.data &&
    !!invitations.data &&
    !members.error &&
    !invitations.error &&
    !members.isFetching &&
    !invitations.isFetching;
  const previewReady =
    previewed === fingerprint && !!preview.data && !preview.isFetching;
  const excludedSingle = memberInviteExclusion(
    singleInput.email,
    invitations.isFetchedAfterMount ? invitations.data || [] : [],
    attempted,
    members.isFetchedAfterMount ? members.data || [] : []
  );
  const validInput =
    mode === "bulk"
      ? !parsed.fatalError && review.eligible.length > 0
      : workspaceInviteInput.safeParse(singleInput).success && !excludedSingle;
  const cannotSend =
    !senderReady || !previewReady || isBusy || !listsReady || !validInput;
  // Read current props/review again after preflight reads; a stale async closure
  // must not send a changed draft or use readiness from before those reads.
  const latest = useRef({ fingerprint, senderReady });
  latest.current = { fingerprint, senderReady };
  function invalidatePreview() {
    previewedRef.current = null;
    setPreviewed(null);
  }
  function recordAttempt(address: string) {
    attemptedRef.current.add(address);
    setAttempted(new Set(attemptedRef.current));
  }
  async function refresh() {
    await Promise.all([members.refetch(), invitations.refetch()]);
  }
  async function showPreview() {
    if (lock.current || isBusy || !form.current?.reportValidity()) return;
    if (!validInput || (mode === "bulk" && !listsReady)) {
      setError(
        parsed.fatalError ||
          "Enter an eligible company recipient and wait for current member and invitation records."
      );
      return;
    }
    lock.current = true;
    setWorking(true);
    setError(null);
    invalidatePreview();
    try {
      const result = await preview.refetch();
      if (result.error) throw result.error;
      if (result.data && latest.current.fingerprint === fingerprint) {
        previewedRef.current = fingerprint;
        setPreviewed(fingerprint);
      }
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
    if (
      lock.current ||
      cannotSend ||
      previewedRef.current !== fingerprint ||
      !form.current?.reportValidity()
    )
      return;
    lock.current = true;
    runReady.current = senderReady;
    setWorking(true);
    setError(null);
    setNotice(null);
    const recipients = mode === "bulk" ? review.eligible : [singleInput];
    try {
      // Fresh read-only checks before any send, in addition to server-side
      // authorization, sender readiness and concurrent live-email uniqueness.
      const [freshMembers, freshInvitations] = await Promise.all([
        members.refetch(),
        invitations.refetch(),
      ]);
      if (freshMembers.error) throw freshMembers.error;
      if (freshInvitations.error) throw freshInvitations.error;
      if (!mounted.current) return;
      if (!freshMembers.data || !freshInvitations.data)
        throw new Error(
          "Current member and invitation records are unavailable."
        );
      const freshRecipients =
        mode === "bulk"
          ? reviewMemberInvites(
              parsed,
              freshInvitations.data,
              attemptedRef.current,
              freshMembers.data
            ).eligible
          : memberInviteExclusion(
                singleInput.email,
                freshInvitations.data,
                attemptedRef.current,
                freshMembers.data
              )
            ? []
            : [singleInput];
      if (
        !runReady.current ||
        !latest.current.senderReady ||
        latest.current.fingerprint !== fingerprint ||
        previewedRef.current !== fingerprint ||
        JSON.stringify(freshRecipients) !== JSON.stringify(recipients) ||
        recipients.some(
          recipient => !workspaceInviteInput.safeParse(recipient).success
        )
      ) {
        invalidatePreview();
        setError(
          "The draft, sender readiness or recipient records changed. Review and preview again before sending."
        );
        return;
      }
      const accepted = new Set<string>();
      const completed: typeof outcomes = [];
      if (mode === "bulk") {
        setOutcomes([]);
        setProgress({ done: 0, total: recipients.length });
      }
      // Sequential bounded individual calls: each recipient gets their own
      // server-generated invitation/link. No shared To/CC/BCC or retries.
      for (const recipient of recipients) {
        if (!mounted.current) return;
        if (!runReady.current || !latest.current.senderReady) {
          completed.push({
            email: recipient.email,
            status: "not sent",
            detail:
              "Sender readiness was lost. Retained for a new explicit review; no send was attempted.",
          });
          if (mode === "bulk") {
            setOutcomes([...completed]);
            setProgress({ done: completed.length, total: recipients.length });
          }
          continue;
        }
        recordAttempt(recipient.email);
        if (mode === "bulk")
          setOutcomes([
            ...completed,
            { email: recipient.email, status: "sending" },
          ]);
        try {
          const result = await invite.mutateAsync(recipient);
          if (!mounted.current) return;
          completed.push({ email: recipient.email, status: result.status });
          if (result.status === "pending") {
            accepted.add(recipient.email);
            if (mode === "single") {
              // Confirmed acceptance clears immediately, independently of a
              // later list refresh. Failure/uncertainty retains the draft.
              setName("");
              setEmail("");
              invalidatePreview();
            }
          }
        } catch (failure) {
          if (!mounted.current) return;
          completed.push({
            email: recipient.email,
            status: "uncertain",
            detail: `${failure instanceof Error ? failure.message : "Could not confirm the invitation."} The email may have been accepted. Do not resend; review the invitation record.`,
          });
        }
        if (mode === "bulk") {
          setOutcomes([...completed]);
          setProgress({ done: completed.length, total: recipients.length });
        }
      }
      if (mode === "bulk") {
        setBulk(removeAcceptedMemberInvites(parsed, accepted));
        invalidatePreview();
        setNotice(
          `${accepted.size} of ${recipients.length} invitations accepted by the email provider. Inbox delivery is not confirmed. Failed or uncertain attempts remain in the draft and are blocked from resend.`
        );
      } else {
        const outcome = completed[0];
        if (outcome.detail) setError(outcome.detail);
        setNotice(
          outcome.status === "uncertain"
            ? "The sender's acceptance is uncertain. Do not resend. Refresh invitations and ask the owner to review delivery."
            : outcome.status === "failed"
              ? "The invitation email failed. Review the invitation record before a new send."
              : "Invitation status: pending. Email acceptance is not confirmation of inbox delivery."
        );
      }
      try {
        const refreshed = await invitations.refetch();
        if (refreshed.error) throw refreshed.error;
      } catch {
        setError(
          "The invitation list could not be refreshed. Confirmed provider acceptance still stands; review current records before any new send."
        );
      }
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not check current recipients. Nothing was sent."
      );
    } finally {
      lock.current = false;
      if (mounted.current) setWorking(false);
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
            Only the company owner can change administrator roles.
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
          Preview the email before sending. Preview never creates a member,
          reserves a token or sends an email.
        </p>
        <div
          className="mt-4 flex flex-wrap gap-2"
          role="group"
          aria-label="Invitation entry mode"
        >
          {(["single", "bulk"] as const).map(entryMode => (
            <Button
              key={entryMode}
              type="button"
              variant={mode === entryMode ? "default" : "outline"}
              aria-pressed={mode === entryMode}
              disabled={isBusy}
              onClick={() => {
                if (lock.current || isBusy) return;
                invalidatePreview();
                setMode(entryMode);
                setError(null);
              }}
            >
              {entryMode === "single" ? "One member" : "Paste many emails"}
            </Button>
          ))}
        </div>
        <form
          ref={form}
          className="mt-4 space-y-4"
          onSubmit={event => void sendInvitation(event)}
        >
          {mode === "single" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Full name
                <Input
                  required
                  maxLength={128}
                  value={name}
                  disabled={isBusy}
                  onChange={event => {
                    if (lock.current || isBusy) return;
                    invalidatePreview();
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
                    if (lock.current || isBusy) return;
                    invalidatePreview();
                    setEmail(event.target.value);
                    setError(null);
                  }}
                  autoComplete="off"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-sm font-medium">
                Company email addresses
                <Textarea
                  value={bulk}
                  rows={6}
                  disabled={isBusy}
                  aria-describedby="member-invite-paste-help"
                  className="mt-2 max-h-72 resize-y"
                  placeholder={
                    "alex@drivewhip.com; Sam Lee <sam@drivewhip.page>\nrobin@drivewhip.com"
                  }
                  onChange={event => {
                    if (lock.current || isBusy) return;
                    invalidatePreview();
                    setBulk(event.target.value);
                    setError(null);
                    setProgress(null);
                  }}
                />
              </label>
              <p
                id="member-invite-paste-help"
                className="text-xs text-muted-foreground"
              >
                Separate emails with newlines, commas or semicolons. Optional:
                Name &lt;email&gt;. Only drivewhip.com and drivewhip.page; up to{" "}
                {MAX_MEMBER_INVITES} entries and{" "}
                {MAX_MEMBER_INVITE_INPUT.toLocaleString("en-US")} characters per
                batch. Without a name the greeting is “Team member”, not a
                verified identity.
              </p>
              {parsed.fatalError && (
                <p
                  role="alert"
                  className="text-sm text-red-700 dark:text-red-300"
                >
                  {parsed.fatalError}
                </p>
              )}
              <p className="text-sm" aria-live="polite">
                {review.eligible.length} eligible · {review.excluded.length}{" "}
                excluded (invalid, duplicate, existing or attempted).
                {!listsReady &&
                  " Counts await current member and invitation records."}
              </p>
              {review.excluded.length > 0 && (
                <details open className="text-xs">
                  <summary className="cursor-pointer font-medium">
                    Excluded entries — not sent
                  </summary>
                  <ul className="mt-2 max-h-40 space-y-2 overflow-auto">
                    {review.excluded.map((entry, index) => (
                      <li key={index} className="break-words">
                        <strong>{entry.raw}</strong>: {entry.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {review.eligible.length > 0 && (
                <details open={previewReady} className="text-xs">
                  <summary className="cursor-pointer font-medium">
                    Review {review.eligible.length} individual recipients
                  </summary>
                  <ul className="mt-2 max-h-48 space-y-1 overflow-auto">
                    {review.eligible.map(recipient => (
                      <li key={recipient.email} className="break-words">
                        {recipient.name} &lt;{recipient.email}&gt;
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={
                isBusy ||
                preview.isFetching ||
                (mode === "bulk" && (!listsReady || !validInput))
              }
              onClick={() => void showPreview()}
            >
              {preview.isFetching
                ? "Preparing preview…"
                : mode === "bulk"
                  ? "Preview batch invitation email"
                  : "Preview invitation email"}
            </Button>
            <Button
              type="submit"
              className="bg-orange-600 text-white hover:bg-orange-700"
              disabled={cannotSend}
            >
              {isBusy
                ? "Working…"
                : mode === "bulk"
                  ? `Send ${review.eligible.length} member invitations`
                  : "Send member invitation"}
            </Button>
          </div>
          {!listsReady && (
            <p role="status" className="text-xs text-muted-foreground">
              Current member and invitation records must finish loading
              successfully before sending.
            </p>
          )}
          {!senderReady && (
            <p
              role="status"
              className="text-sm text-amber-800 dark:text-amber-200"
            >
              The shared email sender is not ready. Preview is available;
              sending is disabled. Ask the owner to configure the sender.
            </p>
          )}
          {mode === "single" && excludedSingle && (
            <p role="status" className="text-xs text-muted-foreground">
              {excludedSingle} Review its status below; do not blindly resend.
            </p>
          )}
          {!previewReady && (
            <p className="text-xs text-muted-foreground">
              {mode === "bulk"
                ? "Review recipients and preview the current batch to enable its explicit send button. Pasting or previewing never sends."
                : "Preview the current name and email to enable sending."}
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
              {mode === "bulk" && (
                <p className="mt-2 text-muted-foreground">
                  Sample for the first eligible recipient. Each reviewed
                  recipient receives a separate email with their listed greeting
                  and their own private link. No shared recipient list is
                  emailed.
                </p>
              )}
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
        {mode === "bulk" && progress && (
          <p role="status" aria-live="polite" className="mt-4 text-sm">
            Processed {progress.done} of {progress.total} individual invitations
            {isBusy ? "…" : "."}
          </p>
        )}
        {mode === "bulk" && outcomes.length > 0 && (
          <section
            aria-label="Individual invitation outcomes"
            className="mt-3 text-xs"
          >
            <h3 className="font-medium">Individual outcomes</h3>
            <p className="mt-1 text-muted-foreground">
              Pending means provider accepted, not confirmed inbox delivery.
              Failed and uncertain attempts are not automatically retried.
            </p>
            <ul className="mt-2 max-h-60 space-y-2 overflow-auto">
              {outcomes.map(outcome => (
                <li key={outcome.email} className="break-words">
                  <strong>{outcome.email}</strong>: {outcome.status}
                  {outcome.status === "pending" ? " — provider accepted" : ""}
                  {outcome.detail ? ` — ${outcome.detail}` : ""}
                </li>
              ))}
            </ul>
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
              . Verified company Google sign-in remains open.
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
