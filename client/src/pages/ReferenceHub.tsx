import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ArrowUpRight, BarChart3, BookOpen, Calculator, Car, FileText, Link2, MapPin, NotebookPen, Search, Settings, X } from "lucide-react";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { referenceResources, type ReferenceResource } from "@shared/claimsDeskNavigation";

const icons: Record<ReferenceResource["icon"], typeof BookOpen> = { document: FileText, map: MapPin, book: BookOpen, car: Car, links: Link2, workspace: NotebookPen, performance: BarChart3, settings: Settings, calculator: Calculator };
const groups = ["Featured calculators", "Liability & recovery", "Knowledge & policies", "Workspaces", "Administration"] as const;
function normalize(text: string) { return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
export function filterReferenceResources(resources: ReferenceResource[], query: string, category: string = "All") {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  return resources.filter(resource => (category === "All" || resource.group === category) && words.every(word => normalize(`${resource.label} ${resource.description}`).includes(word)));
}

/** Index only. Actual tools keep their source facts, persistence and authorization. */
export default function ReferenceHub() {
  const { user } = useAuth();
  const { isImpersonating } = useImpersonation();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const resources = useMemo(() => referenceResources({ authenticated: !!user, admin: user?.role === "admin", isImpersonating }), [user, isImpersonating]);
  const visibleCategory = category === "Administration" && !resources.some(item => item.group === "Administration") ? "All" : category;
  const filtered = filterReferenceResources(resources, search, visibleCategory);
  const reset = () => { setSearch(""); setCategory("All"); };
  return (
    <WhipLayout>
      {user && <ResourcePageFrame title="Reference Hub" description="Find a policy reference, a claim tool or a working space. Search here to choose a page, then search within that page for the details." icon={BookOpen} backHref={user.role === "admin" && !isImpersonating ? "/" : "/my-dashboard"} backLabel="Home">
        <section aria-label="Find a reference resource" className="space-y-3 rounded-2xl border border-border bg-card p-4 text-card-foreground">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:max-w-md">
              <label htmlFor="reference-hub-search" className="sr-only">Search reference resources</label>
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <input id="reference-hub-search" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Try liability, traffic laws, coverage or repairs…" className="h-10 w-full rounded-xl border border-border bg-background pl-9 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              {search && <button type="button" aria-label="Clear resource search" onClick={() => setSearch("")} className="absolute right-1 top-1 rounded-lg p-2 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" /></button>}
            </div>
            <p role="status" aria-live="polite" className="text-xs text-muted-foreground">{filtered.length} of {resources.length} resources</p>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Resource categories">
            {["All", ...groups.filter(group => resources.some(item => item.group === group))].map(group => <button key={group} type="button" aria-pressed={visibleCategory === group} onClick={() => setCategory(group)} className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${visibleCategory === group ? "border-foreground/30 bg-accent text-accent-foreground" : "border-border bg-card text-card-foreground hover:bg-muted"}`}>{group}</button>)}
          </div>
        </section>
        {groups.map(group => {
          const items = filtered.filter(resource => resource.group === group);
          if (!items.length) return null;
          return <section key={group} aria-label={group} className="space-y-3">
            <h2 className="text-sm font-semibold">{group} <span className="ml-1 text-xs font-normal text-muted-foreground">{items.length}</span></h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{items.map(item => {
              const Icon = icons[item.icon];
              return <Link key={item.href} href={item.href} target={item.external ? "_blank" : undefined} rel={item.external ? "noopener noreferrer" : undefined} className={`group flex min-h-28 items-start gap-3 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-sm hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${group === "Featured calculators" ? "border-primary/30 bg-primary/5" : ""}`}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{item.label}</span><span className="mt-1.5 block text-xs leading-5 text-muted-foreground">{item.description}</span></span>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />{item.external && <span className="sr-only">Opens in a new tab</span>}
              </Link>;
            })}</div>
          </section>;
        })}
        {!filtered.length && <div role="status" className="space-y-2 rounded-2xl border border-border bg-card p-6 text-card-foreground"><p className="text-sm">No reference resources match your search.</p><p className="text-xs text-muted-foreground">Search chooses a resource page, not the full contents of every page.</p><button type="button" onClick={reset} className="min-h-9 rounded-lg border border-border px-3 text-xs font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">Reset search and category</button></div>}
        <aside className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground" aria-label="Document workspace location">
          <div><h2 className="text-sm font-medium">Looking for policy documents or a COI?</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Klutch Policy Documents and Certificates of insurance are now grouped under Document Generator. Existing form permissions are unchanged.</p></div>
          <Link href="/doc-generator" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><FileText className="h-4 w-4" aria-hidden="true" />Document Generator<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
        </aside>
      </ResourcePageFrame>}
    </WhipLayout>
  );
}
