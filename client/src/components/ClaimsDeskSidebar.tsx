import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useSearch } from "wouter";
import {
  BarChart3,
  BookOpen,
  Calculator,
  ChevronDown,
  Clock3,
  ExternalLink,
  FileText,
  GraduationCap,
  Home,
  Inbox,
  Phone,
  Search,
} from "lucide-react";
import { useSoftphone } from "@/contexts/SoftphoneContext";
import DocumentWorkspaceNavigation from "@/components/DocumentWorkspaceNavigation";
import ClaimsDeskCallbackBadge from "@/components/ClaimsDeskCallbackBadge";
import ReferenceResourceNavigation, { ReferenceNavigationVisibility } from "@/components/ReferenceResourceNavigation";
import { referenceLinkActive, referenceNavigationLinks } from "@/lib/referenceNavigation";
import {
  CLAIMS_PULSE_URL,
  claimsDeskGroups,
  intakeSearchPath,
  navItemActive,
  softphoneStatus,
  type ClaimsDeskNavItem,
} from "@shared/claimsDeskNavigation";

const icons: Record<ClaimsDeskNavItem["icon"], typeof Home> = {
  home: Home,
  intake: Inbox,
  performance: BarChart3,
  document: FileText,
  reference: BookOpen,
  training: GraduationCap,
  calculator: Calculator,
};
const focusClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1330]";

const railCount = (count: number) => count > 99 ? "99+" : String(count);

/** A native disclosure, not a menu: Tab follows the ordinary inline links. */
function SidebarDisclosure({
  item,
  active,
  routeKey,
  children,
  compact = false,
  onExpand,
}: {
  item: ClaimsDeskNavItem;
  active: boolean;
  routeKey: string;
  children: ReactNode;
  compact?: boolean;
  onExpand?: () => void;
}) {
  const id = useId();
  const triggerId = `${id}-trigger`;
  const childrenId = `${id}-children`;
  const groupRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const childrenRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const references = item.icon === "reference";
  const Icon = icons[item.icon];

  const close = () => {
    // Never leave keyboard focus inside a subtree that is becoming hidden.
    if (childrenRef.current?.contains(document.activeElement))
      triggerRef.current?.focus();
    setOpen(false);
  };

  useEffect(() => {
    if (childrenRef.current?.contains(document.activeElement))
      triggerRef.current?.focus();
    setOpen(false);
  }, [routeKey]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      // Collapsing the shell hides children without forgetting the open group.
      if (event.target instanceof Element && event.target.closest("[data-sidebar-toggle]")) return;
      if (
        event.target instanceof Node &&
        !groupRef.current?.contains(event.target)
      )
        close();
    };
    // Wait for the completed click: closing an in-flow group at pointerdown
    // can move a tapped sibling before pointerup and swallow its native click.
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [open]);

  useEffect(() => {
    if (compact && childrenRef.current?.contains(document.activeElement))
      triggerRef.current?.focus();
  }, [compact]);

  return (
    <div
      ref={groupRef}
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          close();
          triggerRef.current?.focus();
        }
      }}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-expanded={open && !compact}
        aria-controls={childrenId}
        aria-current={active ? "location" : undefined}
        title={compact ? item.label : undefined}
        onClick={() => {
          if (compact) {
            onExpand?.();
            setOpen(true);
          } else if (open) close();
          else setOpen(true);
        }}
        className={`flex min-h-11 min-w-11 w-full items-center rounded-xl py-2 text-left text-sm font-medium ${compact ? "justify-center px-0" : "gap-3 px-3"} ${focusClass} ${active ? "bg-white/15 text-white" : "text-slate-200 hover:bg-white/10 hover:text-white"}`}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className={compact ? "sr-only" : "flex-1"}>{item.label}</span>
        <ChevronDown
          className={compact ? "sr-only" : `h-4 w-4 shrink-0 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      <div
        ref={childrenRef}
        id={childrenId}
        hidden={!open || compact}
        aria-labelledby={triggerId}
        className="ml-5 space-y-1 border-l border-white/15 pl-3 pt-1"
      >
        {references ? <ReferenceNavigationVisibility.Provider value={open && !compact}>{children}</ReferenceNavigationVisibility.Provider> : children}
      </div>
    </div>
  );
}

function documentWorkspaceActive(location: string) {
  return [
    "/doc-generator",
    "/kb/klutch-policy-documents",
    "/kb/acord-coi",
    "/kb/metrocars-coi",
    "/kb/metrocars-coi-original",
  ].some(href => navItemActive(location, href, ""));
}

export default function ClaimsDeskSidebar({
  admin,
  isImpersonating,
  location,
  navigate,
  onNavigate,
  intakeCount,
  countLoading,
  overdueCount = null,
  overdueLoading = false,
  compact = false,
  onExpand,
}: {
  admin: boolean;
  isImpersonating: boolean;
  location: string;
  navigate: (path: string) => void;
  onNavigate: () => void;
  intakeCount: number | null;
  countLoading: boolean;
  overdueCount?: number | null;
  overdueLoading?: boolean;
  compact?: boolean;
  onExpand?: () => void;
}) {
  const [search, setSearch] = useState("");
  const searchId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearchOnExpand = useRef(false);
  useEffect(() => {
    if (!compact && focusSearchOnExpand.current) {
      searchRef.current?.focus();
      focusSearchOnExpand.current = false;
    }
  }, [compact]);
  const routeSearch = useSearch();
  const routeKey = `${location.split("?")[0]}?${routeSearch || location.split("?")[1] || ""}`;
  const { sdkReady, sdkError, callState } = useSoftphone();
  const status = softphoneStatus({ sdkReady, sdkError, callState });
  const knownOverdue = overdueCount !== null && Number.isSafeInteger(overdueCount) && overdueCount >= 0;
  const overdueLabel = knownOverdue ? `${overdueCount.toLocaleString()} overdue callbacks` : overdueLoading ? "Loading overdue callbacks" : "Overdue callback count unavailable";
  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    navigate(intakeSearchPath(search));
    onNavigate();
  };

  return (
    <div className="space-y-3">
      <form
        onSubmit={submitSearch}
        role="search"
        aria-label="Search claims or callers"
      >
        <label htmlFor={searchId} className="sr-only">
          Search claims or callers
        </label>
        {compact && (
          <button
            type="button"
            aria-label="Expand navigation and search claims or callers"
            title="Search claims or callers"
            aria-controls={searchId}
            className={`flex min-h-11 min-w-11 w-full items-center justify-center rounded-xl border border-white/25 bg-white/5 text-slate-200 hover:bg-white/10 ${focusClass}`}
            onClick={() => {
              focusSearchOnExpand.current = true;
              onExpand?.();
            }}
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <div hidden={compact} className={`${compact ? "hidden" : "flex"} items-center gap-2 rounded-xl border border-white/25 bg-white/5 px-3 focus-within:ring-2 focus-within:ring-white`}>
          <Search
            className="h-4 w-4 shrink-0 text-slate-300"
            aria-hidden="true"
          />
          <input
            ref={searchRef}
            id={searchId}
            type="search"
            placeholder="Search claims or callers"
            value={search}
            onChange={event => setSearch(event.target.value)}
            className="h-11 min-w-0 w-full bg-transparent text-[12px] text-white placeholder:text-slate-300 focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Search"
            className={`min-h-11 min-w-11 rounded p-1 text-slate-200 hover:bg-white/10 ${focusClass}`}
          >
            <span aria-hidden="true">↵</span>
          </button>
        </div>
      </form>

      <div className="space-y-3">
        <a
          href={CLAIMS_PULSE_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onNavigate}
          title="Claims Pulse — dashboards and reports (opens in a new tab)"
          className={`flex min-w-11 w-full items-center rounded-xl bg-gradient-to-r from-indigo-700 to-fuchsia-800 text-white hover:from-indigo-600 hover:to-fuchsia-700 ${compact ? "min-h-11 justify-center p-0" : "min-h-16 gap-3 px-4 py-3"} ${focusClass}`}
        >
          <BarChart3 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className={compact ? "sr-only" : "min-w-0 flex-1"}>
            <span className={compact ? "sr-only" : "block text-sm font-medium"}>Claims Pulse</span>
            <span className={compact ? "sr-only" : "block text-xs text-white"}>
              Dashboards and reports
            </span>
          </span>
          <ExternalLink className={compact ? "hidden" : "h-4 w-4 shrink-0"} aria-hidden="true" />
          <span className="sr-only">Opens in a new tab</span>
        </a>
        <Link
          href="/softphone"
          onClick={onNavigate}
          aria-label={`Softphone — ${status.label}`}
          title={`Softphone — ${status.label}`}
          aria-current={
            navItemActive(location, "/softphone") ? "page" : undefined
          }
          className={`relative flex min-h-12 min-w-11 w-full items-center rounded-xl border border-teal-400/40 bg-gradient-to-r from-teal-800 to-indigo-800 py-2 text-white hover:from-teal-700 hover:to-indigo-700 ${compact ? "justify-center px-0" : "justify-between gap-2 px-3"} ${focusClass}`}
        >
          <span className="flex items-center gap-2">
            <span className="rounded-lg bg-white/10 p-1.5">
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
            </span>
            <span className={compact ? "sr-only" : "text-sm font-medium"}>Softphone</span>
          </span>
          <span
            role="status"
            aria-live="polite"
            className={compact ? "absolute right-1.5 top-1.5" : "flex items-center gap-1.5 text-[11px] font-medium"}
          >
            <span
              aria-hidden="true"
              className={`block h-2 w-2 shrink-0 rounded-full ${status.tone === "ready" ? "bg-green-300" : status.tone === "busy" ? "bg-amber-200" : "bg-slate-200"}`}
            />
            <span className={compact ? "sr-only" : undefined}>{status.label}</span>
          </span>
        </Link>
        {compact ? (
          <Link href="/?callbacks=1" onClick={onNavigate} aria-label={overdueLabel} title={`${overdueLabel} — open the full callback queue`}
            className={`relative flex min-h-11 min-w-11 w-full items-center justify-center rounded-xl border text-white ${knownOverdue && overdueCount > 0 ? "border-red-300/50 bg-red-950/60 hover:bg-red-900/60" : "border-white/25 bg-white/5 hover:bg-white/10"} ${focusClass}`}>
            <Clock3 className="h-4 w-4" aria-hidden="true" />
            <span aria-hidden="true" className="absolute right-0 top-0 max-w-full rounded-md bg-black/60 px-1 text-[9px] leading-3 tabular-nums">
              {knownOverdue ? railCount(overdueCount) : overdueLoading ? "…" : "—"}
            </span>
            <span className="sr-only">{overdueLabel}</span>
          </Link>
        ) : <ClaimsDeskCallbackBadge count={overdueCount} loading={overdueLoading} onNavigate={onNavigate} />}
      </div>

      <nav aria-label="Claims Desk navigation" className="space-y-3">
        {claimsDeskGroups(admin, isImpersonating).map(group => (
          <section key={group.label} aria-label={group.label}>
            <h2 className={compact ? "sr-only" : "mb-1 px-3 text-[10px] font-medium tracking-[0.16em] text-slate-300"}>
              {group.label}
            </h2>
            <div className="space-y-1">
              {group.items.map(item => {
                const Icon = icons[item.icon];
                if (item.children) {
                  const documents = item.href === "/doc-generator";
                  const references = item.icon === "reference";
                  const referenceActive = references && ["Liability & recovery", "Knowledge & policies"].some(group =>
                    referenceNavigationLinks(group as "Liability & recovery" | "Knowledge & policies", admin, isImpersonating).some(link => referenceLinkActive(location, link.href, routeSearch))
                  );
                  const categories = new URLSearchParams(routeSearch).getAll("category");
                  const hubActive = references && navItemActive(location, item.href, "") &&
                    !(categories.length === 1 && categories[0] === "Featured calculators");
                  const active = documents
                    ? documentWorkspaceActive(location)
                    : referenceActive || item.children.some(
                        child =>
                          !child.external &&
                          navItemActive(location, child.href, routeSearch)
                      ) ||
                      (item.icon === "calculator" &&
                        navItemActive(location, item.href, routeSearch)) ||
                      hubActive;
                  return (
                    <SidebarDisclosure
                      key={item.href}
                      item={item}
                      active={active}
                      routeKey={routeKey}
                      compact={compact}
                      onExpand={onExpand}
                    >
                      <ul className="space-y-1">
                        {item.children.filter(child => !references || !["Liability & recovery", "Knowledge & policies"].includes(child.label)).map(child => {
                          const childActive =
                            !child.external &&
                            navItemActive(location, child.href, routeSearch);
                          const linkProps = {
                            href: child.href,
                            onClick: onNavigate,
                            "aria-current": childActive
                              ? ("page" as const)
                              : undefined,
                            className: `flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm ${focusClass} ${childActive ? "bg-white/15 font-medium text-white" : "text-slate-200 hover:bg-white/10 hover:text-white"}`,
                          };
                          return (
                            <li key={child.href}>
                              {child.external ? (
                                <a
                                  {...linkProps}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <span className="flex-1">{child.label}</span>
                                  <ExternalLink
                                    className="h-3.5 w-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="sr-only">
                                    Opens in a new tab
                                  </span>
                                </a>
                              ) : (
                                <Link {...linkProps}>{child.label}</Link>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                      {references && <ReferenceResourceNavigation admin={admin} isImpersonating={isImpersonating} sidebar onNavigate={onNavigate} />}
                      {documents && (
                        <div className="py-2">
                          <DocumentWorkspaceNavigation
                            sidebar
                            onNavigate={onNavigate}
                          />
                        </div>
                      )}
                    </SidebarDisclosure>
                  );
                }
                const active = navItemActive(location, item.href);
                return (
                  <div key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      title={compact ? item.label : undefined}
                      className={`relative flex min-h-11 min-w-11 items-center rounded-xl py-2 text-sm font-medium ${compact ? "justify-center px-0" : "gap-3 px-3"} ${focusClass} ${active ? "bg-white/15 text-white" : "text-slate-200 hover:bg-white/10 hover:text-white"}`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className={compact ? "sr-only" : "flex-1"}>{item.label}</span>
                      {item.icon === "intake" && (
                        <span
                          title={
                            intakeCount === null
                              ? countLoading
                                ? "Loading records to return"
                                : "Exact records-to-return count unavailable"
                              : `${intakeCount} records to return`
                          }
                          aria-label={
                            intakeCount === null
                              ? countLoading
                                ? "Loading records to return"
                                : "Records to return count unavailable"
                              : `${intakeCount} records to return`
                          }
                          className={compact ? "absolute right-0 top-0 max-w-full rounded-md bg-white/15 px-1 text-center text-[9px] leading-3 tabular-nums" : "min-w-6 rounded-md bg-white/15 px-1.5 py-0.5 text-center text-xs tabular-nums"}
                        >
                          {intakeCount === null
                            ? countLoading
                              ? "…"
                              : "—"
                            : compact ? railCount(intakeCount) : intakeCount.toLocaleString()}
                        </span>
                      )}
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </nav>
    </div>
  );
}
