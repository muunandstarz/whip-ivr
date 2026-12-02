import { useEffect, useRef, useState } from "react";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BookOpen, Search, Copy, Check, RotateCcw, X } from "lucide-react";
import {
  GLOSSARY_CATEGORIES,
  GLOSSARY_LETTERS,
  glossaryGroupId,
  groupGlossary,
  normalizeGlossaryText,
  searchGlossary,
  type GlossaryCategory,
  type GlossaryEntry,
} from "./Glossary.helpers";

export const GLOSSARY: readonly GlossaryEntry[] = [
  {
    term: "ACV",
    cat: "Claims",
    def: "Actual Cash Value — the fair market value of a vehicle at the time of loss, considering depreciation. Used to settle total loss claims.",
  },
  {
    term: "AOB",
    cat: "Claims",
    def: "Assignment of Benefits — a document signed by the claimant that transfers their right to receive insurance benefits directly to a healthcare provider or repair shop.",
  },
  {
    term: "Arbitration",
    cat: "Legal",
    def: "A form of alternative dispute resolution where a neutral third party (arbitrator) hears both sides and makes a binding decision. Whip's member agreement requires binding individual arbitration.",
  },
  {
    term: "Argyle",
    cat: "Internal",
    def: "TNC verification tool used to confirm whether a driver was active on a rideshare platform (Uber/Lyft) at the time of loss. Used to determine TNC period and coverage responsibility.",
  },
  {
    term: "BI",
    cat: "Claims",
    def: "Bodily Injury — liability coverage that pays for injuries to third parties caused by the insured driver. Includes medical expenses, lost wages, and pain and suffering.",
  },
  {
    term: "BuyCrash",
    cat: "Internal",
    def: "Online portal used to purchase police reports. Primary source for crash reports. Try BuyCrash before Metro Reporting Bureau.",
  },
  {
    term: "Case Search",
    cat: "Internal",
    def: "Internal tool used to look up court cases and legal filings related to claims.",
  },
  {
    term: "CCC",
    cat: "Claims",
    def: "CCC Intelligent Solutions — valuation platform used to calculate ACV for total loss vehicles. Generates CCC One reports used in settlement negotiations.",
  },
  {
    term: "ChargeOver",
    cat: "Internal",
    def: "Billing and subscription management platform used by Whip to manage member accounts and payment processing.",
  },
  {
    term: "Checkr",
    cat: "Internal",
    def: "Background check platform used to screen drivers before they are approved to rent Whip vehicles.",
  },
  {
    term: "Condition Report (CR)",
    cat: "External",
    def: "Document created at vehicle pickup and return that records the condition of the vehicle. Used as baseline evidence in damage disputes.",
  },
  {
    term: "Damage Fee",
    cat: "External",
    def: "Fee charged to a member for damage to a Whip vehicle. Based on repair cost, diminished value, and loss of use. Itemized statement provided to member.",
  },
  {
    term: "Damage Fee Forgiveness",
    cat: "External",
    def: "Program that waives or reduces damage fees under certain conditions, such as prompt reporting, clean history, or specific coverage elections.",
  },
  {
    term: "Demand Letter",
    cat: "Claims",
    def: "Formal written request for payment sent to a third-party carrier or responsible party. Includes itemized damages, liability basis, and payment deadline.",
  },
  {
    term: "Deposit",
    cat: "External",
    def: "Amount held on a member's card at the start of a rental period. Released upon vehicle return in acceptable condition.",
  },
  {
    term: "Driver Verification",
    cat: "External",
    def: "Process of confirming a driver's identity, license validity, and authorization status before allowing vehicle operation.",
  },
  {
    term: "EMC",
    cat: "Claims",
    def: "Emergency Medical Coverage — first-party medical coverage available in some states. Distinct from PIP; may have different limits and requirements.",
  },
  {
    term: "ERISA",
    cat: "Legal",
    def: "Employee Retirement Income Security Act — federal law governing employee benefit plans. Relevant when a claimant's health insurer has a lien or subrogation right under an employer-sponsored plan.",
  },
  {
    term: "Excessive Damage",
    cat: "External",
    def: "Damage to a vehicle that exceeds normal wear and tear. Triggers a damage fee assessment and may result in account suspension.",
  },
  {
    term: "Fountain",
    cat: "Internal",
    def: "Driver application and onboarding platform used to manage the driver pipeline from application through approval.",
  },
  {
    term: "FNOL",
    cat: "Claims",
    def: "First Notice of Loss — the initial report of an accident or incident. Members submit via drivewhip.com/rideshare/accident/. Triggers the claims process.",
  },
  {
    term: "Impound",
    cat: "External",
    def: "Vehicle held by a towing company, police, or storage facility. Whip is responsible for impound fees on vehicles impounded due to accidents or violations.",
  },
  {
    term: "Lien",
    cat: "Legal",
    def: "A legal claim against a settlement or recovery. Common in BI claims where health insurers, Medicare/Medicaid, or attorneys assert a right to part of the settlement.",
  },
  {
    term: "LOR",
    cat: "Legal",
    def: "Letter of Representation — formal notice from an attorney that they represent a claimant. Once received, all communication must go through the attorney.",
  },
  {
    term: "LOU",
    cat: "Claims",
    def: "Loss of Use — damages claimed for the period a vehicle is out of service due to an accident. Calculated as daily rental rate × days out of service.",
  },
  {
    term: "MD Floor",
    cat: "Claims",
    def: "Maryland Minimum Floor — Whip's home state minimums (30/60 BI, $15k PD) applied when a state's minimums are lower. Ensures consistent minimum coverage across all markets.",
  },
  {
    term: "Member Agreement",
    cat: "External",
    def: "The contract between Whip and the member governing vehicle use, coverage, responsibilities, and dispute resolution. Governs all claims involving Whip vehicles.",
  },
  {
    term: "Metro Reporting Bureau",
    cat: "Internal",
    def: "Used for police report requests and VIN lookups. Try BuyCrash first; use Metro if BuyCrash doesn't have the report.",
  },
  {
    term: "PD",
    cat: "Claims",
    def: "Property Damage — liability coverage that pays for damage to third-party property (usually vehicles) caused by the insured driver.",
  },
  {
    term: "PIP",
    cat: "Claims",
    def: "Personal Injury Protection — no-fault coverage that pays medical expenses, lost wages, and related costs regardless of fault. Only available in states that mandate it.",
  },
  {
    term: "Policy Period",
    cat: "Claims",
    def: "The period of time during which the insurance policy is in effect. Losses must occur within the policy period to be covered.",
  },
  {
    term: "Protection Plan",
    cat: "External",
    def: "Vehicle coverage provided by Whip as part of the weekly subscription fee. Includes state minimum coverage for vehicles and drivers.",
  },
  {
    term: "Proof of Rideshare (POR)",
    cat: "External",
    def: "Document proving the driver is driving for Uber or Lyft — generally a screenshot from the app.",
  },
  {
    term: "RCV",
    cat: "Claims",
    def: "Replacement Cost Value — the cost to replace a vehicle with a new equivalent. Typically higher than ACV. Whip pays ACV, not RCV, on total losses.",
  },
  {
    term: "Rental or Subscription",
    cat: "External",
    def: "The term used to describe the customer's temporary use of one of Whip's vehicles.",
  },
  {
    term: "Repossession",
    cat: "External",
    def: "When Whip recovers a vehicle from a driver for reasons including non-payment, failure to report an accident, driving outside coverage area, or refusal to return.",
  },
  {
    term: "Roadside Assistance",
    cat: "External",
    def: "Service that provides help to stranded motorists when their vehicle breaks down or experiences an emergency while on the road.",
  },
  {
    term: "Smartsheet",
    cat: "Internal",
    def: "Internal database used to track approved drivers and the vehicles they are renting.",
  },
  {
    term: "Standard Fleet",
    cat: "Internal",
    def: "Tool used to monitor all Teslas' performance and location, as well as disable or enable the starter.",
  },
  {
    term: "State Inspection",
    cat: "External",
    def: "Document ensuring a vehicle is state-approved and meets necessary requirements for ridesharing.",
  },
  {
    term: "Subrogation (Subro)",
    cat: "Claims",
    def: "A liability claim sent to a third party for recovery. The right an insurance company has to sue a third party who caused a loss. Allows the insurer to step into the shoes of the insured and pursue the responsible party.",
  },
  {
    term: "Subscription / Weekly Fee",
    cat: "External",
    def: "Rate charged for renting a vehicle per week. At Whip this includes insurance fees.",
  },
  {
    term: "TAVT",
    cat: "Claims",
    def: "Title Ad Valorem Tax — Georgia's one-time title tax paid at vehicle registration instead of annual sales tax. Reimbursable on total losses in Georgia.",
  },
  {
    term: "Textline",
    cat: "Internal",
    def: "Tool used to send and receive SMS to and from customers after they have picked up their vehicle.",
  },
  {
    term: "TNC",
    cat: "TNC",
    def: "Transportation Network Company — companies like Uber and Lyft that connect drivers with passengers via an app. TNC periods (0, 1, 2, 3) determine which carrier is primary for a loss.",
  },
  {
    term: "TNC Inspection",
    cat: "TNC",
    def: "Inspections required by rideshare companies in some markets on an annual basis.",
  },
  {
    term: "TNC Period 0",
    cat: "TNC",
    def: "App is off. Driver is in personal use. Whip coverage applies fully. No TNC coverage involved.",
  },
  {
    term: "TNC Period 1",
    cat: "TNC",
    def: "App is on, driver is logged in but has not accepted a ride. TNC carrier provides limited BI/PD ($50K/$100K/$25K). Whip denies PIP and third-party BI/PD.",
  },
  {
    term: "TNC Period 2",
    cat: "TNC",
    def: "Driver has accepted a trip and is en route to pick up the passenger. TNC carrier provides $1M liability. Whip steps back — refer all liability claims to TNC carrier.",
  },
  {
    term: "TNC Period 3",
    cat: "TNC",
    def: "Passenger is in the vehicle through drop-off. TNC carrier provides $1M liability. Same handling as Period 2.",
  },
  {
    term: "Total Loss",
    cat: "Claims",
    def: "When the cost to repair a vehicle exceeds its actual cash value (ACV), or when the vehicle is not repairable. Settled at ACV plus applicable tax, title, and registration fees.",
  },
  {
    term: "UM/UIM",
    cat: "Claims",
    def: "Uninsured/Underinsured Motorist coverage — pays when the at-fault driver has no insurance or insufficient coverage. Only available in states that mandate it.",
  },
  {
    term: "Wear & Tear",
    cat: "External",
    def: "Gradual loss, damage, or deterioration of property due to normal, expected use over time. Not covered — distinct from excessive damage from an accident.",
  },
  {
    term: "Whip",
    cat: "External",
    def: "The company providing rideshare rentals. Do not use 'WhipEV' or 'Drive Whip.' Use 'Whip' only.",
  },
  {
    term: "Whip Pay",
    cat: "Claims",
    def: "A claim that remains within Whip and has not been subrogated to a third party.",
  },
  {
    term: "10K",
    cat: "Internal",
    def: "Internal term for the intermittent service appointments that drivers must complete every 60 days or 10,000 miles.",
  },
];

function CopyDefinition({ entry }: { entry: GlossaryEntry }) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">(
    "idle"
  );

  useEffect(() => {
    if (status !== "copied") return;
    const timer = window.setTimeout(() => setStatus("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    setStatus("copying");
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(`${entry.term}: ${entry.def}`);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={copy}
        disabled={status === "copying"}
        aria-label={`Copy definition for ${entry.term}`}
        className="min-h-10 px-2 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
      >
        {status === "copied" ? (
          <Check aria-hidden="true" />
        ) : (
          <Copy aria-hidden="true" />
        )}
        {status === "copied" ? "Copied" : "Copy definition"}
      </Button>
      <span role="status" className="text-xs text-muted-foreground">
        {status === "copied" && `${entry.term} definition copied.`}
        {status === "error" &&
          "Copy unavailable. Select the definition to copy it manually."}
      </span>
    </div>
  );
}

function DefinitionCard({ entry }: { entry: GlossaryEntry }) {
  return (
    <article className="min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 break-words text-base font-semibold">
          {entry.term}
        </h3>
        <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {entry.cat}
        </span>
      </div>
      <p className="mt-2 break-words text-sm leading-7">{entry.def}</p>
      <CopyDefinition entry={entry} />
    </article>
  );
}

export default function GlossaryPage() {
  const [search, setSearch] = useState("");
  const [activeCat, setActiveCat] = useState<GlossaryCategory>("All");
  const searchRef = useRef<HTMLInputElement>(null);
  const isSearching = Boolean(normalizeGlossaryText(search));
  const filtered = searchGlossary(GLOSSARY, search, activeCat);
  const allSearchMatches = searchGlossary(GLOSSARY, search);
  const grouped = groupGlossary(filtered);
  const availableLetters = new Set(grouped.map(group => group.letter));
  const hasFilters = search.length > 0 || activeCat !== "All";

  function clearSearch() {
    setSearch("");
    searchRef.current?.focus();
  }

  function resetFilters() {
    setSearch("");
    setActiveCat("All");
    searchRef.current?.focus();
  }

  return (
    <WhipLayout>
      <ResourcePageFrame
        title="Claims Glossary"
        description={`Searchable A–Z claims and Whip operations terminology. ${GLOSSARY.length} terms from the official Whip Glossary of Terms; original definitions retained.`}
        icon={BookOpen}
        className="max-w-5xl"
      >
        <section
          aria-label="Find terminology"
          className="space-y-4 rounded-xl border border-border bg-card p-4 text-card-foreground"
        >
          <div className="space-y-2">
            <label htmlFor="glossary-search" className="text-sm font-semibold">
              Search terms or definitions
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                ref={searchRef}
                id="glossary-search"
                type="search"
                autoComplete="off"
                placeholder="Try ACV, loss of use, or TNC period 1"
                aria-describedby="glossary-search-help"
                aria-controls="glossary-results"
                className="h-11 pl-9 pr-12 [&::-webkit-search-cancel-button]:appearance-none"
                value={search}
                onChange={event => setSearch(event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Escape" && !event.nativeEvent.isComposing)
                    clearSearch();
                }}
              />
              {search && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={clearSearch}
                  aria-label="Clear search"
                  className="absolute right-1 top-1/2 h-10 w-10 -translate-y-1/2 hover:bg-accent hover:text-accent-foreground"
                >
                  <X aria-hidden="true" />
                </Button>
              )}
            </div>
            <p
              id="glossary-search-help"
              className="text-xs leading-5 text-muted-foreground"
            >
              Search an acronym, full name, or words from a definition. All
              words must match; punctuation and capitalization do not matter.
            </p>
          </div>

          <fieldset className="min-w-0 space-y-2">
            <legend className="text-xs font-semibold text-muted-foreground">
              Category
            </legend>
            <div className="flex flex-wrap gap-2">
              {GLOSSARY_CATEGORIES.map(cat => {
                const count =
                  cat === "All"
                    ? allSearchMatches.length
                    : allSearchMatches.filter(entry => entry.cat === cat)
                        .length;
                return (
                  <Button
                    key={cat}
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={activeCat === cat}
                    aria-controls="glossary-results"
                    aria-label={`${cat} category, ${count} terms`}
                    onClick={() => setActiveCat(cat)}
                    className={`min-h-10 border-border ${activeCat === cat ? "border-primary bg-accent text-accent-foreground dark:bg-accent font-semibold" : "bg-card text-card-foreground hover:bg-accent hover:text-accent-foreground"}`}
                  >
                    {cat}
                    <span className="text-xs tabular-nums" aria-hidden="true">
                      {count}
                    </span>
                  </Button>
                );
              })}
            </div>
          </fieldset>

          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="min-h-10 hover:bg-accent hover:text-accent-foreground"
            >
              <RotateCcw aria-hidden="true" />
              Reset all filters
            </Button>
          )}
        </section>

        {!isSearching && filtered.length > 0 && (
          <nav
            aria-label="Jump to glossary letter"
            className="space-y-2 rounded-xl border border-border bg-card p-4 text-card-foreground"
          >
            <p className="text-xs font-semibold text-muted-foreground">
              Browse A–Z{" "}
              <span className="font-normal">· # includes numbers</span>
            </p>
            <div className="flex flex-wrap gap-1">
              {GLOSSARY_LETTERS.map(letter =>
                availableLetters.has(letter) ? (
                  <a
                    key={letter}
                    href={`#${glossaryGroupId(letter)}`}
                    aria-label={`Jump to ${letter === "#" ? "numbered terms" : letter}`}
                    onClick={event => {
                      event.preventDefault();
                      const heading = document.getElementById(
                        glossaryGroupId(letter)
                      );
                      heading?.focus({ preventScroll: true });
                      heading?.scrollIntoView({
                        block: "start",
                        behavior: "instant",
                      });
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-card text-sm font-semibold text-card-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {letter}
                  </a>
                ) : (
                  <span
                    key={letter}
                    aria-label={`${letter}: no terms in this category`}
                    className="flex h-10 w-10 items-center justify-center text-sm text-muted-foreground"
                  >
                    {letter}
                  </span>
                )
              )}
            </div>
          </nav>
        )}

        <section
          id="glossary-results"
          aria-labelledby="glossary-results-heading"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              id="glossary-results-heading"
              className="text-base font-semibold"
            >
              {isSearching ? "Search results" : "Definitions"}
            </h2>
            <p
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="break-words text-xs leading-5 text-muted-foreground"
            >
              {filtered.length} of {GLOSSARY.length} term
              {filtered.length === 1 ? "" : "s"}
              {activeCat !== "All" && ` in ${activeCat}`}
              {isSearching ? " · best term matches first" : " · A–Z"}
            </p>
          </div>

          {filtered.length === 0 ? (
            <div className="space-y-3 rounded-xl border border-dashed border-border bg-card p-5 text-card-foreground">
              <h3 className="text-base font-semibold">No matching terms</h3>
              <p className="break-words text-sm leading-6 text-muted-foreground">
                {isSearching
                  ? `No definitions match “${search.trim()}”${activeCat !== "All" ? ` in ${activeCat}` : ""}.`
                  : `No terms are available in ${activeCat}.`}
                {activeCat !== "All" && allSearchMatches.length > 0
                  ? ` ${allSearchMatches.length} matching ${allSearchMatches.length === 1 ? "term is" : "terms are"} available in other categories.`
                  : " Try fewer words, an acronym, or words from the definition."}
              </p>
              <div className="flex flex-wrap gap-2">
                {activeCat !== "All" && allSearchMatches.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setActiveCat("All")}
                    className="min-h-10 bg-card text-card-foreground hover:bg-accent hover:text-accent-foreground"
                  >
                    Search all categories
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={resetFilters}
                  className="min-h-10 bg-card text-card-foreground hover:bg-accent hover:text-accent-foreground"
                >
                  <RotateCcw aria-hidden="true" />
                  Reset search and categories
                </Button>
              </div>
            </div>
          ) : isSearching ? (
            <div className="space-y-3">
              {filtered.map(entry => (
                <DefinitionCard key={entry.term} entry={entry} />
              ))}
            </div>
          ) : (
            grouped.map(group => (
              <section
                key={group.letter}
                aria-labelledby={glossaryGroupId(group.letter)}
                className="space-y-3"
              >
                <h2
                  id={glossaryGroupId(group.letter)}
                  tabIndex={-1}
                  className="scroll-mt-24 rounded-md border-b border-border py-2 text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {group.letter === "#" ? "# · Numbered terms" : group.letter}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {group.entries.length}{" "}
                    {group.entries.length === 1 ? "term" : "terms"}
                  </span>
                </h2>
                {group.entries.map(entry => (
                  <DefinitionCard key={entry.term} entry={entry} />
                ))}
              </section>
            ))
          )}
        </section>
      </ResourcePageFrame>
    </WhipLayout>
  );
}
