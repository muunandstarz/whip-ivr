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

/** A native disclosure, not a menu: Tab follows the ordinary inline links. */
function SidebarDisclosure({
  item,
  active,
  routeKey,
  children,
}: {
  item: ClaimsDeskNavItem;
  active: boolean;
  routeKey: string;
  children: ReactNode;
}) {
  const id = useId();
  const triggerId = `${id}-trigger`;
  const childrenId = `${id}-children`;
  const groupRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const childrenRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);
  const hover = item.icon === "reference";
  const Icon = icons[item.icon];

  const close = () => {
    // Never leave keyboard focus inside a subtree that is becoming hidden.
    if (childrenRef.current?.contains(document.activeElement))
      triggerRef.current?.focus();
    pinned.current = false;
    setOpen(false);
  };

  useEffect(() => {
    if (childrenRef.current?.contains(document.activeElement))
      triggerRef.current?.focus();
    pinned.current = false;
    setOpen(false);
  }, [routeKey]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !groupRef.current?.contains(event.target)
      )
        close();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return (
    <div
      ref={groupRef}
      onPointerOver={event => {
        if (hover && event.pointerType === "mouse" && window.matchMedia("(hover: hover) and (pointer: fine)").matches) setOpen(true);
      }}
      onPointerLeave={() => { if (hover && !pinned.current && !groupRef.current?.contains(document.activeElement)) close(); }}
      onBlur={event => { if (hover && !pinned.current && !event.currentTarget.contains(event.relatedTarget)) close(); }}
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
        aria-expanded={open}
        aria-controls={childrenId}
        aria-current={active ? "location" : undefined}
        onClick={() => {
          if (hover ? pinned.current : open) close();
          else { pinned.current = true; setOpen(true); }
        }}
        className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium ${focusClass} ${active ? "bg-white/15 text-white" : "text-slate-200 hover:bg-white/10 hover:text-white"}`}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="flex-1">{item.label}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      <div
        ref={childrenRef}
        id={childrenId}
        hidden={!open}
        aria-labelledby={triggerId}
        className="ml-5 space-y-1 border-l border-white/15 pl-3 pt-1"
      >
        {hover ? <ReferenceNavigationVisibility.Provider value={open}>{children}</ReferenceNavigationVisibility.Provider> : children}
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
}) {
  const [search, setSearch] = useState("");
  const searchId = useId();
  const routeSearch = useSearch();
  const routeKey = `${location.split("?")[0]}?${routeSearch || location.split("?")[1] || ""}`;
  const { sdkReady, sdkError, callState } = useSoftphone();
  const status = softphoneStatus({ sdkReady, sdkError, callState });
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
        <div className="flex items-center gap-2 rounded-xl border border-white/25 bg-white/5 px-3 focus-within:ring-2 focus-within:ring-white">
          <Search
            className="h-4 w-4 shrink-0 text-slate-300"
            aria-hidden="true"
          />
          <input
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
            className={`rounded p-1 text-slate-200 hover:bg-white/10 ${focusClass}`}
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
          className={`flex min-h-16 w-full items-center gap-3 rounded-xl bg-gradient-to-r from-indigo-700 to-fuchsia-800 px-4 py-3 text-white hover:from-indigo-600 hover:to-fuchsia-700 ${focusClass}`}
        >
          <BarChart3 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Claims Pulse</span>
            <span className="block text-xs text-white">
              Dashboards and reports
            </span>
          </span>
          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">Opens in a new tab</span>
        </a>
        <Link
          href="/softphone"
          onClick={onNavigate}
          aria-label={`Softphone — ${status.label}`}
          aria-current={
            navItemActive(location, "/softphone") ? "page" : undefined
          }
          className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-teal-400/40 bg-gradient-to-r from-teal-800 to-indigo-800 px-3 py-2 text-white hover:from-teal-700 hover:to-indigo-700 ${focusClass}`}
        >
          <span className="flex items-center gap-2">
            <span className="rounded-lg bg-white/10 p-1.5">
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
            </span>
            <span className="text-sm font-medium">Softphone</span>
          </span>
          <span
            role="status"
            aria-live="polite"
            className="flex items-center gap-1.5 text-[11px] font-medium"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${status.tone === "ready" ? "bg-green-300" : status.tone === "busy" ? "bg-amber-200" : "bg-slate-200"}`}
            />
            {status.label}
          </span>
        </Link>
        <ClaimsDeskCallbackBadge count={overdueCount} loading={overdueLoading} onNavigate={onNavigate} />
      </div>

      <nav aria-label="Claims Desk navigation" className="space-y-3">
        {claimsDeskGroups(admin, isImpersonating).map(group => (
          <section key={group.label} aria-label={group.label}>
            <h2 className="mb-1 px-3 text-[10px] font-medium tracking-[0.16em] text-slate-300">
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
                            className: `flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-sm ${focusClass} ${childActive ? "bg-white/15 font-medium text-white" : "text-slate-200 hover:bg-white/10 hover:text-white"}`,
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
                      className={`flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium ${focusClass} ${active ? "bg-white/15 text-white" : "text-slate-200 hover:bg-white/10 hover:text-white"}`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="flex-1">{item.label}</span>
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
                          className="min-w-6 rounded-md bg-white/15 px-1.5 py-0.5 text-center text-xs tabular-nums"
                        >
                          {intakeCount === null
                            ? countLoading
                              ? "…"
                              : "—"
                            : intakeCount.toLocaleString()}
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
