import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { FileSignature, LogOut, UserRound, UsersRound } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { getLoginUrl } from "@/const";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AvowBrand } from "@/components/avowprint/AvowBrand";
import {
  CompanyAvowLibrary,
  COMPANY_VISIBILITY,
} from "@/components/avowprint/CompanyAvowLibrary";
import { CompanyAvowReadOnly } from "@/components/avowprint/CompanyAvowReadOnly";
import { CompanyAvowMembers } from "@/components/avowprint/CompanyAvowMembers";
import { AvowEditor } from "./AvowPrint";
import "./AvowPrint.css";

const ROOT = "/avowprint/workspace";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Profile = { userId: number; name: string; email: string; title: string };

function CompanyShell({
  children,
  actions,
}: {
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="avow-app min-h-screen">
      <meta name="referrer" content="no-referrer" />
      <a
        href="#company-workspace-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-background focus:p-3"
      >
        Skip to workspace
      </a>
      <header className="avow-masthead">
        <Link href={ROOT} aria-label="AvowPrint company workspace">
          <AvowBrand />
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          {actions}
          <img
            src="/manus-storage/public/whip-official-email_e2c32253.png"
            alt="Whip"
            width={64}
            height={28}
            className="h-7 w-16 object-contain dark:invert"
          />
        </div>
      </header>
      <main id="company-workspace-main" className="avow-app__body min-w-0">
        {children}
      </main>
    </div>
  );
}

function WorkspaceProfile({
  profile,
  onSaved,
}: {
  profile: Profile;
  onSaved: () => Promise<unknown>;
}) {
  const [name, setName] = useState(profile.name);
  const [title, setTitle] = useState(profile.title);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const save = trpc.avowWorkspace.profile.useMutation();
  const lock = useRef(false);
  const dirty = name !== profile.name || title !== profile.title;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current || !dirty) return;
    lock.current = true;
    setError(null);
    setNotice(null);
    try {
      await save.mutateAsync({ name: name.trim(), title: title.trim() });
      setNotice("Your AvowPrint profile is saved.");
      await onSaved();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not save your profile."
      );
    } finally {
      lock.current = false;
    }
  }
  return (
    <section className="max-w-2xl rounded-xl border border-border bg-card p-6 text-card-foreground">
      <h1 className="text-2xl font-semibold tracking-tight">
        Your AvowPrint profile
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Your display name and title are saved separately from Claims handler
        information. Your sign-in email is managed by your identity provider.
      </p>
      <form className="mt-6 space-y-5" onSubmit={event => void submit(event)}>
        <label className="block text-sm font-medium">
          Display name
          <Input
            required
            maxLength={128}
            autoComplete="name"
            value={name}
            disabled={save.isPending}
            onChange={event => setName(event.target.value)}
          />
        </label>
        <label className="block text-sm font-medium">
          Title (optional)
          <Input
            maxLength={128}
            autoComplete="organization-title"
            value={title}
            disabled={save.isPending}
            onChange={event => setTitle(event.target.value)}
          />
        </label>
        <div className="text-sm">
          <p className="font-medium">Sign-in email</p>
          <p className="mt-1 break-all text-muted-foreground">
            {profile.email}
          </p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-teal-800 dark:text-teal-200">
            {notice}
          </p>
        )}
        <Button
          type="submit"
          disabled={save.isPending || !dirty}
          className="bg-orange-600 text-white hover:bg-orange-700"
        >
          {save.isPending ? "Saving…" : "Save profile"}
        </Button>
      </form>
    </section>
  );
}

function CompanyLibrary() {
  const [, navigate] = useLocation();
  const [mine, setMine] = useState(false);
  const [query, setQuery] = useState("");
  const files = trpc.avowWorkspace.files.useQuery(
    { mine, query: query.trim() || undefined },
    { retry: false, refetchOnMount: "always" }
  );
  const create = trpc.avowWorkspace.create.useMutation();
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  async function newFile() {
    if (lock.current) return;
    lock.current = true;
    setError(null);
    try {
      const result = await create.mutateAsync({});
      if (live.current) navigate(`${ROOT}/${result.id}`);
    } catch (failure) {
      if (live.current)
        setError(
          failure instanceof Error
            ? failure.message
            : "Could not create the document."
        );
    } finally {
      lock.current = false;
    }
  }
  return (
    <CompanyAvowLibrary
      files={files.isFetchedAfterMount ? files.data : undefined}
      mine={mine}
      onMine={value => {
        if (!lock.current) {
          setError(null);
          setMine(value);
        }
      }}
      query={query}
      onQuery={value => {
        if (!lock.current) setQuery(value);
      }}
      loading={files.isLoading || !files.isFetchedAfterMount}
      refreshing={files.isFetching}
      creating={create.isPending}
      error={error || files.error?.message || null}
      onCreate={() => void newFile()}
      onRefresh={() => {
        setError(null);
        void files.refetch();
      }}
      onOpen={id => {
        if (!lock.current) navigate(`${ROOT}/${id}`);
      }}
    />
  );
}

function CompanyFile({
  id,
  currentUserId,
  nativeAdmin,
  claimsAccess,
}: {
  id: string;
  currentUserId: number;
  nativeAdmin: boolean;
  claimsAccess: boolean;
}) {
  const [, navigate] = useLocation();
  // Neither a native global admin nor a workspace admin owns another sender's
  // controls. Verify the company registry and its backend sender ID first.
  const company = trpc.avowWorkspace.document.useQuery(
    { id },
    { enabled: uuid.test(id), retry: false, refetchOnMount: "always" }
  );
  const back = () => navigate(ROOT);
  if (!uuid.test(id))
    return (
      <div role="alert" className="space-y-3">
        <h1 className="text-xl font-semibold">Invalid company file link</h1>
        <Button variant="outline" onClick={back}>
          Back to company files
        </Button>
      </div>
    );
  const error = company.error?.message;
  if (error)
    return (
      <div role="alert" className="space-y-3">
        <p>{error}</p>
        <Button variant="outline" onClick={() => void company.refetch()}>
          Retry opening file
        </Button>
        <Button variant="ghost" onClick={back}>
          Back to company files
        </Button>
      </div>
    );
  if (!company.isFetchedAfterMount)
    return <p role="status">Checking company file and sender access…</p>;
  const file = company.data;
  if (!file)
    return (
      <div role="alert" className="space-y-3">
        <h1 className="text-xl font-semibold">Company file unavailable</h1>
        <p className="text-sm text-muted-foreground">
          This file is not in the company workspace, or you no longer have
          access. Legacy Claims and Total Loss files stay in their existing
          workspace.
        </p>
        <Button variant="outline" onClick={back}>
          Back to company files
        </Button>
      </div>
    );
  const owned = file.ownerUserId === currentUserId && file.canWrite === true;
  return (
    <div className="space-y-4">
      <p className="text-xs leading-5 text-muted-foreground">
        {COMPANY_VISIBILITY}
      </p>
      {owned ? (
        <AvowEditor
          key={id}
          id={id}
          onBack={back}
          nativeAdmin={nativeAdmin}
          claimsAccess={claimsAccess}
          companyWorkspace
        />
      ) : (
        <CompanyAvowReadOnly key={id} id={id} onBack={back} />
      )}
    </div>
  );
}

export function AvowWorkspaceJoin() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const token = new URLSearchParams(search).get("token") || "";
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token);
  const auth = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const accept = trpc.avowWorkspace.accept.useMutation();
  const utils = trpc.useUtils();
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const lock = useRef(false);
  async function acceptInvitation() {
    if (lock.current || attempted || !validToken || !auth.data) return;
    lock.current = true;
    setAttempted(true);
    setError(null);
    try {
      await accept.mutateAsync({ token });
      setAccepted(true);
      // Remove the single-use token from both browser history and mutation data.
      window.history.replaceState(window.history.state, "", "/avowprint/join");
      accept.reset();
      await utils.avowWorkspace.me.invalidate();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not confirm invitation acceptance. Open the workspace to check your access before trying the invitation link again."
      );
    } finally {
      lock.current = false;
    }
  }
  return (
    <CompanyShell>
      <section className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-6 text-card-foreground sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight">
          Join the company AvowPrint workspace
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Accept your employee invitation with the signed-in account matching
          the intended work email. The invitation link verifies access to that
          mailbox. Joining does not grant Claims access.
        </p>
        {accepted ? (
          <div className="mt-5 space-y-4">
            <p
              role="status"
              className="text-sm text-teal-800 dark:text-teal-200"
            >
              Invitation accepted. Your company workspace access is ready.
            </p>
            <Button onClick={() => navigate(ROOT)}>
              Open company workspace
            </Button>
          </div>
        ) : !validToken ? (
          <p
            role="alert"
            className="mt-5 text-sm text-red-700 dark:text-red-300"
          >
            This invitation link is missing or invalid. Ask a workspace
            administrator for a valid invitation.
          </p>
        ) : auth.isLoading || !auth.isFetchedAfterMount ? (
          <p role="status" className="mt-5 text-sm">
            Checking your signed-in account…
          </p>
        ) : !auth.data ? (
          <div className="mt-5 space-y-3">
            {auth.error && (
              <p role="alert" className="text-sm text-red-700">
                Could not check your account. {auth.error.message}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              Sign in with your work account, then reopen this invitation link
              if you are taken to another page.
            </p>
            <Button asChild>
              <a href={getLoginUrl()}>Sign in to accept invitation</a>
            </Button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <p className="break-all text-sm">
              Signed in as{" "}
              {auth.data.email || "an account with no verified email"}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              All new workspace files are visible to every authorized member.
              This action accepts your employee invitation only; no email is
              sent.
            </p>
            {error && (
              <p
                role="alert"
                className="text-sm text-red-700 dark:text-red-300"
              >
                {error}
              </p>
            )}
            <Button
              disabled={accept.isPending || attempted || !auth.data.email}
              onClick={() => void acceptInvitation()}
            >
              {accept.isPending
                ? "Accepting…"
                : attempted
                  ? "Acceptance attempted"
                  : "Accept invitation"}
            </Button>
            {attempted && (
              <Button variant="outline" onClick={() => navigate(ROOT)}>
                Check workspace access
              </Button>
            )}
          </div>
        )}
      </section>
    </CompanyShell>
  );
}

export default function AvowCompanyWorkspace() {
  const [, params] = useRoute("/avowprint/workspace/:id");
  const [, navigate] = useLocation();
  const auth = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const me = trpc.avowWorkspace.me.useQuery(undefined, {
    enabled: auth.isFetchedAfterMount && !!auth.data,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const logout = trpc.auth.logout.useMutation();
  const utils = trpc.useUtils();
  const [area, setArea] = useState<"files" | "profile" | "members">("files");
  const [logoutError, setLogoutError] = useState<string | null>(null);
  async function signOut() {
    setLogoutError(null);
    try {
      await logout.mutateAsync();
      utils.auth.me.setData(undefined, null);
      utils.avowWorkspace.me.setData(undefined, undefined);
      await utils.invalidate();
    } catch (failure) {
      setLogoutError(
        failure instanceof Error ? failure.message : "Could not sign out."
      );
    }
  }
  if (auth.isLoading || !auth.isFetchedAfterMount)
    return (
      <CompanyShell>
        <p role="status">Loading your account…</p>
      </CompanyShell>
    );
  if (!auth.data)
    return (
      <CompanyShell>
        <section className="max-w-xl rounded-xl border border-border bg-card p-6 text-card-foreground">
          <h1 className="text-2xl font-semibold">
            Company AvowPrint workspace
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Sign in with your work account. Workspace access is separate from
            Claims access and requires an employee invitation.
          </p>
          {auth.error && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {auth.error.message}
            </p>
          )}
          <Button asChild className="mt-5">
            <a href={getLoginUrl()}>Sign in</a>
          </Button>
        </section>
      </CompanyShell>
    );
  if (me.isLoading || !me.isFetchedAfterMount)
    return (
      <CompanyShell>
        <p role="status">Checking workspace access…</p>
      </CompanyShell>
    );
  if (me.error)
    return (
      <CompanyShell>
        <div role="alert" className="space-y-3">
          <h1 className="text-xl font-semibold">
            Could not open the company workspace
          </h1>
          <p className="text-sm">{me.error.message}</p>
          <Button variant="outline" onClick={() => void me.refetch()}>
            Retry access check
          </Button>
        </div>
      </CompanyShell>
    );
  if (!me.data?.authorized)
    return (
      <CompanyShell
        actions={
          <Button
            variant="ghost"
            size="sm"
            disabled={logout.isPending}
            onClick={() => void signOut()}
          >
            Sign out
          </Button>
        }
      >
        <section className="max-w-xl rounded-xl border border-border bg-card p-6 text-card-foreground">
          <h1 className="text-2xl font-semibold">Workspace access required</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Your account does not currently have company AvowPrint access. Ask
            the company owner or a workspace administrator for an invitation, or
            open the employee invitation sent to your work email.
          </p>
          <p className="mt-3 break-all text-xs text-muted-foreground">
            Signed in as {auth.data.email}
          </p>
          {logoutError && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {logoutError}
            </p>
          )}
          <Button
            variant="outline"
            className="mt-5"
            onClick={() => void me.refetch()}
          >
            Check access again
          </Button>
        </section>
      </CompanyShell>
    );
  const access = me.data;
  const admin = access.owner || access.role === "admin";
  const openArea = (next: typeof area) => {
    setArea(next);
    if (params?.id) navigate(ROOT);
  };
  return (
    <CompanyShell
      actions={
        <>
          <nav
            aria-label="Company workspace navigation"
            className="flex flex-wrap gap-1"
          >
            <Button
              variant={area === "files" || params?.id ? "secondary" : "ghost"}
              size="sm"
              className="gap-2"
              onClick={() => openArea("files")}
            >
              <FileSignature className="h-4 w-4" />
              Files
            </Button>
            <Button
              variant={
                area === "profile" && !params?.id ? "secondary" : "ghost"
              }
              size="sm"
              className="gap-2"
              onClick={() => openArea("profile")}
            >
              <UserRound className="h-4 w-4" />
              Profile
            </Button>
            {admin && (
              <Button
                variant={
                  area === "members" && !params?.id ? "secondary" : "ghost"
                }
                size="sm"
                className="gap-2"
                onClick={() => openArea("members")}
              >
                <UsersRound className="h-4 w-4" />
                Members
              </Button>
            )}
          </nav>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Sign out of AvowPrint"
            disabled={logout.isPending}
            onClick={() => void signOut()}
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </>
      }
    >
      {logoutError && (
        <p role="alert" className="mb-4 text-sm text-red-700 dark:text-red-300">
          {logoutError}
        </p>
      )}
      <div key={access.profile.userId}>
        {params?.id ? (
          <CompanyFile
            key={params.id}
            id={params.id}
            currentUserId={access.profile.userId}
            nativeAdmin={auth.data.role === "admin"}
            claimsAccess={access.claimsAccess}
          />
        ) : area === "profile" ? (
          <WorkspaceProfile
            key={access.profile.userId}
            profile={access.profile}
            onSaved={() => me.refetch()}
          />
        ) : area === "members" && admin ? (
          <CompanyAvowMembers
            owner={access.owner}
            currentUserId={access.profile.userId}
            senderReady={access.senderReady}
          />
        ) : (
          <CompanyLibrary />
        )}
      </div>
    </CompanyShell>
  );
}
