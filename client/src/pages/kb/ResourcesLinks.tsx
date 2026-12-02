import { useRef, useState } from "react";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Database,
  ExternalLink,
  FileText,
  Hash,
  Link2,
  Search,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";

type Resource = { label: string; url?: string; note?: string };
type Section = {
  id: string;
  title: string;
  icon: LucideIcon;
  items: Resource[];
};
type Access = "all" | "external" | "internal" | "slack";

// Keep the existing destinations and channel names; missing links are references,
// not actionable tools or fabricated URLs.
const SECTIONS: Section[] = [
  {
    id: "claims-systems",
    title: "Claims Systems",
    icon: Database,
    items: [
      { label: "Snapsheet — Claims CRM", url: "https://app.snapsheet.com" },
      { label: "Argyle — TNC Trip Status Lookup", url: "https://argyle.com" },
      {
        label: "ChargeOver — Invoicing + Billing",
        url: "https://www.chargeover.com",
      },
      {
        label: "Smartsheet — Customer Database",
        url: "https://www.smartsheet.com",
      },
      { label: "Fountain — Driver Applications", url: "https://fountain.com" },
      {
        label: "Metro Reporting Bureau — Police Reports / VIN",
        url: "https://metroreportingbureau.com",
      },
    ],
  },
  {
    id: "slack",
    title: "Slack Channels",
    icon: Hash,
    items: [
      { label: "#claims", note: "Central Claims Channel" },
      { label: "#claims-hub", note: "Claims Team Chat" },
      { label: "#liability-auth-requests", note: "Auth Request Channel" },
      { label: "#payments-dev", note: "Payment Request Channel" },
      { label: "#claims-mail", note: "Mail Triage Channel" },
    ],
  },
  {
    id: "docs",
    title: "Documents + Sheets",
    icon: FileText,
    items: [
      {
        label: "Claims Mail Log — Google Sheet",
        url: "https://docs.google.com/spreadsheets/d/1ltmuAF5fhwoWs1Qhs8D2WloWqAwoqnghvUpnUYT-9fA",
      },
      {
        label: "Coverage Reference Guide",
        note: "Internal — ask team lead for link",
      },
      {
        label: "Whip Letterhead / Coverage Disclosures",
        note: "Internal — ask team lead for link",
      },
      {
        label: "Claims Tracker — Liability Tab",
        note: "Internal — ask team lead for link",
      },
      {
        label: "Condition Reports (1–6 days old)",
        note: "Internal — ask team lead for link",
      },
      {
        label: "Condition Reports (7+ days old)",
        note: "Internal — ask team lead for link",
      },
    ],
  },
  {
    id: "external",
    title: "External Tools",
    icon: Wrench,
    items: [
      {
        label: "Whip FNOL Form",
        url: "https://www.drivewhip.com/rideshare/accident/",
        note: "drivewhip.com",
      },
      {
        label: "BuyCrash",
        url: "https://www.buycrash.com",
        note: "Police Report Requests",
      },
      {
        label: "Checkr",
        url: "https://portal.checkr.com",
        note: "Background Check Portal",
      },
      {
        label: "Mailform",
        url: "https://mailform.io",
        note: "Print & Mail Service",
      },
      {
        label: "HireRight",
        url: "https://www.hireright.com",
        note: "Driver History Reports",
      },
    ],
  },
];

const TOTAL_RESOURCES = SECTIONS.reduce(
  (total, section) => total + section.items.length,
  0
);
const SELECT_CLASS =
  "min-h-11 w-full min-w-0 rounded-md border border-border bg-card px-3 text-sm text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function resourceAccess(
  item: Resource,
  sectionId: string
): Exclude<Access, "all"> {
  return item.url ? "external" : sectionId === "slack" ? "slack" : "internal";
}

function ResourceItem({
  item,
  sectionId,
}: {
  item: Resource;
  sectionId: string;
}) {
  const access = resourceAccess(item, sectionId);
  const Icon =
    access === "external" ? ExternalLink : access === "slack" ? Hash : FileText;
  const content = (
    <>
      <Icon
        className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <p
          className={`break-words text-sm font-medium leading-6 ${access === "slack" ? "font-mono" : ""}`}
        >
          {item.label}
        </p>
        {item.note && (
          <p className="break-words text-xs leading-5 text-muted-foreground">
            {item.note}
          </p>
        )}
        {item.url && (
          <p className="break-all text-xs leading-5 text-muted-foreground">
            {new URL(item.url).hostname}
          </p>
        )}
        <p className="text-xs leading-5 text-muted-foreground">
          <span className="font-medium text-card-foreground">
            {access === "external"
              ? "External"
              : access === "slack"
                ? "Slack reference"
                : "Internal document"}
          </span>
          {" · "}
          {access === "external"
            ? "Opens in a new tab"
            : access === "slack"
              ? "Find in your workspace"
              : "Request access from team lead"}
        </p>
      </div>
    </>
  );

  return (
    <li>
      {item.url ? (
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-11 items-start gap-3 rounded-lg p-3 text-card-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
        >
          {content}
        </a>
      ) : (
        <div className="flex items-start gap-3 rounded-lg p-3">{content}</div>
      )}
    </li>
  );
}

export default function ResourcesLinks() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [access, setAccess] = useState<Access>("all");
  const searchRef = useRef<HTMLInputElement>(null);
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const filteredSections = SECTIONS.filter(
    section => category === "all" || category === section.id
  )
    .map(section => ({
      ...section,
      items: section.items.filter(item => {
        const itemAccess = resourceAccess(item, section.id);
        const searchable = [
          item.label,
          item.note,
          item.url,
          section.title,
          itemAccess,
        ]
          .join(" ")
          .toLocaleLowerCase();
        return (
          (access === "all" || access === itemAccess) &&
          terms.every(term => searchable.includes(term))
        );
      }),
    }))
    .filter(section => section.items.length > 0);
  const resultCount = filteredSections.reduce(
    (total, section) => total + section.items.length,
    0
  );
  const hasFilters = query.length > 0 || category !== "all" || access !== "all";

  function resetFilters() {
    setQuery("");
    setCategory("all");
    setAccess("all");
    searchRef.current?.focus();
  }

  return (
    <WhipLayout>
      <ResourcePageFrame
        title="Resources + Links"
        description="Claim systems, team channels, external tools, and reference documents. Find a resource by name, purpose, or website."
        icon={Link2}
        className="max-w-5xl"
      >
        <section
          aria-label="Find resources"
          className="space-y-4 rounded-xl border border-border bg-card p-4 text-card-foreground"
        >
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="min-w-0 sm:col-span-2 lg:col-span-1">
              <label
                htmlFor="resource-search"
                className="mb-1.5 block text-sm font-medium"
              >
                Search resources
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  ref={searchRef}
                  id="resource-search"
                  type="search"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Name, purpose, or website"
                  aria-describedby="resource-search-help resource-results"
                  className="h-11 bg-card pl-9 pr-12 text-card-foreground [&::-webkit-search-cancel-button]:appearance-none"
                />
                {query && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Clear search"
                    className="absolute right-0.5 top-0.5 h-10 w-10"
                    onClick={() => {
                      setQuery("");
                      searchRef.current?.focus();
                    }}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
            <div className="min-w-0">
              <label
                htmlFor="resource-category"
                className="mb-1.5 block text-sm font-medium"
              >
                Category
              </label>
              <select
                id="resource-category"
                value={category}
                onChange={event => setCategory(event.target.value)}
                className={SELECT_CLASS}
              >
                <option value="all">All categories</option>
                {SECTIONS.map(section => (
                  <option key={section.id} value={section.id}>
                    {section.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label
                htmlFor="resource-access"
                className="mb-1.5 block text-sm font-medium"
              >
                Access type
              </label>
              <select
                id="resource-access"
                value={access}
                onChange={event => setAccess(event.target.value as Access)}
                className={SELECT_CLASS}
              >
                <option value="all">All access types</option>
                <option value="external">External websites</option>
                <option value="internal">Internal documents</option>
                <option value="slack">Slack references</option>
              </select>
            </div>
          </div>
          <p
            id="resource-search-help"
            className="text-xs leading-5 text-muted-foreground"
          >
            Search includes descriptions and website addresses. Category and
            access filters work together.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <p
              id="resource-results"
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="text-sm text-muted-foreground"
            >
              Showing{" "}
              <span className="font-semibold text-card-foreground">
                {resultCount}
              </span>{" "}
              of {TOTAL_RESOURCES} resources
            </p>
            {hasFilters && (
              <Button
                type="button"
                variant="outline"
                onClick={resetFilters}
                className="min-h-11 whitespace-normal"
              >
                Reset filters
              </Button>
            )}
          </div>
        </section>

        {resultCount === 0 ? (
          <section
            aria-labelledby="resources-empty-title"
            className="space-y-3 rounded-xl border border-border bg-card p-5 text-card-foreground"
          >
            <h2 id="resources-empty-title" className="text-base font-semibold">
              No resources found
            </h2>
            <p className="text-sm leading-6 text-muted-foreground">
              Try a different name or purpose, or reset the filters to see all
              resources.
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={resetFilters}
              className="min-h-11"
            >
              Show all resources
            </Button>
          </section>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
            {filteredSections.map(section => {
              const Icon = section.icon;
              return (
                <section
                  key={section.id}
                  aria-labelledby={`resources-${section.id}`}
                  className="min-w-0 rounded-xl border border-border bg-card p-3 text-card-foreground sm:p-4"
                >
                  <header className="mb-2 flex items-center gap-2.5 border-b border-border px-2 pb-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h2
                      id={`resources-${section.id}`}
                      className="min-w-0 flex-1 text-sm font-semibold"
                    >
                      {section.title}
                    </h2>
                    <span
                      className="text-xs text-muted-foreground"
                      aria-label={`${section.items.length} resources`}
                    >
                      {section.items.length}
                    </span>
                  </header>
                  <ul className="divide-y divide-border">
                    {section.items.map(item => (
                      <ResourceItem
                        key={item.label}
                        item={item}
                        sectionId={section.id}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}

        <aside
          aria-labelledby="resource-access-help"
          className="space-y-2 rounded-xl border border-border bg-muted p-4 text-muted-foreground"
        >
          <h2
            id="resource-access-help"
            className="text-sm font-semibold text-foreground"
          >
            Access guidance
          </h2>
          <p className="text-sm leading-6">
            Internal documents and sheets without links require access through
            your team lead. Contact D'emily (FP Team Lead) or Jasmine (Head of
            Claims) for access requests.
          </p>
          <p className="text-xs leading-5">
            Slack channels are references: find the exact channel name in your
            workspace. External websites open in a new tab and may require a
            separate sign-in or permission.
          </p>
        </aside>
      </ResourcePageFrame>
    </WhipLayout>
  );
}
