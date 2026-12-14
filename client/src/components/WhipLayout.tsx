import { Link, useLocation } from "wouter";
import { useEffect, useMemo, useRef, useState } from "react";
import OnboardingModal from "@/components/OnboardingModal";
import ClaimsDeskSidebar from "@/components/ClaimsDeskSidebar";
import AskClaimsDesk from "@/components/AskClaimsDesk";
import ClaimsDeskCallbackBadge from "@/components/ClaimsDeskCallbackBadge";
import { useCallbackPriority } from "@/hooks/useCallbackPriority";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Contrast,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  SlidersHorizontal,
  Sun,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { useTheme, type Theme } from "@/contexts/ThemeContext";
import {
  userInitials,
} from "@shared/claimsDeskNavigation";

const sidebarFocus =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1330]";

export default function WhipLayout({
  children,
  intakeToReturn,
}: {
  children: React.ReactNode;
  /** Canonical snapshot count, when available; no recomputation. */ intakeToReturn?: number;
}) {
  const [location, navigate] = useLocation();
  const { user, loading, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const showOnboarding =
    !!user && !user.onboardingSeenAt && !onboardingDismissed;
  const { impersonating, setImpersonating, isImpersonating } =
    useImpersonation();
  const { theme, setTheme } = useTheme();
  const asideRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const isAdmin = user?.role === "admin";
  const callbackPriority = useCallbackPriority();
  const overdueCount = callbackPriority.data?.overdue ?? null;

  // One read-only directory query supports real identity, count scoping and the
  // existing admin preview selector; it does not perform any Aircall operation.
  const { data: handlersList, isSuccess: directoryReady } =
    trpc.handlers.list.useQuery(undefined, { enabled: !!user });
  const ownHandler = handlersList?.find(
    handler => handler.id === user?.handlerProfileId
  );
  const effectiveHandlerName = isImpersonating
    ? impersonating?.name
    : isAdmin
      ? undefined
      : (ownHandler?.name ?? user?.name ?? undefined);
  const countScopeReady =
    !!user &&
    ((isAdmin && !isImpersonating) ||
      (isImpersonating && !!impersonating?.name) ||
      (directoryReady && !!effectiveHandlerName));
  const countInput = useMemo(
    () => ({ ...(impersonating?.id ? { handlerId: impersonating.id } : {}) }),
    [impersonating?.id]
  );
  const {
    data: intakeData,
    isLoading: countLoading,
    isError: countError,
  } = trpc.claimsDesk.intakeToReturnCount.useQuery(countInput, {
    enabled: countScopeReady && intakeToReturn === undefined,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
  const intakeCount =
    intakeToReturn !== undefined
      ? Number.isSafeInteger(intakeToReturn) && intakeToReturn >= 0
        ? intakeToReturn
        : null
      : countScopeReady && !countError
        ? intakeData?.intakeToReturn ?? null
        : null;

  // Mobile drawer stays keyboard usable without remounting the persistent SDK.
  useEffect(() => {
    if (
      !mobileOpen ||
      !asideRef.current ||
      window.matchMedia("(min-width: 1024px)").matches
    )
      return;
    const sidebar = asideRef.current;
    const focusable = () =>
      Array.from(
        sidebar.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input, [role="combobox"], [tabindex="0"]'
        )
      ).filter(element => !element.closest("[hidden]"));
    focusable()[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        menuRef.current?.focus();
      }
      if (event.key !== "Tab") return;
      // Radix menus portal outside the sidebar and manage their own focus.
      if (!sidebar.contains(document.activeElement)) return;
      const elements = focusable();
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  if (loading)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="animate-pulse text-sm text-muted-foreground">
          Loading...
        </div>
      </div>
    );

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-primary gap-6 p-4">
        <div className="flex flex-col items-center gap-2 mb-2">
          <img
            src="/manus-storage/whip_logo_5e114d45.webp"
            alt="Whip"
            className="h-14 w-auto object-contain"
          />
          <h1 className="text-2xl font-semibold text-white">Claims Desk</h1>
          <p className="text-white/60 text-sm">
            AI-powered call intake &amp; claims knowledge base
          </p>
        </div>
        <div className="bg-background rounded-xl shadow-2xl p-8 w-full max-w-sm flex flex-col items-center gap-4">
          <div className="text-foreground font-bold text-lg">
            Sign in to continue
          </div>
          <p className="text-muted-foreground text-sm text-center">
            Use your Whip Google account to sign in.
          </p>
          <Button
            className="w-full bg-[#ff6221] hover:bg-[#e5541a] text-white font-semibold gap-2"
            onClick={() => {
              window.location.href = getLoginUrl();
            }}
          >
            Sign in with Google
          </Button>
        </div>
      </div>
    );
  }

  const displayName = user.name || ownHandler?.name || user.email || "User";
  const displayRole = isAdmin ? "Admin" : ownHandler?.role || "Handler";

  return (
    <div
      // Keep all route overflow in main/sidebar, never below the viewport shell.
      className="h-screen supports-[height:100dvh]:h-dvh overflow-hidden flex bg-background text-foreground"
      style={theme === "light" ? { backgroundColor: "#eef1f8" } : undefined}
    >
      <a
        href="#claims-desk-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded focus:bg-background focus:p-3 focus:text-foreground"
      >
        Skip to content
      </a>
      {showOnboarding && (
        <OnboardingModal onDismiss={() => setOnboardingDismissed(true)} />
      )}
      <aside
        id="claims-desk-sidebar"
        ref={asideRef}
        aria-label="Claims Desk sidebar"
        style={{
          backgroundColor: theme === "high-contrast" ? "#000000" : "#0e1330",
        }}
        className={`fixed inset-y-0 left-0 z-50 w-64 shrink-0 text-white flex flex-col overflow-hidden motion-safe:transition-transform motion-safe:duration-200 ${mobileOpen ? "visible translate-x-0" : "invisible -translate-x-full"} lg:visible lg:translate-x-0 lg:static lg:flex`}
      >
        <div className="flex items-center gap-3 border-b border-white/15 px-4 py-5">
          <img
            src="/manus-storage/whip_logo_5e114d45.webp"
            alt="Whip"
            className="h-9 w-auto shrink-0 object-contain"
          />
          <span
            className="text-base font-semibold text-white"
            style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            Claims Desk
          </span>
          <button
            type="button"
            aria-label="Close navigation"
            className={`ml-auto rounded p-1 text-slate-200 hover:text-white lg:hidden ${sidebarFocus}`}
            onClick={() => {
              setMobileOpen(false);
              menuRef.current?.focus();
            }}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="shrink-0 px-3 pt-3">
          <AskClaimsDesk
            triggerClassName="border-white/25 bg-white/5 text-white hover:bg-white/10 hover:text-white focus-visible:ring-white"
            onOpen={() => setMobileOpen(false)}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 pb-8">
          <ClaimsDeskSidebar
            admin={isAdmin}
            isImpersonating={isImpersonating}
            location={location}
            navigate={navigate}
            onNavigate={() => setMobileOpen(false)}
            intakeCount={intakeCount}
            countLoading={countLoading || !countScopeReady}
            overdueCount={overdueCount}
            overdueLoading={callbackPriority.loading}
          />
        </div>
        <div className="max-h-[45vh] shrink-0 space-y-3 overflow-y-auto border-t border-white/15 px-4 py-4">
          {isAdmin && (
            <div>
              <label
                htmlFor="claims-desk-preview"
                className="mb-2 flex items-center gap-2 text-[10px] font-medium uppercase tracking-wider text-slate-300"
              >
                <UserCog className="h-3.5 w-3.5" aria-hidden="true" />
                Viewing as
              </label>
              <Select
                value={impersonating ? String(impersonating.id) : "admin"}
                onValueChange={value => {
                  if (value === "admin") setImpersonating(null);
                  else {
                    const handler = handlersList?.find(
                      item => String(item.id) === value
                    );
                    if (handler) {
                      setImpersonating({
                        id: handler.id,
                        name: handler.name,
                        email: handler.email ?? "",
                      });
                      navigate("/my-dashboard");
                    }
                  }
                }}
              >
                <SelectTrigger
                  id="claims-desk-preview"
                  aria-label="Viewing as"
                  className="h-9 w-full border-white/30 bg-white/5 text-sm text-white focus:ring-white"
                >
                  <SelectValue placeholder="Admin View" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">
                    <span className="flex items-center gap-2">
                      <LayoutDashboard className="h-3.5 w-3.5" />
                      Admin View
                    </span>
                  </SelectItem>
                  {handlersList?.map(handler => (
                    <SelectItem key={handler.id} value={String(handler.id)}>
                      <span className="flex items-center gap-2">
                        <Users className="h-3.5 w-3.5" />
                        {handler.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {isImpersonating && (
                <div className="mt-2 space-y-1 text-xs text-amber-200">
                  <p>Handler view active: {impersonating?.name}</p>
                  <button
                    type="button"
                    className={`min-h-8 rounded px-1 text-left underline underline-offset-4 ${sidebarFocus}`}
                    onClick={() => {
                      setImpersonating(null);
                      setMobileOpen(false);
                    }}
                  >
                    Exit Handler View
                  </button>
                </div>
              )}
            </div>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Account menu for ${displayName}, ${displayRole}`}
                className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-1 py-1 text-left hover:bg-white/10 ${sidebarFocus}`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-200/15 text-xs font-medium text-indigo-100">
                  {userInitials(displayName)}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className="block truncate text-sm font-medium text-white"
                    title={displayName}
                  >
                    {displayName}
                  </span>
                  <span className="block truncate text-xs text-slate-300">
                    {displayRole}
                  </span>
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-52">
              {isAdmin && (
                <>
                  <DropdownMenuItem asChild>
                    <Link
                      href="/users"
                      className="flex cursor-pointer items-center gap-2"
                    >
                      <UserCog className="h-4 w-4" />
                      User Management
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link
                      href="/settings"
                      className="flex cursor-pointer items-center gap-2"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      Settings
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem
                className="cursor-pointer text-destructive focus:text-destructive"
                onClick={() =>
                  logout().then(() => {
                    window.location.href = "/";
                  })
                }
              >
                <LogOut className="mr-2 h-4 w-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="Appearance"
          >
            {[
              { value: "light" as Theme, icon: Sun, label: "Light" },
              { value: "dark" as Theme, icon: Moon, label: "Dark" },
              { value: "high-contrast" as Theme, icon: Contrast, label: "HC" },
            ].map(({ value, icon: Icon, label }) => (
              <button
                key={value}
                type="button"
                title={
                  value === "high-contrast"
                    ? "High Contrast mode"
                    : `${label} mode`
                }
                aria-label={
                  value === "high-contrast"
                    ? "High Contrast mode"
                    : `${label} mode`
                }
                aria-pressed={theme === value}
                onClick={() => setTheme(value)}
                className={`flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg text-xs font-medium ${sidebarFocus} ${theme === value ? "bg-white/20 text-white" : "text-slate-300 hover:bg-white/10 hover:text-white"}`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation overlay"
          tabIndex={-1}
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => {
            setMobileOpen(false);
            menuRef.current?.focus();
          }}
        />
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex shrink-0 flex-wrap items-center gap-2 border-b bg-background px-3 py-2 lg:hidden">
          <button
            ref={menuRef}
            type="button"
            aria-label="Open navigation"
            aria-controls="claims-desk-sidebar"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
            className="rounded p-1 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="flex items-center gap-2">
            <img
              src="/manus-storage/whip_logo_5e114d45.webp"
              alt="Whip"
              className="h-7 w-auto object-contain"
            />
            <span className="text-sm font-semibold text-foreground">
              Claims Desk
            </span>
          </div>
          <AskClaimsDesk compact triggerClassName="ml-auto w-auto shrink-0 justify-center px-3" />
          <ClaimsDeskCallbackBadge compact count={overdueCount} loading={callbackPriority.loading} />
          {isAdmin && isImpersonating && (
            <span className="w-full rounded-md bg-amber-100 px-2 py-1 text-xs text-amber-900">
              Viewing as {impersonating!.name}
            </span>
          )}
        </header>
        <main
          id="claims-desk-content"
          tabIndex={-1}
          className="relative min-h-0 flex-1 overflow-y-auto"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
