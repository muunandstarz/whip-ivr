import { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Car,
  FileText,
  Link2,
  MapPin,
  NotebookPen,
  Search,
  Settings,
} from "lucide-react";
import WhipLayout from "@/components/WhipLayout";
import CertificateNavigation from "@/components/CertificateNavigation";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import {
  referenceResources,
  type ReferenceResource,
} from "@shared/claimsDeskNavigation";

const icons: Record<ReferenceResource["icon"], typeof BookOpen> = {
  document: FileText,
  map: MapPin,
  book: BookOpen,
  car: Car,
  links: Link2,
  workspace: NotebookPen,
  performance: BarChart3,
  settings: Settings,
};

/** Resource index at /reference-hub. /kb/reference-hub retains its original
 * coverage content; all linked workspaces retain their own access checks.
 * Mailroom and Mail Bot are deliberately absent while indefinitely paused.
 */
export default function ReferenceHub() {
  const { user } = useAuth();
  const { isImpersonating } = useImpersonation();
  const [search, setSearch] = useState("");
  const resources = useMemo(
    () =>
      referenceResources({
        authenticated: !!user,
        admin: user?.role === "admin",
        isImpersonating,
      }),
    [user, isImpersonating]
  );
  const filtered = resources.filter(resource =>
    `${resource.label} ${resource.description}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  );
  const groups = [
    "Knowledge & policies",
    "Workspaces",
    "Administration",
  ] as const;

  return (
    <WhipLayout>
      {user && (
        <div className="mx-auto max-w-[1440px] space-y-7 px-4 py-6 sm:px-6 lg:px-8">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Tools
              </p>
              <h1
                className="text-2xl font-semibold text-foreground"
                style={{ fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
              >
                Reference Hub
              </h1>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                Policies, reference material and your existing workspaces, in
                one place.
              </p>
            </div>
            <div className="relative w-full sm:w-80">
              <label htmlFor="reference-hub-search" className="sr-only">
                Search reference resources
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                id="reference-hub-search"
                type="search"
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Search reference resources"
                className="h-10 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm text-card-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </header>

          {groups.map(group => {
            const items = filtered.filter(resource => resource.group === group);
            if (!items.length) return null;
            return (
              <section key={group} aria-label={group} className="space-y-3">
                <h2 className="text-sm font-semibold text-foreground">
                  {group}
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {items.map(item => {
                    const Icon = icons[item.icon];
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="group flex min-h-32 items-start gap-3 rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-[0_1px_3px_rgba(14,19,48,0.1)] hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">
                            {item.label}
                          </span>
                          <span className="mt-1.5 block text-xs leading-5 text-muted-foreground">
                            {item.description}
                          </span>
                        </span>
                        <ArrowUpRight
                          className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground"
                          aria-hidden="true"
                        />
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {!filtered.length && (
            <p
              role="status"
              className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground"
            >
              No reference resources match your search.
            </p>
          )}

          <section
            aria-labelledby="reference-hub-certificates"
            className="space-y-3 rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-[0_1px_3px_rgba(14,19,48,0.1)]"
          >
            <div>
              <h2
                id="reference-hub-certificates"
                className="text-sm font-semibold"
              >
                Certificates of insurance
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Access follows your signed-in account and active handler
                preview. Restricted certificates remain locked.
              </p>
            </div>
            <CertificateNavigation />
          </section>
        </div>
      )}
    </WhipLayout>
  );
}
