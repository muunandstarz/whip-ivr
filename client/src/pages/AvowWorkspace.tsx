import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import {
  FileSignature,
  Home,
  Layers3,
  ListChecks,
  LogOut,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { getLoginUrl } from "@/const";
import { companyGoogleError, getCompanyGoogleLoginUrl } from "@/lib/avowGoogle";
import { CompanyAvowIntro } from "@/components/avowprint/CompanyAvowIntro";
import { CompanyAvowBeta } from "@/components/avowprint/CompanyAvowBeta";
import { CompanyAvowPrivacy, CompanyAvowPrivacyPreferences } from "@/components/avowprint/CompanyAvowPrivacy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AvowBrand } from "@/components/avowprint/AvowBrand";
import { AvowThemeToggle } from "@/components/avowprint/AvowThemeToggle";
import {
  CompanyAvowLibrary,
  COMPANY_VISIBILITY,
} from "@/components/avowprint/CompanyAvowLibrary";
import { CompanyAvowHome } from "@/components/avowprint/CompanyAvowHome";
import type { WorkspaceFolder } from "@shared/avowWorkspaceFolders";
import { isCompanyAvowDashboardCategory, type CompanyAvowDashboardCategory } from "@shared/avowWorkspaceDashboard";
import type { CompanyFolderView } from "@/components/avowprint/CompanyAvowFolders";
import "./AvowPrint.css";
import "@/components/avowprint/CompanyAvowWorkspace.css";

// Keep entry and Home independent of editor/PDF code and unvisited sections.
// Module-scope lazy components retain their identity across workspace renders.
const AvowEditor = lazy(() =>
  import("./AvowPrint").then(module => ({ default: module.AvowEditor }))
);
const CompanyAvowReadOnly = lazy(() =>
  import("@/components/avowprint/CompanyAvowReadOnly").then(module => ({
    default: module.CompanyAvowReadOnly,
  }))
);
const CompanyAvowMembers = lazy(() =>
  import("@/components/avowprint/CompanyAvowMembers").then(module => ({
    default: module.CompanyAvowMembers,
  }))
);
const CompanyAvowTemplates = lazy(() =>
  import("@/components/avowprint/CompanyAvowTemplates").then(module => ({
    default: module.CompanyAvowTemplates,
  }))
);
const CompanyAvowWorkflows = lazy(() =>
  import("@/components/avowprint/CompanyAvowWorkflows").then(module => ({
    default: module.CompanyAvowWorkflows,
  }))
);

const ROOT = "/avowprint/workspace";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Profile = { userId: number; name: string; email: string; title: string };
type CompanyArea =
  | "home"
  | "files"
  | "templates"
  | "workflows"
  | "profile"
  | "members";
function areaFromSearch(search: string): CompanyArea {
  const area = new URLSearchParams(search).get("area");
  return area === "files" ||
    area === "templates" ||
    area === "workflows" ||
    area === "profile" ||
    area === "members"
    ? area
    : "home";
}
function dashboardCategoryFromSearch(search: string) {
  const category = new URLSearchParams(search).get("dashboardCategory");
  return isCompanyAvowDashboardCategory(category) ? category : undefined;
}

function CompanyShell({
  children,
  actions,
  workspace = false,
}: {
  children: React.ReactNode;
  actions?: React.ReactNode;
  workspace?: boolean;
}) {
  return (
    <div
      className={`avow-app min-h-screen${workspace ? " company-workspace" : ""}`}
    >
      <meta name="referrer" content="no-referrer" />
      <a
        href="#company-workspace-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-background focus:p-3"
      >
        Skip to workspace
      </a>
      <header className="avow-masthead avow-masthead--company">
        <div className="company-masthead__brand">
          <Link href={ROOT} aria-label="AvowPrint company workspace">
            <AvowBrand />
          </Link>
          <CompanyAvowBeta />
        </div>
        <div className="company-masthead__actions">
          <AvowThemeToggle />
          {actions}
          <img
            src="/manus-storage/public/whip-official-email_e2c32253.png"
            alt="Whip"
            width={64}
            height={28}
            className="company-masthead__whip h-7 w-16 object-contain dark:invert"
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
      setNotice("Profile saved.");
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
    <section className="company-workspace__profile max-w-2xl rounded-xl border border-border bg-card p-6 text-card-foreground">
      <h1 className="text-2xl font-semibold tracking-tight">
        Profile
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Your sign-in email is managed by Google.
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
      <div className="mt-6 border-t border-border pt-5">
        <CompanyAvowPrivacyPreferences currentUserId={profile.userId} />
      </div>
    </section>
  );
}

function CompanyHome({
  profile,
  onArea,
}: {
  profile: Profile;
  onArea: (area: CompanyArea, category?: CompanyAvowDashboardCategory, resetLibrary?: boolean) => void;
}) {
  const [, navigate] = useLocation();
  const dashboard = trpc.avowWorkspace.dashboard.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const create = trpc.avowWorkspace.create.useMutation({ retry: false });
  const utils = trpc.useUtils();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const lock = useRef(false);
  const live = useRef(true);
  const createdFile = useRef<{ id: string; source: "upload" | "write" | "drive" } | null>(
    null
  );
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const fetching = dashboard.isFetching;
  // A new unfiled draft does not depend on overview counts or folder reads.
  // Authentication is checked by the parent and create's server-side guard.
  const blocked = working || create.isPending || refreshRequired;
  async function refreshCanonical() {
    await utils.avowWorkspace.files.invalidate(undefined, {
      refetchType: "none",
    });
    const result = await dashboard.refetch();
    if (result.error) throw result.error;
  }
  function openCreated() {
    const file = createdFile.current;
    if (!file || !live.current) return;
    navigate(
      `${ROOT}/${file.id}${file.source === "upload" ? "" : `?source=${file.source}`}`
    );
  }
  async function refresh() {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    try {
      await refreshCanonical();
      if (live.current) {
        setError(null);
        setRefreshRequired(false);
        openCreated();
      }
    } catch (failure) {
      if (live.current) {
        setRefreshRequired(true);
        setError(
          failure instanceof Error
            ? failure.message
            : "Could not refresh the company overview."
        );
      }
    } finally {
      lock.current = false;
      if (live.current) setWorking(false);
    }
  }
  async function createDocument(source: "upload" | "write" | "drive") {
    if (lock.current || blocked || createdFile.current) return;
    lock.current = true;
    setWorking(true);
    setError(null);
    try {
      const result = await create.mutateAsync(
        source === "write" ? { composition: { body: "" } } : {}
      );
      createdFile.current = { id: result.id, source };
      openCreated();
      // Confirmed creation is authoritative; optional dashboard refresh must
      // never strand the draft or invite a duplicate creation.
      void utils.avowWorkspace.files.invalidate(undefined, {
        refetchType: "none",
      }).catch(() => {});
    } catch (failure) {
      if (live.current) {
        setRefreshRequired(true);
        setError(
          `${createdFile.current ? "Your draft was created, but its current company records could not be loaded. Refresh to open that draft." : "The creation could not be confirmed. Refresh company records before trying another change."} ${failure instanceof Error ? failure.message : "Please check the current records."}`
        );
      }
    } finally {
      lock.current = false;
      if (live.current) setWorking(false);
    }
  }
  const overview =
    dashboard.isFetchedAfterMount && !dashboard.error
      ? dashboard.data
      : undefined;
  return (
    <CompanyAvowHome
      name={profile.name}
      stats={overview?.stats}
      recentFiles={overview?.recentDocuments}
      loading={dashboard.isLoading || !dashboard.isFetchedAfterMount}
      refreshing={fetching || working}
      error={dashboard.error?.message || null}
      creating={create.isPending}
      createDisabled={blocked || !!createdFile.current}
      createError={error}
      refreshRequired={refreshRequired}
      onRefresh={() => void refresh()}
      onCreate={source => void createDocument(source)}
      onDriveImport={() => void createDocument("drive")}
      onDocuments={category => onArea("files", category, true)}
      onTemplates={() => onArea("templates")}
      onWorkflows={() => onArea("workflows")}
      onOpen={id => {
        if (!lock.current && !fetching) navigate(`${ROOT}/${id}`);
      }}
    />
  );
}

function CompanyLibrary({
  currentUserId,
  active,
  initialFilter,
  dashboardCategory,
  navigationKey,
  onClearDashboardCategory,
}: {
  currentUserId: number;
  active: boolean;
  initialFilter?: "Pending" | "All";
  dashboardCategory?: CompanyAvowDashboardCategory;
  navigationKey: number;
  onClearDashboardCategory: () => void;
}) {
  const [, navigate] = useLocation();
  const [mine, setMine] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedFolder, setSelectedFolder] =
    useState<CompanyFolderView>("all");
  const [appliedNavigation, setAppliedNavigation] = useState(navigationKey);
  const resettingView = appliedNavigation !== navigationKey;
  useEffect(() => {
    // Explicit Home navigation must not retain a hidden personal/folder/search
    // restriction. Project reset inputs before this effect so no request uses
    // the new category with the previous search/folder/ownership constraints.
    setMine(false);
    setQuery("");
    setSelectedFolder("all");
    setAppliedNavigation(navigationKey);
  }, [navigationKey]);
  const files = trpc.avowWorkspace.files.useQuery(
    {
      mine: resettingView ? false : mine,
      query: resettingView ? undefined : query.trim() || undefined,
      ...(resettingView || selectedFolder === "all" ? {} : { folderId: selectedFolder }),
      ...(dashboardCategory ? { dashboardCategory } : {}),
    },
    { enabled: active, retry: false, refetchOnMount: "always" }
  );
  // Keep controls mounted, not their off-screen reads. Re-enabling a stale
  // observer starts a fresh read; isFetching below fences cached private rows.
  const folders = trpc.avowWorkspace.folders.useQuery(undefined, {
    enabled: active,
    retry: false,
    refetchOnMount: "always",
  });
  const utils = trpc.useUtils();
  const create = trpc.avowWorkspace.create.useMutation({ retry: false });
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
  // Retain a confirmed draft until navigation unmounts this Library instance.
  const createdFile = useRef<string | null>(null);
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
  function openCreated() {
    if (createdFile.current && live.current)
      navigate(`${ROOT}/${createdFile.current}`);
  }
  async function refresh() {
    if (lock.current) return false;
    lock.current = true;
    setWorking(true);
    setError(null);
    try {
      await refreshCanonical();
      if (live.current) {
        setRefreshRequired(false);
        openCreated();
      }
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
      !active ||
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
  async function createDocument() {
    if (lock.current || !active || refreshRequired || createdFile.current ||
      files.isFetching || folders.isFetching || !freshFolders || !selectedExists) return;
    lock.current = true;
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      const result = await create.mutateAsync(
        typeof selectedFolder === "string" && selectedFolder !== "all"
          ? { folderId: selectedFolder }
          : {}
      );
      createdFile.current = result.id;
      // Server-confirmed creation is authoritative. Opening the draft must not
      // wait for two optional whole-library reads (or invite another create).
      openCreated();
      void utils.avowWorkspace.files.invalidate(undefined, {
        refetchType: "none",
      }).catch(() => {});
    } catch (failure) {
      if (live.current) {
        setRefreshRequired(true);
        setError(
          `${createdFile.current ? "Your draft was created, but could not be opened. Refresh files and folders to open that draft." : "The change could not be confirmed. Refresh files and folders before trying another change."} ${failure instanceof Error ? failure.message : "Please check the current records."}`
        );
      }
    } finally {
      lock.current = false;
      if (live.current) setWorking(false);
    }
  }
  const freshFolders =
    active && folders.isFetchedAfterMount && !folders.isFetching && !folders.error ? folders.data : undefined;
  const selectedExists =
    selectedFolder === "all" ||
    selectedFolder === null ||
    !!freshFolders?.some(folder => folder.id === selectedFolder);
  const busy = !active || working || files.isFetching || folders.isFetching;
  return (
    <CompanyAvowLibrary
      files={
        active && files.isFetchedAfterMount && !files.isFetching && !files.error ? files.data : undefined
      }
      currentUserId={currentUserId}
      requestedFilter={initialFilter}
      navigationKey={navigationKey}
      dashboardCategory={dashboardCategory}
      onClearDashboardCategory={onClearDashboardCategory}
      folderActions={{
        folders: freshFolders,
        selectedFolder,
        onFolder: value => {
          if (!lock.current) {
            if (!refreshRequired) setError(null);
            setSelectedFolder(value);
          }
        },
        foldersLoading: folders.isLoading || !folders.isFetchedAfterMount || folders.isFetching,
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
          "File moved."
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
      // Search is local view state, not a sender mutation. A pending read or
      // canonical refresh must never discard the next character the user types.
      onQuery={setQuery}
      loading={
        files.isLoading || !files.isFetchedAfterMount || files.isFetching
      }
      refreshing={busy}
      creating={create.isPending}
      createDisabled={
        busy ||
        refreshRequired ||
        !!createdFile.current ||
        !freshFolders ||
        !selectedExists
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
      onCreate={() => void createDocument()}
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
  const back = () => navigate(`${ROOT}?area=files`);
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
  if (!file || file.id !== id)
    return (
      <div role="alert" className="space-y-3">
        <h1 className="text-xl font-semibold">Company file unavailable</h1>
        <p className="text-sm text-muted-foreground">
          This file is not in the company workspace, or you no longer have
          access.
        </p>
        <Button variant="outline" onClick={back}>
          Back to company files
        </Button>
      </div>
    );
  const owned = file.ownerUserId === currentUserId && file.canWrite === true;
  return (
    <div className="space-y-4">
      {!owned && <CompanyAvowPrivacy id={id} currentUserId={currentUserId} title={file.title} readOnly />}
      <Suspense
        fallback={
          <div className="space-y-3">
            <p className="text-xs leading-5 text-muted-foreground">{COMPANY_VISIBILITY}</p>
            <p role="status">
              {owned ? "Opening company editor…" : "Opening read-only company file…"}
            </p>
            <Button variant="outline" onClick={back}>
              Back to company files
            </Button>
          </div>
        }
      >
        {owned ? (
          <AvowEditor
            key={id}
            id={id}
            onBack={back}
            nativeAdmin={nativeAdmin}
            claimsAccess={claimsAccess}
            companyWorkspace
            companyUserId={currentUserId}
            // Direct handoff from this mount's authorized company-scope read,
            // after fresh admission, exact-ID and sender checks above. No cache.
            initialDocument={file}
          />
        ) : (
          <CompanyAvowReadOnly key={id} id={id} onBack={back} />
        )}
      </Suspense>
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
          This optional invitation records your acceptance only.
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
              Invitation accepted.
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
              Company-visible files are shared; confidential files are visible
              only to their creator. To accept this optional invitation, use its matching work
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
  const [area, setArea] = useState<CompanyArea>(() => areaFromSearch(search));
  const [libraryVisited, setLibraryVisited] = useState(
    () => areaFromSearch(search) === "files"
  );
  const [libraryFilter, setLibraryFilter] = useState<"Pending" | "All">(() =>
    new URLSearchParams(search).get("filter") === "pending" ? "Pending" : "All"
  );
  const [libraryView, setLibraryView] = useState(() => ({
    category: dashboardCategoryFromSearch(search),
    navigationKey: 0,
  }));
  useEffect(() => {
    const next = areaFromSearch(search);
    setArea(next);
    if (next === "files") {
      setLibraryVisited(true);
      setLibraryFilter(
        new URLSearchParams(search).get("filter") === "pending"
          ? "Pending"
          : "All"
      );
      const category = dashboardCategoryFromSearch(search);
      setLibraryView(view => category !== view.category
        ? { category, navigationKey: view.navigationKey + 1 }
        : view);
    }
  }, [search]);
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
            className="company-workspace__signout"
            aria-label="Sign out of AvowPrint"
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
            Sign in with your drivewhip.com or drivewhip.page Google account.
            If you’re using your company account, check access again or sign out
            and try again.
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
  const openArea = (next: CompanyArea, category?: CompanyAvowDashboardCategory, resetLibrary = false) => {
    setArea(next);
    const nextCategory = resetLibrary ? category : libraryView.category;
    if (next === "files") {
      setLibraryVisited(true);
      if (resetLibrary) {
        setLibraryFilter("All");
        setLibraryView(view => ({ category, navigationKey: view.navigationKey + 1 }));
      }
    }
    navigate(
      next === "home"
        ? ROOT
        : `${ROOT}?area=${next}${next === "files" && nextCategory ? `&dashboardCategory=${nextCategory}` : ""}`
    );
  };
  const navigation: { area: CompanyArea; label: string; icon: LucideIcon }[] = [
    { area: "home", label: "Home", icon: Home },
    { area: "files", label: "Documents", icon: FileSignature },
    { area: "templates", label: "Templates", icon: Layers3 },
    { area: "workflows", label: "Workflows", icon: ListChecks },
    { area: "profile", label: "Profile", icon: UserRound },
    ...(admin
      ? [{ area: "members" as const, label: "Team settings", icon: UsersRound }]
      : []),
  ];
  return (
    <CompanyShell
      workspace
      actions={
        <Button
          variant="ghost"
          size="sm"
          className="company-workspace__signout"
          aria-label="Sign out of AvowPrint"
          disabled={logout.isPending}
          onClick={() => void signOut()}
        >
          <LogOut aria-hidden="true" className="h-4 w-4" />
        </Button>
      }
    >
      <div className="company-workspace__layout">
        <aside className="company-workspace__sidebar">
          <nav
            aria-label="Company workspace navigation"
            className="company-workspace__navigation"
          >
            {navigation.map(({ area: next, label, icon: Icon }) => (
              <Button
                key={next}
                variant="ghost"
                className="company-workspace__nav-item"
                aria-current={
                  (params?.id ? next === "files" : area === next)
                    ? "page"
                    : undefined
                }
                onClick={() => openArea(next)}
              >
                <Icon aria-hidden="true" />
                {label}
              </Button>
            ))}
          </nav>
        </aside>
        <div className="company-workspace__content">
          {logoutError && (
            <p
              role="alert"
              className="mb-4 text-sm text-red-700 dark:text-red-300"
            >
              {logoutError}
            </p>
          )}
          <div key={access.profile.userId}>
            {params?.id ? (
              <CompanyFile
                key={`${access.profile.userId}:${params.id}`}
                id={params.id}
                currentUserId={access.profile.userId}
                nativeAdmin={access.nativeAdmin}
                claimsAccess={access.claimsAccess}
              />
            ) : area === "home" ? (
              <CompanyHome profile={access.profile} onArea={openArea} />
            ) : area === "workflows" ? (
              <Suspense fallback={<p role="status">Opening company workflows…</p>}>
                <CompanyAvowWorkflows onOpen={id => navigate(`${ROOT}/${id}`)} />
              </Suspense>
            ) : area === "templates" ? (
              <Suspense fallback={<p role="status">Opening company templates…</p>}>
                <CompanyAvowTemplates onOpen={id => navigate(`${ROOT}/${id}`)} />
              </Suspense>
            ) : area === "profile" ? (
              <WorkspaceProfile
                key={access.profile.userId}
                profile={access.profile}
                onSaved={() => me.refetch()}
              />
            ) : area === "members" && admin ? (
              <Suspense fallback={<p role="status">Opening team settings…</p>}>
                <CompanyAvowMembers
                  owner={access.owner}
                  currentUserId={access.profile.userId}
                  senderReady={senderReadiness.data?.ready === true}
                />
              </Suspense>
            ) : null}
            {libraryVisited && !params?.id && (
              <div hidden={area !== "files"}>
                <CompanyLibrary
                  currentUserId={access.profile.userId}
                  active={area === "files"}
                  initialFilter={libraryFilter}
                  dashboardCategory={libraryView.category}
                  navigationKey={libraryView.navigationKey}
                  onClearDashboardCategory={() => {
                    setLibraryView(view => ({ ...view, category: undefined }));
                    navigate(`${ROOT}?area=files`);
                  }}
                />
              </div>
            )}
            {area === "members" && !admin && !params?.id && (
              <p role="alert">
                Team settings are available to company administrators only.
              </p>
            )}
          </div>
        </div>
      </div>
    </CompanyShell>
  );
}
