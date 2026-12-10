import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { FileSignature, LogOut, UserRound, UsersRound } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { getLoginUrl } from "@/const";
import { companyGoogleError, getCompanyGoogleLoginUrl } from "@/lib/avowGoogle";
import { CompanyAvowIntro } from "@/components/avowprint/CompanyAvowIntro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AvowBrand } from "@/components/avowprint/AvowBrand";
import {
  CompanyAvowLibrary,
  COMPANY_VISIBILITY,
} from "@/components/avowprint/CompanyAvowLibrary";
import { CompanyAvowReadOnly } from "@/components/avowprint/CompanyAvowReadOnly";
import { CompanyAvowMembers } from "@/components/avowprint/CompanyAvowMembers";
import { CompanyAvowTemplates } from "@/components/avowprint/CompanyAvowTemplates";
import { CompanyAvowWorkflows } from "@/components/avowprint/CompanyAvowWorkflows";
import type { WorkspaceFolder } from "@shared/avowWorkspaceFolders";
import type { CompanyFolderView } from "@/components/avowprint/CompanyAvowFolders";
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

function CompanyLibrary({ currentUserId }: { currentUserId: number }) {
  const [, navigate] = useLocation();
  const [mine, setMine] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedFolder, setSelectedFolder] =
    useState<CompanyFolderView>("all");
  const files = trpc.avowWorkspace.files.useQuery(
    {
      mine,
      query: query.trim() || undefined,
      ...(selectedFolder === "all" ? {} : { folderId: selectedFolder }),
    },
    { retry: false, refetchOnMount: "always" }
  );
  const folders = trpc.avowWorkspace.folders.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
  });
  const utils = trpc.useUtils();
  const create = trpc.avowWorkspace.create.useMutation();
  const createFolder = trpc.avowWorkspace.createFolder.useMutation();
  const renameFolder = trpc.avowWorkspace.renameFolder.useMutation();
  const removeFolder = trpc.avowWorkspace.removeFolder.useMutation();
  const moveFile = trpc.avowWorkspace.moveFile.useMutation();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const lock = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  async function refreshCanonical() {
    // Other cached folder/ownership/search views must not retain old assignments.
    await utils.avowWorkspace.files.invalidate(undefined, {
      refetchType: "none",
    });
    const results = await Promise.all([folders.refetch(), files.refetch()]);
    const failed = results.find(result => result.error);
    if (failed?.error) throw failed.error;
  }
  async function refresh() {
    if (lock.current) return false;
    lock.current = true;
    setWorking(true);
    setError(null);
    try {
      await refreshCanonical();
      if (live.current) setRefreshRequired(false);
      return true;
    } catch (failure) {
      if (live.current) {
        setRefreshRequired(true);
        setError(
          failure instanceof Error
            ? failure.message
            : "Could not refresh files and folders."
        );
      }
      return false;
    } finally {
      lock.current = false;
      if (live.current) setWorking(false);
    }
  }
  async function change(
    operation: () => Promise<unknown>,
    success: string,
    after?: () => void
  ) {
    if (
      lock.current ||
      refreshRequired ||
      files.isFetching ||
      folders.isFetching
    )
      return false;
    lock.current = true;
    setWorking(true);
    setError(null);
    setNotice(null);
    let confirmed = false;
    try {
      await operation();
      confirmed = true;
      await refreshCanonical();
      if (live.current) {
        setNotice(success);
        after?.();
      }
      return true;
    } catch (failure) {
      if (live.current) {
        setRefreshRequired(true);
        setError(
          `${confirmed ? "The change was saved, but the current files and folders could not be loaded." : "The change could not be confirmed."} ${failure instanceof Error ? failure.message : "Please check the current records."} Refresh files and folders before trying another change.`
        );
      }
      return false;
    } finally {
      lock.current = false;
      if (live.current) setWorking(false);
    }
  }
  const freshFolders =
    folders.isFetchedAfterMount && !folders.error ? folders.data : undefined;
  const selectedExists =
    selectedFolder === "all" ||
    selectedFolder === null ||
    !!freshFolders?.some(folder => folder.id === selectedFolder);
  const busy = working || files.isFetching || folders.isFetching;
  return (
    <CompanyAvowLibrary
      files={
        files.isFetchedAfterMount && !files.isFetching ? files.data : undefined
      }
      currentUserId={currentUserId}
      folderActions={{
        folders: freshFolders,
        selectedFolder,
        onFolder: value => {
          if (!lock.current) {
            if (!refreshRequired) setError(null);
            setSelectedFolder(value);
          }
        },
        foldersLoading: folders.isLoading || !folders.isFetchedAfterMount,
        busy,
        refreshRequired,
        operationError: error,
        onRefresh: refresh,
        onCreateFolder: name =>
          change(
            () => createFolder.mutateAsync({ name }),
            "Shared folder created."
          ),
        onRenameFolder: (folder: WorkspaceFolder, name: string) =>
          change(
            () =>
              renameFolder.mutateAsync({
                id: folder.id,
                name,
                revision: folder.revision,
              }),
            "Shared folder renamed."
          ),
        onRemoveFolder: (folder: WorkspaceFolder) =>
          change(
            () =>
              removeFolder.mutateAsync({
                id: folder.id,
                revision: folder.revision,
              }),
            "Empty folder removed.",
            () => setSelectedFolder("all")
          ),
      }}
      onMove={(file, folderId) =>
        change(
          () =>
            moveFile.mutateAsync({
              documentId: file.id,
              folderId,
              expectedFolderId: file.folderId,
            }),
          "File folder updated. The document and signed copies are unchanged."
        )
      }
      mine={mine}
      onMine={value => {
        if (!lock.current) {
          if (!refreshRequired) setError(null);
          setMine(value);
        }
      }}
      query={query}
      onQuery={value => {
        if (!lock.current) setQuery(value);
      }}
      loading={
        files.isLoading || !files.isFetchedAfterMount || files.isFetching
      }
      refreshing={busy}
      creating={create.isPending}
      createDisabled={
        busy || refreshRequired || !freshFolders || !selectedExists
      }
      error={
        error ||
        folders.error?.message ||
        files.error?.message ||
        (!selectedExists && freshFolders
          ? "This folder is no longer available. Choose All files or another folder."
          : null)
      }
      notice={notice}
      onCreate={() => {
        let id: string;
        void change(
          async () => {
            const result = await create.mutateAsync(
              typeof selectedFolder === "string" && selectedFolder !== "all"
                ? { folderId: selectedFolder }
                : {}
            );
            id = result.id;
          },
          "Document created.",
          () => navigate(`${ROOT}/${id}`)
        );
      }}
      onRefresh={() => void refresh()}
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
  const me = trpc.avowWorkspace.me.useQuery(undefined, {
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
    if (
      lock.current ||
      attempted ||
      !validToken ||
      !me.data?.googleAuthenticated
    )
      return;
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
          Company AvowPrint invitation
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Verified Google accounts at drivewhip.com or drivewhip.page are
          admitted automatically. No invitation or administrator approval is
          required. This optional invitation records your acceptance only;
          company sign-in does not grant Claims access.
        </p>
        <Button
          className="mt-4"
          variant="outline"
          onClick={() => navigate(ROOT)}
        >
          Open company workspace
        </Button>
        {accepted ? (
          <div className="mt-5 space-y-4">
            <p
              role="status"
              className="text-sm text-teal-800 dark:text-teal-200"
            >
              Invitation accepted. Company sign-in is available independently of
              this invitation.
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
            This optional invitation link is missing or invalid. You can still
            open the workspace and sign in with your verified company Google
            account.
          </p>
        ) : me.isLoading || !me.isFetchedAfterMount ? (
          <p role="status" className="mt-5 text-sm">
            Opening your invitation…
          </p>
        ) : !me.data?.googleAuthenticated ? (
          <div className="mt-5 space-y-3">
            {me.error && (
              <p role="alert" className="text-sm text-red-700">
                Could not check your account. {me.error.message}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              Sign in with Google. You’ll return to this invitation afterward.
            </p>
            <Button asChild>
              <a href={getCompanyGoogleLoginUrl(token)}>Continue with Google</a>
            </Button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <p className="break-all text-sm">
              Signed in as {me.data.profile.email}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              All company files are visible to every verified company Google
              user. To accept this optional invitation, use its matching work
              email. This action records acceptance only; no email is sent.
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
              disabled={accept.isPending || attempted || !me.data.profile.email}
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
  const search = useSearch();
  const me = trpc.avowWorkspace.me.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const logout = trpc.avowWorkspace.logout.useMutation();
  const utils = trpc.useUtils();
  const [area, setArea] = useState<"files" | "templates" | "workflows" | "profile" | "members">("files");
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const senderReadiness = trpc.avowWorkspace.senderReadiness.useQuery(
    undefined,
    {
      enabled:
        area === "members" &&
        me.isFetchedAfterMount &&
        me.data?.authorized === true &&
        (me.data.owner || me.data.role === "admin"),
      retry: false,
      refetchOnMount: "always",
    }
  );
  async function signOut() {
    setLogoutError(null);
    try {
      await logout.mutateAsync();
      await utils.avowWorkspace.invalidate();
    } catch (failure) {
      setLogoutError(
        failure instanceof Error ? failure.message : "Could not sign out."
      );
    }
  }
  if (me.isLoading || !me.isFetchedAfterMount)
    return (
      <CompanyShell>
        <p role="status">Opening AvowPrint…</p>
      </CompanyShell>
    );
  if (me.error)
    return (
      <CompanyShell>
        <div role="alert" className="space-y-3">
          <h1 className="text-xl font-semibold">Could not open AvowPrint</h1>
          <p className="text-sm">{me.error.message}</p>
          <Button variant="outline" onClick={() => void me.refetch()}>
            Try opening again
          </Button>
        </div>
      </CompanyShell>
    );
  if (!me.data?.googleAuthenticated)
    return (
      <>
        <CompanyAvowIntro
          loginUrl={getCompanyGoogleLoginUrl()}
          error={companyGoogleError(search)}
        />
        {new URLSearchParams(search).get("googleError") === "link_required" && (
          <div className="mx-auto max-w-xl px-6 pb-8 text-center">
            <Button asChild variant="outline">
              <a href={getLoginUrl()}>Confirm my existing account</a>
            </Button>
          </div>
        )}
      </>
    );
  if (!me.data.authorized)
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
          <h1 className="text-2xl font-semibold">
            Company Google account required
          </h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Sign in with a verified Google organizational account at
            drivewhip.com or drivewhip.page. Eligible company accounts are
            admitted automatically; no invitation or administrator approval is
            needed. If this is your company account, check access again or sign
            out and retry Google sign-in.
          </p>
          <p className="mt-3 break-all text-xs text-muted-foreground">
            Signed in with Google as {me.data.profile.email}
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
            <Button variant={area === "workflows" && !params?.id ? "secondary" : "ghost"} size="sm" onClick={() => openArea("workflows")}>Workflows</Button>
            <Button variant={area === "templates" && !params?.id ? "secondary" : "ghost"} size="sm" onClick={() => openArea("templates")}>Templates</Button>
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
                Team settings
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
            nativeAdmin={access.nativeAdmin}
            claimsAccess={access.claimsAccess}
          />
        ) : area === "workflows" ? (
          <CompanyAvowWorkflows onOpen={id => navigate(`${ROOT}/${id}`)} />
        ) : area === "templates" ? (
          <CompanyAvowTemplates onOpen={id => navigate(`${ROOT}/${id}`)} />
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
            senderReady={senderReadiness.data?.ready === true}
          />
        ) : (
          <CompanyLibrary currentUserId={access.profile.userId} />
        )}
      </div>
    </CompanyShell>
  );
}
