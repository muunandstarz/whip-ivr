import { useEffect, useState, type FormEvent } from "react";
import WhipLayout from "@/components/WhipLayout";
import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Users,
  ShieldCheck,
  User,
  Trash2,
  Clock,
  LogIn,
  Link2,
  Plus,
  Mail,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { format } from "date-fns";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { Link, useLocation } from "wouter";

type AccessRole = "user" | "admin";
const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const labelClass = "block text-sm font-medium text-foreground";
const queryOptions = { retry: false, refetchOnWindowFocus: false } as const;

export default function UserManagement() {
  const { user: currentUser, loading: authLoading } = useAuth();
  const { isImpersonating, impersonating, setImpersonating } =
    useImpersonation();
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  // Never request admin data with a handler-preview header, even for a native admin.
  const hasLocalPreview = isImpersonating || impersonating !== null;
  const isPreview =
    hasLocalPreview ||
    (currentUser?.role === "admin" && currentUser.handlerProfileId != null);
  const canManage = !authLoading && currentUser?.role === "admin" && !isPreview;
  const usersQuery = trpc.userManagement.list.useQuery(undefined, {
    ...queryOptions,
    enabled: canManage,
  });
  const handlersQuery = trpc.handlers.list.useQuery(undefined, {
    ...queryOptions,
    enabled: canManage,
  });
  const pendingQuery = trpc.userManagement.listPreAuths.useQuery(undefined, {
    ...queryOptions,
    enabled: canManage,
  });
  const users = usersQuery.data;
  const handlersList = handlersQuery.data;
  const preAuths = pendingQuery.data;

  useEffect(() => {
    if (!authLoading && !isPreview && currentUser?.role !== "admin")
      setLocation("/");
  }, [authLoading, currentUser?.role, isPreview, setLocation]);

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AccessRole>("user");
  const [createHandler, setCreateHandler] = useState(true);
  const [handlerRole, setHandlerRole] = useState("");
  const [extension, setExtension] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [newPreAuthEmail, setNewPreAuthEmail] = useState("");
  const [newPreAuthRole, setNewPreAuthRole] = useState<AccessRole>("user");
  const [preAuthError, setPreAuthError] = useState<string | null>(null);

  const invalidateDirectories = () => {
    void utils.userManagement.list.invalidate();
    void utils.userManagement.listPreAuths.invalidate();
    void utils.handlers.list.invalidate();
  };
  const createMutation = trpc.userManagement.create.useMutation({
    onSuccess: () => {
      invalidateDirectories();
      setName("");
      setEmail("");
      setRole("user");
      setCreateHandler(true);
      setHandlerRole("");
      setExtension("");
      setCreateError(null);
      setAddOpen(false);
      toast.success(
        "User added to pending access. Awaiting first SSO sign-in."
      );
    },
    onError: error => setCreateError(error.message),
  });
  const addPreAuthMutation = trpc.userManagement.addPreAuth.useMutation({
    onSuccess: () => {
      void utils.userManagement.listPreAuths.invalidate();
      setNewPreAuthEmail("");
      setNewPreAuthRole("user");
      setPreAuthError(null);
      toast.success("Pending access added. Awaiting first SSO sign-in.");
    },
    onError: error => setPreAuthError(error.message),
  });
  const removePreAuthMutation = trpc.userManagement.removePreAuth.useMutation({
    onSuccess: () => {
      invalidateDirectories();
      toast.success("Pending access removed");
    },
    onError: error =>
      toast.error("Failed to remove pending access: " + error.message),
  });
  const updateRoleMutation = trpc.userManagement.updateRole.useMutation({
    onSuccess: () => {
      void utils.userManagement.list.invalidate();
      toast.success("Access role updated");
    },
    onError: error => toast.error("Failed to update role: " + error.message),
  });
  const removeMutation = trpc.userManagement.remove.useMutation({
    onSuccess: () => {
      invalidateDirectories();
      toast.success("User removed");
    },
    onError: error => toast.error("Failed to remove user: " + error.message),
  });
  const linkToHandlerMutation = trpc.userManagement.linkToHandler.useMutation({
    onSuccess: () => {
      void utils.userManagement.list.invalidate();
      void utils.handlers.list.invalidate();
      toast.success("Handler profile link updated");
    },
    onError: error => toast.error("Failed to link handler: " + error.message),
  });

  const submitUser = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || createMutation.isPending) return;
    if (!event.currentTarget.reportValidity()) return;
    const normalizedName = name.trim();
    const normalizedHandlerRole = handlerRole.trim();
    const normalizedExtension = extension.trim(); // Keep this a string: 007 is not 7.
    if (
      !normalizedName ||
      (createHandler &&
        (!normalizedHandlerRole ||
          normalizedHandlerRole.length > 64 ||
          !/^(?!000)[0-9]{3}$/.test(normalizedExtension)))
    ) {
      setCreateError(
        "Enter a name and, for a handler profile, a team or specialty and a three-digit extension other than 000."
      );
      return;
    }
    setCreateError(null);
    createMutation.mutate({
      name: normalizedName,
      email: email.trim().toLowerCase(),
      role,
      createHandler,
      ...(createHandler
        ? { handlerRole: normalizedHandlerRole, extension: normalizedExtension }
        : {}),
    });
  };

  // Do not mount the layout's directory/count queries for unauthorized or preview viewers.
  if (authLoading)
    return (
      <div className="p-6 bg-background text-foreground" role="status">
        Checking admin access…
      </div>
    );
  if (isPreview) {
    return (
      <div className="min-h-screen bg-background p-4 text-foreground sm:p-6">
        <div className="mx-auto max-w-3xl space-y-4">
          <h1 className="text-2xl font-bold">User Management</h1>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {hasLocalPreview
                  ? "User Management is blocked in handler preview"
                  : "User Management requires an unlinked native admin account"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p role="status" className="text-sm text-muted-foreground">
                {hasLocalPreview
                  ? "Admin account data and changes are unavailable while previewing a handler. Exit handler view to manage users with your own admin account."
                  : "This admin account has a stored handler link. User Management needs a native admin account without a handler link; returning to the dashboard does not change that account link."}
              </p>
              <div className="flex flex-wrap gap-3">
                {currentUser?.role === "admin" && hasLocalPreview && (
                  <Button type="button" onClick={() => setImpersonating(null)}>
                    Exit handler view
                  </Button>
                )}
                <Button variant="outline" asChild>
                  <Link href="/">Back to dashboard</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }
  if (!canManage)
    return (
      <div className="p-6 bg-background text-foreground" role="status">
        User Management requires admin access. Returning to dashboard…
      </div>
    );

  const adminCount = (users ?? []).filter(user => user.role === "admin").length;
  const userCount = (users ?? []).filter(user => user.role === "user").length;
  const activeHandlers = (handlersList ?? []).filter(handler => handler.active);

  return (
    <WhipLayout>
      <div className="mx-auto max-w-6xl space-y-5 p-4 text-foreground sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              <Link
                href="/settings"
                className="rounded underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Settings
              </Link>{" "}
              / User Management
            </p>
            <h1 className="flex items-center gap-2 text-2xl font-bold">
              <Users className="h-6 w-6" aria-hidden="true" />
              User Management
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage portal access and handler profiles separately.
            </p>
          </div>
          <Dialog
            open={addOpen}
            onOpenChange={open => {
              if (!createMutation.isPending) setAddOpen(open);
            }}
          >
            <DialogTrigger asChild>
              <Button type="button">
                <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                Add user
              </Button>
            </DialogTrigger>
            <DialogContent
              className="max-h-[90dvh] overflow-y-auto bg-background text-foreground sm:max-w-xl"
              showCloseButton={!createMutation.isPending}
            >
              <DialogHeader>
                <DialogTitle>Add user</DialogTitle>
                <DialogDescription>
                  Save pending access now. Their portal account is created only
                  after their first actual SSO sign-in with this work email. No
                  invitation is sent.
                </DialogDescription>
              </DialogHeader>
              <form
                aria-label="Add user"
                onSubmit={submitUser}
                aria-busy={createMutation.isPending}
              >
                <fieldset
                  disabled={createMutation.isPending}
                  className="space-y-4"
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="add-user-name" className={labelClass}>
                        Name
                      </label>
                      <Input
                        id="add-user-name"
                        name="name"
                        autoComplete="name"
                        value={name}
                        onChange={event => setName(event.target.value)}
                        required
                        maxLength={128}
                        pattern=".*\S.*"
                        autoFocus
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="add-user-email" className={labelClass}>
                        Work email
                      </label>
                      <Input
                        id="add-user-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={event => setEmail(event.target.value)}
                        required
                        maxLength={255}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="add-user-role" className={labelClass}>
                        Access role
                      </label>
                      <select
                        id="add-user-role"
                        name="role"
                        className={selectClass}
                        value={role}
                        onChange={event =>
                          setRole(event.target.value as AccessRole)
                        }
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2 sm:pt-6">
                      <input
                        id="add-user-handler"
                        name="createHandler"
                        type="checkbox"
                        checked={createHandler}
                        onChange={event =>
                          setCreateHandler(event.target.checked)
                        }
                        className="h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <label htmlFor="add-user-handler" className={labelClass}>
                        Create handler profile
                      </label>
                    </div>
                  </div>
                  {createHandler && (
                    <div className="grid grid-cols-1 gap-4 rounded-md border border-border p-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <label htmlFor="add-user-team" className={labelClass}>
                          Team or specialty
                        </label>
                        <Input
                          id="add-user-team"
                          name="handlerRole"
                          value={handlerRole}
                          onChange={event => setHandlerRole(event.target.value)}
                          required
                          maxLength={64}
                          pattern=".*\S.*"
                          aria-describedby="add-user-team-help"
                        />
                        <p
                          id="add-user-team-help"
                          className="text-xs text-muted-foreground"
                        >
                          Title or department, up to 64 characters.
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="add-user-extension"
                          className={labelClass}
                        >
                          Extension
                        </label>
                        <Input
                          id="add-user-extension"
                          name="extension"
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          value={extension}
                          onChange={event => setExtension(event.target.value)}
                          required
                          minLength={3}
                          maxLength={3}
                          pattern="(?!000)[0-9]{3}"
                          title="Exactly three digits, other than 000"
                          aria-describedby="add-user-extension-help"
                        />
                        <p
                          id="add-user-extension-help"
                          className="text-xs text-muted-foreground"
                        >
                          Exactly 3 digits, not 000. Leading zeros are kept.
                        </p>
                      </div>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    A handler profile holds call metrics and assignments; it is
                    not a signed-in account. Access role controls portal
                    permissions.
                  </p>
                  {createError && (
                    <p
                      role="alert"
                      className="rounded-md border border-destructive p-3 text-sm text-foreground"
                    >
                      Could not add user: {createError}
                    </p>
                  )}
                  <DialogFooter className="gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={createMutation.isPending}
                      onClick={() => {
                        if (!createMutation.isPending) setAddOpen(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button type="submit">
                      {createMutation.isPending ? "Adding user…" : "Save user"}
                    </Button>
                  </DialogFooter>
                </fieldset>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-5"
          aria-label="Account and profile totals"
        >
          {[
            [
              "Signed-in accounts",
              usersQuery.isLoading || usersQuery.error
                ? "—"
                : (users?.length ?? 0),
            ],
            [
              "Admin accounts",
              usersQuery.isLoading || usersQuery.error ? "—" : adminCount,
            ],
            [
              "User accounts",
              usersQuery.isLoading || usersQuery.error ? "—" : userCount,
            ],
            [
              "Pending access",
              pendingQuery.isLoading || pendingQuery.error
                ? "—"
                : (preAuths?.length ?? 0),
            ],
            [
              "Active handler profiles",
              handlersQuery.isLoading || handlersQuery.error
                ? "—"
                : activeHandlers.length,
            ],
          ].map(([label, count]) => (
            <Card key={label}>
              <CardContent className="p-3">
                <div className="text-xl font-bold">{count}</div>
                <div className="text-xs text-muted-foreground">{label}</div>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
          <strong className="text-foreground">
            Pending until first sign-in:
          </strong>{" "}
          Add user saves their name, work email and access role, with an
          optional handler profile. Pending access becomes a signed-in account
          only after their first actual SSO login. It does not send an
          invitation or create a sign-in identity.
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Users
                className="h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              Signed-in accounts ({users?.length ?? 0})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {usersQuery.isLoading ? (
              <div
                role="status"
                className="p-8 text-center text-sm text-muted-foreground"
              >
                Loading signed-in accounts…
              </div>
            ) : usersQuery.error ? (
              <p role="alert" className="p-4 text-sm">
                Could not load accounts: {usersQuery.error.message}
              </p>
            ) : !users?.length ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                No signed-in accounts yet. Check pending access below.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <caption className="sr-only">
                    Accounts that have completed SSO sign-in
                  </caption>
                  <thead>
                    <tr className="border-b bg-muted text-muted-foreground">
                      {[
                        "Name",
                        "Work email",
                        "Access role",
                        "Handler profile",
                        "Last sign-in",
                        "Actions",
                      ].map(heading => (
                        <th
                          key={heading}
                          scope="col"
                          className="px-4 py-2.5 text-left text-xs font-medium"
                        >
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {users.map(user => {
                      const isSelf = user.id === currentUser.id;
                      const linkedHandler = handlersList?.find(
                        handler => handler.id === user.handlerProfileId
                      );
                      const identity = user.name ?? user.email ?? "this user";
                      return (
                        <tr
                          key={user.id}
                          className={
                            isSelf ? "bg-muted/50" : "hover:bg-muted/30"
                          }
                        >
                          <td className="px-4 py-3">
                            <span className="font-medium">
                              {user.name ?? "—"}
                            </span>
                            {isSelf && (
                              <Badge variant="secondary" className="ml-2">
                                You
                              </Badge>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            {user.email ?? "—"}
                          </td>
                          <td className="px-4 py-3">
                            <select
                              aria-label={`Access role for ${identity}`}
                              className={`${selectClass} min-w-24`}
                              value={user.role}
                              disabled={updateRoleMutation.isPending}
                              onChange={event => {
                                if (!canManage || updateRoleMutation.isPending)
                                  return;
                                const nextRole = event.target
                                  .value as AccessRole;
                                if (isSelf && nextRole !== "admin") {
                                  toast.error("You cannot demote yourself");
                                  return;
                                }
                                updateRoleMutation.mutate({
                                  userId: user.id,
                                  role: nextRole,
                                });
                              }}
                            >
                              <option value="admin">Admin</option>
                              <option value="user">User</option>
                            </select>
                          </td>
                          <td className="px-4 py-3">
                            <select
                              aria-label={`Handler profile for ${identity}`}
                              className={`${selectClass} min-w-44`}
                              value={
                                user.handlerProfileId?.toString() ?? "none"
                              }
                              disabled={
                                linkToHandlerMutation.isPending ||
                                handlersQuery.isLoading ||
                                !!handlersQuery.error
                              }
                              onChange={event => {
                                if (
                                  !canManage ||
                                  linkToHandlerMutation.isPending
                                )
                                  return;
                                linkToHandlerMutation.mutate({
                                  userId: user.id,
                                  handlerProfileId:
                                    event.target.value === "none"
                                      ? null
                                      : Number(event.target.value),
                                });
                              }}
                            >
                              <option value="none">Not linked</option>
                              {linkedHandler && !linkedHandler.active && (
                                <option value={linkedHandler.id} disabled>
                                  {linkedHandler.name} (inactive)
                                </option>
                              )}
                              {activeHandlers.map(handler => (
                                <option key={handler.id} value={handler.id}>
                                  {handler.name}
                                  {handler.extension
                                    ? ` · Ext ${handler.extension}`
                                    : ""}
                                </option>
                              ))}
                            </select>
                            {linkedHandler && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                {linkedHandler.role || "Team not set"}
                                {linkedHandler.extension
                                  ? ` · Extension ${linkedHandler.extension}`
                                  : ""}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <LogIn className="h-3 w-3" aria-hidden="true" />
                              {user.lastSignedIn
                                ? format(
                                    new Date(user.lastSignedIn),
                                    "MMM d, yyyy, h:mm a"
                                  )
                                : "Not recorded"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {!isSelf && (
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`Remove ${identity}`}
                                    disabled={removeMutation.isPending}
                                    className="text-muted-foreground hover:text-destructive"
                                  >
                                    <Trash2
                                      className="h-4 w-4"
                                      aria-hidden="true"
                                    />
                                  </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>
                                      Remove {identity}?
                                    </AlertDialogTitle>
                                    <AlertDialogDescription>
                                      This removes their current portal account.
                                      It does not disable their work SSO
                                      identity or delete a handler profile. SSO
                                      sign-in access rules still apply.
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel>
                                      Cancel
                                    </AlertDialogCancel>
                                    <AlertDialogAction
                                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                      disabled={removeMutation.isPending}
                                      onClick={() => {
                                        if (
                                          canManage &&
                                          !removeMutation.isPending
                                        )
                                          removeMutation.mutate({
                                            userId: user.id,
                                          });
                                      }}
                                    >
                                      Remove
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {handlersQuery.error && (
              <p role="alert" className="p-4 text-sm">
                Handler profiles could not be loaded. Linking is unavailable:{" "}
                {handlersQuery.error.message}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Mail
                className="h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              Pending access ({preAuths?.length ?? 0})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              These people are awaiting their first SSO sign-in with the
              matching work email. They do not have a signed-in account yet.
            </p>
            {pendingQuery.isLoading ? (
              <p role="status" className="text-sm text-muted-foreground">
                Loading pending access…
              </p>
            ) : pendingQuery.error ? (
              <p role="alert" className="text-sm">
                Could not load pending access: {pendingQuery.error.message}
              </p>
            ) : !preAuths?.length ? (
              <p className="text-sm text-muted-foreground">
                No pending access. Use Add user to prepare a new account.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {preAuths.map(pending => {
                  // Optional rollout fields: older responses still resolve via the handler directory.
                  const details = pending as typeof pending & {
                    name?: string | null;
                    handlerRole?: string | null;
                    extension?: string | null;
                  };
                  const handler = handlersList?.find(
                    item => item.id === pending.handlerProfileId
                  );
                  const pendingName = details.name || handler?.name;
                  const team = details.handlerRole || handler?.role;
                  const pendingExtension =
                    details.extension || handler?.extension;
                  return (
                    <li
                      key={pending.id}
                      className="flex items-start justify-between gap-3 p-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="break-words font-medium">
                            {pendingName || "Name not recorded"}
                          </span>
                          <Badge variant="outline">
                            {pending.role === "admin" ? "Admin" : "User"}
                          </Badge>
                        </div>
                        <p className="break-all text-sm text-muted-foreground">
                          {pending.email}
                        </p>
                        <p className="flex items-center gap-1 text-xs font-medium">
                          <Clock
                            className="h-3 w-3 shrink-0"
                            aria-hidden="true"
                          />
                          Awaiting first SSO sign-in
                        </p>
                        {pending.handlerProfileId ||
                        team ||
                        pendingExtension ? (
                          <p className="text-xs text-muted-foreground">
                            Handler profile{team ? ` · ${team}` : ""}
                            {pendingExtension
                              ? ` · Extension ${pendingExtension}`
                              : ""}
                          </p>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            No handler profile linked
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground">
                          Added{" "}
                          {format(new Date(pending.createdAt), "MMM d, yyyy")}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove pending access for ${pending.email}`}
                        className="shrink-0 text-muted-foreground hover:text-destructive"
                        disabled={removePreAuthMutation.isPending}
                        onClick={() => {
                          if (canManage && !removePreAuthMutation.isPending)
                            removePreAuthMutation.mutate({ id: pending.id });
                        }}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            <details className="rounded-md border border-border p-3">
              <summary className="cursor-pointer rounded text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Advanced: email-only access
              </summary>
              <p className="mt-3 text-xs text-muted-foreground">
                Save an access role without a name or new handler profile. The
                person still needs to complete their first work SSO sign-in; no
                invitation is sent.
              </p>
              <form
                aria-label="Email-only pending access"
                className="mt-3"
                onSubmit={event => {
                  event.preventDefault();
                  if (
                    !canManage ||
                    addPreAuthMutation.isPending ||
                    !event.currentTarget.reportValidity()
                  )
                    return;
                  setPreAuthError(null);
                  addPreAuthMutation.mutate({
                    email: newPreAuthEmail.trim().toLowerCase(),
                    role: newPreAuthRole,
                  });
                }}
              >
                <fieldset
                  disabled={addPreAuthMutation.isPending}
                  className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_9rem_auto]"
                >
                  <div className="space-y-1.5">
                    <label htmlFor="pending-email" className={labelClass}>
                      Work email
                    </label>
                    <Input
                      id="pending-email"
                      type="email"
                      autoComplete="email"
                      required
                      maxLength={320}
                      value={newPreAuthEmail}
                      onChange={event => setNewPreAuthEmail(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="pending-role" className={labelClass}>
                      Access role
                    </label>
                    <select
                      id="pending-role"
                      className={selectClass}
                      value={newPreAuthRole}
                      onChange={event =>
                        setNewPreAuthRole(event.target.value as AccessRole)
                      }
                    >
                      <option value="user">User</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                  <Button type="submit">
                    {addPreAuthMutation.isPending
                      ? "Saving…"
                      : "Save pending access"}
                  </Button>
                </fieldset>
                {preAuthError && (
                  <p role="alert" className="mt-3 text-sm">
                    Could not save pending access: {preAuthError}
                  </p>
                )}
              </form>
            </details>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card>
            <CardContent className="p-4">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Admin access
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Full portal access: manage users and roles, all handler queues
                and metrics, QA scorecards, IVR setup and webhook configuration.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <User className="h-4 w-4" aria-hidden="true" />
                User access
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Access to My Dashboard, personal queue, assigned intake records,
                call history, QA scores and the softphone when available. No
                admin-only pages. A linked handler profile supplies personal
                call data.
              </p>
            </CardContent>
          </Card>
        </div>
        <Card>
          <CardContent className="p-4">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Link2 className="h-4 w-4" aria-hidden="true" />
              About handler profile links
            </h2>
            <p className="text-xs leading-relaxed text-muted-foreground">
              A portal account and a handler profile are different records. Link
              a signed-in account to the correct profile so call metrics, intake
              records and QA scores appear on its dashboard. New users can
              receive a handler profile when added; the saved link is applied on
              their first matching SSO sign-in. Use the Handler profile dropdown
              to correct or remove a link later.
            </p>
          </CardContent>
        </Card>
      </div>
    </WhipLayout>
  );
}
