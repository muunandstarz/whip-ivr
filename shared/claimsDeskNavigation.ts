import { readAcademyToolsNavigation } from "./academyToolsNavigation";

/** Claims Desk navigation only. Authorization stays in the existing pages/server. */
export const CLAIMS_PULSE_URL =
  "https://claude.ai/artifact/D4cSrZQwaMKCtiooyq8EQg";
export const REFERENCE_HUB_PATH = "/reference-hub";

export type ClaimsDeskNavItem = {
  href: string;
  label: string;
  icon:
    | "home"
    | "intake"
    | "performance"
    | "document"
    | "reference"
    | "training"
    | "calculator";
  /** An expandable route family; the parent is a disclosure, not a link. */
  children?: { href: string; label: string; external?: boolean }[];
};

export function claimsDeskGroups(admin: boolean, isImpersonating: boolean) {
  const calculators = referenceResources({
    authenticated: true,
    admin,
    isImpersonating,
  })
    .filter(resource => resource.group === "Featured calculators")
    .map(({ href, label, external }) => ({
      href,
      label,
      ...(external ? { external } : {}),
    }));
  return [
    {
      label: "WORK",
      items: [
        {
          href: admin && !isImpersonating ? "/" : "/my-dashboard",
          label: "Home",
          icon: "home",
        },
        {
          href: "/intake?return=1",
          label: "Intake Records",
          icon: "intake",
        },
        {
          href: "/call-tracking",
          label: "Call Performance",
          icon: "performance",
        },
      ],
    },
    {
      label: "TOOLS",
      items: [
        {
          href: "/doc-generator",
          label: "Document Generator",
          icon: "document",
          children: [
            { href: "/doc-generator", label: "Open Document Generator" },
          ],
        },
        { href: "/avowprint", label: "AvowPrint by Whip", icon: "document" },
        {
          href: `${REFERENCE_HUB_PATH}?category=${encodeURIComponent("Featured calculators")}`,
          label: "Calculators",
          icon: "calculator",
          children: calculators,
        },
        {
          href: REFERENCE_HUB_PATH,
          label: "Reference Hub",
          icon: "reference",
          children: [
            { href: REFERENCE_HUB_PATH, label: "All resources" },
            ...(
              [
                "Liability & recovery",
                "Knowledge & policies",
                "Workspaces",
              ] as const
            ).map(label => ({
              href: `${REFERENCE_HUB_PATH}?category=${encodeURIComponent(label)}`,
              label,
            })),
          ],
        },
      ],
    },
    {
      label: "LEARN",
      items: [
        {
          href: "/training",
          label: "Claims Academy",
          icon: "training",
          children: [
            { href: "/training", label: "Training" },
            { href: "/training?collection=tools", label: "Tools" },
          ],
        },
      ],
    },
  ] as { label: string; items: ClaimsDeskNavItem[] }[];
}

export function intakeSearchPath(query: string) {
  const trimmed = query.trim();
  return trimmed ? `/intake?q=${encodeURIComponent(trimmed)}` : "/intake";
}

export function navItemActive(
  location: string,
  href: string,
  search = location.split("?")[1] ?? ""
) {
  const path = location.split("?")[0];
  const target = href.split("?")[0];
  const pathActive =
    target === "/"
      ? path === "/"
      : path === target || path.startsWith(`${target}/`);
  if (!pathActive) return false;
  if (target === "/doc-generator" || target === REFERENCE_HUB_PATH) {
    const key = target === "/doc-generator" ? "tab" : "category";
    const current = new URLSearchParams(search).getAll(key);
    const expected = new URLSearchParams(href.split("?")[1] ?? "").getAll(key);
    return (
      current.length === expected.length &&
      current.every((value, index) => value === expected[index])
    );
  }
  if (target !== "/training") return pathActive;
  // Match the Academy's strict collection parser, including ambiguous queries.
  return (
    readAcademyToolsNavigation(search).collection ===
    readAcademyToolsNavigation(href.split("?")[1] ?? "").collection
  );
}

export function userInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  return (
    words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")
  ).toUpperCase();
}

/** Never infer Ready from rendering, a route, or a successfully loaded query. */
export function softphoneStatus(state: {
  sdkReady: boolean;
  sdkError?: string | null;
  callState: "idle" | "ringing" | "active" | "incoming" | "wrap_up";
}) {
  if (state.sdkError)
    return { label: "Unavailable", tone: "unavailable" } as const;
  if (!state.sdkReady)
    return { label: "Not connected", tone: "disconnected" } as const;
  switch (state.callState) {
    case "active":
      return { label: "In call", tone: "busy" } as const;
    case "incoming":
      return { label: "Incoming", tone: "busy" } as const;
    case "ringing":
      return { label: "Ringing", tone: "busy" } as const;
    case "wrap_up":
      return { label: "Wrap-up", tone: "busy" } as const;
    default:
      return { label: "Ready", tone: "ready" } as const;
  }
}

export type ReferenceResource = {
  href: string;
  label: string;
  description: string;
  icon:
    | "document"
    | "map"
    | "book"
    | "car"
    | "links"
    | "workspace"
    | "performance"
    | "settings"
    | "calculator";
  group:
    | "Featured calculators"
    | "Liability & recovery"
    | "Knowledge & policies"
    | "Workspaces"
    | "Administration";
  adminOnly?: boolean;
  external?: boolean;
};

// The sidebar's Calculators children are derived from this same featured list.
// Unselected Tickets and Claims QA remain hidden with their code/data retained.
// Mailroom and Mail Bot stay indefinitely paused, even if old feature flags exist.
const REFERENCE_RESOURCES: readonly ReferenceResource[] = [
  {
    href: "/pro-rata",
    label: "Pro Rata Calculator",
    description:
      "Allocate available limits across claimants and prepare the associated letters.",
    icon: "calculator",
    group: "Featured calculators",
  },
  {
    href: "/doc-generator?tab=lou-calculator",
    label: "Loss of Use Calculator",
    description:
      "Calculate documented loss of use and create the Insurance Direct LOU/DV demand with supporting schedules.",
    icon: "calculator",
    group: "Featured calculators",
  },
  {
    href: "https://dvcalc-unkzbfqd.manus.space/agent-login",
    label: "Diminished Value Calculator",
    description:
      "Open the dedicated DV appraisal system in a new tab, then attach the completed report to Insurance Direct.",
    icon: "calculator",
    group: "Featured calculators",
    external: true,
  },
  {
    href: "/doc-generator?tab=subro-demand",
    label: "Subrogation LOU & Demand Calculations",
    description:
      "Use the embedded LOU calculator and itemized settlement amounts in the subrogation demand packet.",
    icon: "calculator",
    group: "Featured calculators",
  },
  {
    href: "/doc-generator?tab=tl-settlement",
    label: "Total Loss Settlement Calculations",
    description:
      "Build source-matched total-loss packets, review valuation and salvage-first tax calculations, and track native AvowPrint signing.",
    icon: "calculator",
    group: "Featured calculators",
  },
  {
    href: "/kb/markets",
    label: "Market and Policy Directory",
    description: "Market contacts and policy reference information.",
    icon: "map",
    group: "Knowledge & policies",
  },
  {
    href: "/kb/reference-hub",
    label: "Coverage Reference",
    description:
      "Existing 50-state coverage, unauthorized-driver rules, total-loss fees and reference protocols.",
    icon: "book",
    group: "Knowledge & policies",
  },
  {
    href: "/kb/glossary",
    label: "Glossary",
    description: "Claims terminology and definitions.",
    icon: "book",
    group: "Knowledge & policies",
  },
  {
    href: "/kb/vehicle-anatomy",
    label: "Vehicle Anatomy",
    description: "Vehicle components and visual reference material.",
    icon: "car",
    group: "Knowledge & policies",
  },
  {
    href: "/kb/resources",
    label: "Resources & Links",
    description:
      "Existing claim systems, team channels and reference documents.",
    icon: "links",
    group: "Knowledge & policies",
  },
  {
    href: "/kb/liability-guide",
    label: "Liability Guide",
    description:
      "Organize loss facts, use the if-then evidence matrix and prepare a reviewed liability decision draft.",
    icon: "book",
    group: "Liability & recovery",
  },
  {
    href: "/kb/liability-guide?reference=traffic#liability-traffic-laws",
    label: "Traffic Laws",
    description:
      "Search selected state traffic provisions by collision topic, section and duty. Read the sources, conditions and roadway limits before applying them to liability.",
    icon: "book",
    group: "Liability & recovery",
  },
  {
    href: "/kb/liability-guide?reference=negligence#liability-state-rules",
    label: "Negligence Rules",
    description:
      "Compare contributory and comparative negligence references for the ten existing guide states, including thresholds, exceptions and filing-date caveats.",
    icon: "book",
    group: "Liability & recovery",
  },
  {
    href: "/kb/denied-escalation",
    label: "Denied Claim Escalation",
    description:
      "Use the if-then escalation guide, preserve disputed evidence and find contacts and next steps for a denied claim.",
    icon: "links",
    group: "Liability & recovery",
  },
  {
    href: "/kb/total-recon",
    label: "Total Recon Repairs",
    description:
      "Find repair shops, compare locations and prepare the claimant repair follow-up email.",
    icon: "car",
    group: "Knowledge & policies",
  },
  {
    href: "/medical-bill-review",
    label: "Medical / PIP Bill Review",
    description:
      "Review medical bills and prepare supported PIP payment or exhaustion letters.",
    icon: "document",
    group: "Workspaces",
  },
  {
    href: "/avowprint",
    label: "AvowPrint by Whip",
    description:
      "Prepare a PDF, place each recipient’s fields and manage native signing requests and completed copies.",
    icon: "document",
    group: "Workspaces",
  },
  {
    href: "/rental-handoff",
    label: "Rental Handoff",
    description: "Open the existing rental pickup and return workspace.",
    icon: "car",
    group: "Workspaces",
  },
  {
    href: "/claims-workspace",
    label: "Claims Workspace",
    description: "Open the existing claim workpad and tools.",
    icon: "workspace",
    group: "Workspaces",
  },
  {
    href: "/analytics",
    label: "Analytics",
    description: "Existing intake analysis and reporting.",
    icon: "performance",
    group: "Administration",
    adminOnly: true,
  },
];

export function referenceResources(viewer: {
  authenticated: boolean;
  admin: boolean;
  isImpersonating: boolean;
}) {
  if (!viewer.authenticated) return [];
  return REFERENCE_RESOURCES.filter(
    item => !item.adminOnly || (viewer.admin && !viewer.isImpersonating)
  );
}

/** Interim read-only contract until the authoritative Claims Desk snapshot exists.
 * The existing intake.list endpoint can filter open voicemail records, but cannot
 * count unreturned callbacks server-side. Never equate its paginated row count or
 * its unfiltered total with records to return. A truncated result is unknown.
 */
export const RETURNABLE_INTAKE_QUERY = {
  status: "open",
  intakeSource: "voicemail",
  limit: 500,
  offset: 0,
} as const;
export type ReturnableIntake = {
  status: string;
  source: string;
  callbackAt: Date | string | null;
  callbackPhone?: string | null;
  callerPhone?: string | null;
};
export function isReturnableIntake(record: ReturnableIntake) {
  return (
    record.status === "open" &&
    record.source === "voicemail" &&
    record.callbackAt == null
  );
}
export function returnableIntakeCount(
  result: { records: ReturnableIntake[]; total: number } | undefined
) {
  if (
    !result ||
    !Number.isSafeInteger(result.total) ||
    result.total < 0 ||
    result.records.length !== result.total
  )
    return null;
  return result.records.filter(isReturnableIntake).length;
}
