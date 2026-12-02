import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import {
  BarChart3,
  BookOpen,
  ExternalLink,
  FileText,
  GraduationCap,
  Home,
  Inbox,
  Phone,
  Search,
} from "lucide-react";
import { useSoftphone } from "@/contexts/SoftphoneContext";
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
};
const focusClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1330]";

export default function ClaimsDeskSidebar({
  admin,
  isImpersonating,
  location,
  navigate,
  onNavigate,
  intakeCount,
  countLoading,
}: {
  admin: boolean;
  isImpersonating: boolean;
  location: string;
  navigate: (path: string) => void;
  onNavigate: () => void;
  intakeCount: number | null;
  countLoading: boolean;
}) {
  const [search, setSearch] = useState("");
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
        <label htmlFor="claims-desk-search" className="sr-only">
          Search claims or callers
        </label>
        <div className="flex items-center gap-2 rounded-xl border border-white/25 bg-white/5 px-3 focus-within:ring-2 focus-within:ring-white">
          <Search
            className="h-4 w-4 shrink-0 text-slate-300"
            aria-hidden="true"
          />
          <input
            id="claims-desk-search"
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
          className={`flex min-h-[76px] w-full items-center justify-between gap-2 rounded-xl bg-emerald-700 px-4 py-4 text-white hover:bg-emerald-800 ${focusClass}`}
        >
          <span className="flex items-center gap-3">
            <Phone className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span className="text-base font-medium">Softphone</span>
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
                const active = navItemActive(location, item.href);
                return (
                  <Link
                    key={item.href}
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
                );
              })}
            </div>
          </section>
        ))}
      </nav>
    </div>
  );
}
