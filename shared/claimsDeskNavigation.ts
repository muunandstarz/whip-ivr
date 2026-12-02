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
    | "training";
};

export function claimsDeskGroups(admin: boolean, isImpersonating: boolean) {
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
        },
        { href: REFERENCE_HUB_PATH, label: "Reference Hub", icon: "reference" },
      ],
    },
    {
      label: "LEARN",
      items: [{ href: "/training", label: "Training", icon: "training" }],
    },
  ] as { label: string; items: ClaimsDeskNavItem[] }[];
}

export function intakeSearchPath(query: string) {
  const trimmed = query.trim();
  return trimmed ? `/intake?q=${encodeURIComponent(trimmed)}` : "/intake";
}

export function navItemActive(location: string, href: string) {
  const path = location.split("?")[0];
  const target = href.split("?")[0];
  return target === "/"
    ? path === "/"
    : path === target || path.startsWith(`${target}/`);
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
    | "settings";
  group: "Knowledge & policies" | "Workspaces" | "Administration";
  adminOnly?: boolean;
};

// Five rebuilding tools, Tickets, Claims QA and Loss Intake deliberately have no
// discoverable entries. Their original code, routes and stored data are retained.
// Mailroom and Mail Bot stay indefinitely paused, even if old feature flags exist.
const REFERENCE_RESOURCES: readonly ReferenceResource[] = [
  {
    href: "/kb/klutch-policy-documents",
    label: "Klutch Policy Documents",
    description: "Existing policy documents and declarations workspace.",
    icon: "document",
    group: "Knowledge & policies",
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
  {
    href: "/reports",
    label: "Reports",
    description: "Existing reports and exports.",
    icon: "performance",
    group: "Administration",
    adminOnly: true,
  },
  {
    href: "/ivr-setup",
    label: "IVR Setup",
    description:
      "Existing IVR configuration reference; call handling is unchanged.",
    icon: "settings",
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
