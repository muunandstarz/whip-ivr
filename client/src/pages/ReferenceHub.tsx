import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowUpRight, BarChart3, BookOpen, Calculator, Car, FileText, Link2, MapPin, NotebookPen, Search, Settings, X } from "lucide-react";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import "@/components/resourcePresentation.css";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { referenceResources, type ReferenceResource } from "@shared/claimsDeskNavigation";
import { searchReferenceResources, findResourceContentMatch } from "@/lib/referenceResourceSearch";
export { filterReferenceResources } from "@/lib/referenceResourceSearch";
import ReferenceResourceNavigation from "@/components/ReferenceResourceNavigation";

const icons: Record<ReferenceResource["icon"], typeof BookOpen> = { document: FileText, map: MapPin, book: BookOpen, car: Car, links: Link2, workspace: NotebookPen, performance: BarChart3, settings: Settings, calculator: Calculator };
const groups = ["Featured calculators", "Liability & recovery", "Knowledge & policies", "Workspaces", "Administration"] as const;
type ReferenceCategory = "All" | (typeof groups)[number];

function categoryPath(path: string, query: string, category: ReferenceCategory) {
  const params = new URLSearchParams(query);
  params.delete("category");
  if (category !== "All") params.set("category", category);
  const search = params.toString();
  const hash = typeof window === "undefined" ? "" : window.location.hash;
  return `${path}${search ? `?${search}` : ""}${hash}`;
}

const groupPresentation = {
  "Featured calculators": { tone: "teal", description: "Calculations and supporting documents for the claim at hand." },
  "Liability & recovery": { tone: "lavender", description: "Evidence, sourced legal references and escalation guidance." },
  "Knowledge & policies": { tone: "blue", description: "Coverage, market contacts and everyday reference material." },
  Workspaces: { tone: "teal", description: "Continue intake, medical review and claim work in the existing tools." },
  Administration: { tone: "lavender", description: "Reporting resources available to your current role." },
} as const;

/** Index only. Actual tools keep their source facts, persistence and authorization. */
export default function ReferenceHub() {
  const { user, loading } = useAuth();
  const { isImpersonating } = useImpersonation();
  const [location, navigate] = useLocation();
  const urlSearch = useSearch();
  const [search, setSearch] = useState("");
  const resources = useMemo(() => referenceResources({ authenticated: !!user, admin: user?.role === "admin", isImpersonating }), [user, isImpersonating]);
  const requestedCategories = new URLSearchParams(urlSearch).getAll("category");
  const requestedCategory = requestedCategories.length === 1 ? requestedCategories[0] : undefined;
  const visibleCategory: ReferenceCategory = groups.find(group => group === requestedCategory && (loading || resources.some(item => item.group === group))) ?? "All";

  // Invalid, ambiguous and unavailable selections never linger in the URL.
  // Wait for authentication before deciding whether a valid group is available.
  useEffect(() => {
    if (!loading && visibleCategory === "All" && new URLSearchParams(urlSearch).has("category")) {
      navigate(categoryPath(location, urlSearch, "All"), { replace: true });
    }
  }, [loading, visibleCategory, location, urlSearch, navigate]);

  const selectCategory = (category: ReferenceCategory) => {
    const next = categoryPath(location, urlSearch, category);
    const current = `${location}${urlSearch ? `?${urlSearch}` : ""}${typeof window === "undefined" ? "" : window.location.hash}`;
    if (next !== current) navigate(next);
  };
  const filtered = searchReferenceResources(resources, search, visibleCategory);
  const reset = () => { setSearch(""); selectCategory("All"); };
  return (
    <WhipLayout>
      {user && <ResourcePageFrame className="reference-resource-hub" title="Reference Hub" description="Find a policy reference, a claim tool or a working space. Search resource names and indexed reference content, then open the page for full details and sources." icon={BookOpen} backHref={user.role === "admin" && !isImpersonating ? "/" : "/my-dashboard"} backLabel="Home">
        <nav aria-label="Quick reference navigation">
          <ReferenceResourceNavigation admin={user.role === "admin"} isImpersonating={isImpersonating} />
        </nav>
        <section aria-label="Find a reference resource" className="resource-filter-panel space-y-3 rounded-2xl border border-border bg-card p-4 text-card-foreground">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:max-w-xl">
              <label htmlFor="reference-hub-search" className="mb-2 block text-sm font-semibold">Search resources and reference content</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <input id="reference-hub-search" type="search" value={search} onChange={event => setSearch(event.target.value)} aria-describedby="reference-hub-search-help" placeholder="Try pure comparative, traffic laws, coverage or repairs…" className="h-11 w-full rounded-xl border border-border bg-background pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                {search && <button type="button" aria-label="Clear resource search" onClick={() => setSearch("")} className="absolute right-1 top-1.5 rounded-lg p-2 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" /></button>}
              </div>
            </div>
            <p role="status" aria-live="polite" className="resource-result-count text-xs text-muted-foreground">{filtered.length} of {resources.length} resources</p>
          </div>
          <p id="reference-hub-search-help" className="resource-result-count text-xs leading-5 text-muted-foreground">Searches static local page content, definitions, calculator labels and help, plus recorded reference snapshots. Matching excerpts are previews; review the full page, sources and applicability before relying on them. Legal matches use verified selected records, not live-law certification; unverified coverage remains an internal baseline. Workspaces contribute static help only: private notes, caller records, uploaded documents and external app content are not searched. External tools match name and description only.</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Resource categories">
            {(["All", ...groups.filter(group => resources.some(item => item.group === group))] as ReferenceCategory[]).map(group => <button key={group} type="button" aria-pressed={visibleCategory === group} onClick={() => selectCategory(group)} className={`resource-category-button min-h-9 rounded-lg border px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${visibleCategory === group ? "border-foreground/30 bg-accent text-accent-foreground" : "border-border bg-card text-card-foreground hover:bg-muted"}`}>{group}</button>)}
          </div>
        </section>
        {groups.map(group => {
          const items = filtered.filter(resource => resource.group === group);
          if (!items.length) return null;
          const presentation = groupPresentation[group];
          return <section key={group} aria-label={group} className={`resource-group resource-tone-${presentation.tone} space-y-3`}>
            <div>
              <div className="resource-group-heading"><h2 className="text-sm font-semibold">{group}</h2><span className="resource-group-count">{items.length}</span></div>
              <p className="resource-group-description">{presentation.description}</p>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{items.map(item => {
              const Icon = icons[item.icon];
              const match = findResourceContentMatch(item, search);
              return <Link key={item.href} href={match?.href ?? item.href} target={item.external ? "_blank" : undefined} rel={item.external ? "noopener noreferrer" : undefined} className="resource-card group flex min-h-28 items-start gap-3 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-sm hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="resource-card-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="resource-card-title block text-sm font-medium">{item.label}</span>
                  <span className="resource-card-description mt-1.5 block text-xs leading-5 text-muted-foreground">{item.description}</span>
                  {match && <span className="resource-card-excerpt block" data-resource-content-match="true"><span className="resource-card-excerpt-label">Matching reference · {match.label}</span><span className="block">{match.excerpt}</span><span className="resource-card-description mt-1 block text-xs">{match.source}</span></span>}
                </span>
                <ArrowUpRight className="resource-card-arrow h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />{item.external && <span className="sr-only">Opens in a new tab</span>}
              </Link>;
            })}</div>
          </section>;
        })}
        {!filtered.length && <div role="status" className="resource-empty-state space-y-2 rounded-2xl border border-border bg-card p-6 text-card-foreground"><p className="text-sm">No reference resources match your search.</p><p className="text-xs text-muted-foreground">Try fewer words or another category. Only approved static local copy and recorded references are indexed; private/live content and external tool pages are excluded. Missing results do not determine coverage or recovery.</p><button type="button" onClick={reset} className="min-h-9 rounded-lg border border-border px-3 text-xs font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">Reset search and category</button></div>}
        <aside className="resource-document-note flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground" aria-label="Document workspace location">
          <div><h2 className="text-sm font-medium">Looking for policy documents or a COI?</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Klutch Policy Documents and Certificates of insurance are now grouped under Document Generator. Existing form permissions are unchanged.</p></div>
          <Link href="/doc-generator" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><FileText className="h-4 w-4" aria-hidden="true" />Document Generator<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
        </aside>
      </ResourcePageFrame>}
    </WhipLayout>
  );
}
