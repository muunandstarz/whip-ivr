// Local presentation helpers only. These do not approve an escalation, file a
// complaint, retain counsel, create approved correspondence, or persist data.
export const CHECKLIST_REQUIRED = [
  "Recorded statement from the insured driver",
  "Confirmed date and time of loss",
  "Rideshare status at time of loss (Period 0 / 1 / 2 / 3)",
  "Photos — Whip vehicle damage",
  "Photos — third-party vehicle (if available)",
  "Written denial from the third-party carrier",
  "Statements from all involved parties",
] as const;
export const CHECKLIST_OBTAIN = [
  "Police report (required if one was filed)",
  "Witness statements",
] as const;
export const CHECKLIST_OPTIONAL = [
  "Scene photos",
  "Dashcam or telematics data",
  "Driver prior claim history",
  "Vehicle inspection or repair estimate",
] as const;
export const DECISION_ROWS = [
  ["Under $3,000", "Any", "Any", "Any", "Auto-Close"],
  [
    "$3,000+",
    "Missing required items",
    "N/A",
    "N/A",
    "Hold — Get Missing Docs",
  ],
  [
    "$3,000+",
    "All required present",
    "Needs review",
    "Denied",
    "Roundtable — Supervisor Required",
  ],
  [
    "$3,000+",
    "All required present",
    "Confirmed defensible",
    "Denied",
    "Email — Liability Stance (Template 1)",
  ],
  [
    "$3,000+",
    "All required present",
    "Confirmed defensible",
    "No response or continued denial",
    "File DOI Complaint (selective) + Email Template 2",
  ],
  [
    "$3,000+",
    "All required present",
    "Confirmed defensible",
    "DOI filed — still no resolution",
    "Notice of Litigation (Template 3)",
  ],
  [
    "$3,000+",
    "All required present",
    "Confirmed defensible",
    "No response to notice by deadline",
    "Retain Counsel (Template 4)",
  ],
] as const;
export const TEMPLATE_REFERENCES = DECISION_ROWS.slice(3).map((row, index) => ({
  id: String(index + 1),
  label: row[4],
  conditions: row.slice(0, 4).join(" · "),
}));
export const SITUATIONS = [
  {
    id: "denial",
    title: "Carrier Denies Liability",
    steps: [
      "Within 5 business days — review denial thoroughly. Compare to police report and evidence.",
      "Identify weaknesses or unsupported conclusions in the denial.",
      "If denial lacks merit: send written rebuttal citing specific evidence. 10-day response deadline.",
      "If denial stands: evaluate cost-benefit of litigation. Issue Notice of Intent to File Suit OR close if not economically viable — document either way.",
    ],
  },
  {
    id: "low-offer",
    title: "Carrier Makes Low Offer",
    steps: [
      "Within 5 business days — evaluate liability strength. Calculate recovery vs. risk.",
      "Determine counter strategy.",
      "If offer is materially low: send structured counteroffer. Reinforce liability position and evidence. Set 10-day deadline.",
      "If negotiations stall: escalate to DOI complaint or litigation notice.",
    ],
  },
  {
    id: "no-response",
    title: "Carrier Ignores Demand",
    steps: [
      "Follow the strict cadence — non-response does not pause the file. Day 7 → 21 → 30 → 45 escalation action.",
      "After Day 45 with no response: file DOI complaint, issue Notice of Intent to File Suit, or prepare litigation referral package. Document whichever action is taken.",
    ],
  },
] as const;
export const DOI_LINKS = [
  {
    state: "Maryland",
    code: "MD",
    url: "https://www.insurance.maryland.gov/Pages/consumer/fileacomplaint.aspx",
  },
  {
    state: "Georgia",
    code: "GA",
    url: "https://oci.georgia.gov/file-complaint",
  },
  {
    state: "Illinois",
    code: "IL",
    url: "https://insurance.illinois.gov/Pages/Complaints.aspx",
  },
  {
    state: "Pennsylvania",
    code: "PA",
    url: "https://www.insurance.pa.gov/Consumers/Pages/FilingAComplaint.aspx",
  },
  {
    state: "Florida",
    code: "FL",
    url: "https://www.myfloridacfo.com/division/consumers/filing-a-complaint",
  },
  {
    state: "Virginia",
    code: "VA",
    url: "https://www.scc.virginia.gov/pages/Received-a-Notice-from-Your-Insurance-Company",
  },
] as const;
export const MARKETS = [
  { code: "MD", label: "Maryland" },
  { code: "DC", label: "District of Columbia" },
  { code: "VA", label: "Virginia" },
  { code: "FL", label: "Florida" },
  { code: "GA", label: "Georgia" },
  { code: "IL", label: "Illinois" },
  { code: "PA", label: "Pennsylvania" },
] as const;
export const ATTORNEYS = [
  {
    id: "lapidus",
    market: "Maryland · DC · Virginia",
    states: ["MD", "DC", "VA"],
    name: "Jack D. Lapidus",
    role: "Partner — Thomas, Thomas & Hafer, LLP",
    description:
      "Insurance defense, general liability, and motor vehicle negligence. Lead counsel in MD, VA, and DC courts. Super Lawyers 2015–2025. President, DC Defense Lawyers Association.",
    phone: "(202) 978-2052",
    phoneHref: "tel:2029782052",
    email: "jlapidus@tthlaw.com",
    emailHref: "mailto:jlapidus@tthlaw.com",
    office: "Washington, DC (Thomas, Thomas & Hafer)",
    bar: "MD, VA, DC — 4th Circuit, SCOTUS",
    url: "https://www.tthlaw.com/people/jack-d-lapidus/",
    linkLabel: "View profile",
  },
  {
    id: "topkin",
    market: "Florida",
    states: ["FL"],
    name: "Sandy Topkin",
    role: "Managing Partner — Topkin & Partlow, PL",
    description:
      "23+ years defending self-insured corporations. Civil litigation, premises liability, products liability, insurance coverage opinions, and PIP. Chambers-ranked coverage partners.",
    phone: "(954) 422-8422",
    phoneHref: "tel:9544228422",
    email: "Confirm with Sandy directly",
    emailHref: "",
    office: "Deerfield Beach, FL",
    bar: "Florida",
    url: "https://www.topkinlaw.com/",
    linkLabel: "View firm",
  },
  {
    id: "stevens",
    market: "Georgia",
    states: ["GA"],
    name: "Kimberly D. Stevens",
    role: "Attorney — Hawkins Parnell & Young LLP",
    description:
      "Complex business disputes, gig-economy litigation, premises and product liability, and catastrophic injuries. Former in-house counsel. Appointed mentor, GA Supreme Court. Bar: MI and GA.",
    phone: "Confirm direct line",
    phoneHref: "",
    email: "Confirm email",
    emailHref: "",
    office: "303 Peachtree St NE, Suite 4000, Atlanta, GA 30308",
    bar: "GA, MI — federal courts, multiple states",
    url: "https://www.hpylaw.com/kimberly-d-stevens/",
    linkLabel: "View profile",
  },
] as const;
export type Attorney = (typeof ATTORNEYS)[number];
export type ReviewContext = {
  claimReference: string;
  carrier: string;
  market: string;
  situation: string;
  notes: string;
};
export const EMPTY_CONTEXT: ReviewContext = {
  claimReference: "",
  carrier: "",
  market: "",
  situation: "",
  notes: "",
};

export function matchesSearch(text: string, query: string): boolean {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const haystack = text.toLocaleLowerCase();
  return terms.every(term => haystack.includes(term));
}
export function filterAttorneys(query: string, market: string): Attorney[] {
  return ATTORNEYS.filter(
    attorney =>
      (!market || attorney.states.some(state => state === market)) &&
      matchesSearch(
        [
          attorney.market,
          ...attorney.states,
          attorney.name,
          attorney.role,
          attorney.description,
          attorney.phone,
          attorney.email,
          attorney.office,
          attorney.bar,
        ].join(" "),
        query
      )
  );
}
export function checklistReadiness(checked: ReadonlySet<string>) {
  const missing = CHECKLIST_REQUIRED.filter(item => !checked.has(item));
  return {
    complete: CHECKLIST_REQUIRED.length - missing.length,
    total: CHECKLIST_REQUIRED.length,
    missing,
  };
}
export function buildAttorneyContact(attorney: Attorney): string {
  return [
    attorney.name,
    attorney.role,
    attorney.market,
    `Phone: ${attorney.phone}`,
    `Email: ${attorney.email}`,
    `Office: ${attorney.office}`,
    `Bar: ${attorney.bar}`,
    attorney.url,
    "Confirm contact details and firm information before engagement. Supervisor approval and unresolved Templates 1–3 are required before engagement.",
  ].join("\n");
}
export function buildReviewNotes(
  context: ReviewContext,
  checked: ReadonlySet<string>,
  templateId: string
): string {
  const readiness = checklistReadiness(checked);
  const template = TEMPLATE_REFERENCES.find(item => item.id === templateId);
  const provided = (value: string) => value.trim() || "[Not provided]";
  return [
    "DENIED CLAIM ESCALATION — LOCAL REVIEW NOTES",
    "Not approved correspondence or authorization to escalate. Nothing has been sent, filed, saved to a claim, or scheduled.",
    `Claim reference: ${provided(context.claimReference)}`,
    `Third-party carrier: ${provided(context.carrier)}`,
    `Market: ${MARKETS.find(item => item.code === context.market)?.label || "[Not selected]"}`,
    `Situation: ${SITUATIONS.find(item => item.id === context.situation)?.title || "[Not selected]"}`,
    `Required checklist: ${readiness.complete}/${readiness.total} confirmed locally; supervisor review still required.`,
    "Missing required items:",
    ...(readiness.missing.length
      ? readiness.missing.map(item => `- ${item}`)
      : ["- None marked missing; not an approval."]),
    "Other items confirmed locally:",
    ...[...CHECKLIST_OBTAIN, ...CHECKLIST_OPTIONAL]
      .filter(item => checked.has(item))
      .map(item => `- ${item}`),
    `Template reference: ${template?.label || "[Not selected]"}`,
    ...(template
      ? [
          `Decision-matrix conditions: ${template.conditions}`,
          "Reference only: approved Templates 1–4 letter bodies are not stored on this page.",
        ]
      : []),
    `Review context: ${provided(context.notes)}`,
    "Every escalation must be approved before it happens. Whip is not a member of ARB.",
  ].join("\n");
}
export async function copyLocalText(
  text: string,
  clipboard?: { writeText: (text: string) => Promise<void> }
): Promise<{ ok: boolean; message: string }> {
  if (!clipboard?.writeText)
    return {
      ok: false,
      message: "Clipboard is unavailable. Select and copy the text manually.",
    };
  try {
    await clipboard.writeText(text);
    return {
      ok: true,
      message:
        "Copied to clipboard only. Nothing was sent or saved to a claim.",
    };
  } catch {
    return {
      ok: false,
      message: "Copy failed. Retry copy or select and copy the text manually.",
    };
  }
}

export type MatrixConditions = {
  claimValue: "" | "under" | "over";
  documentation: "" | "missing" | "present";
  liability: "" | "review" | "defensible" | "not-defensible";
  response:
    | ""
    | "denied"
    | "continued"
    | "doi-unresolved"
    | "notice-expired"
    | "low-offer";
  policeReport: "" | "not-filed" | "filed";
  approval: "" | "approved" | "not-approved";
};
export const EMPTY_MATRIX: MatrixConditions = {
  claimValue: "",
  documentation: "",
  liability: "",
  response: "",
  policeReport: "",
  approval: "",
};
export type MatrixResult = {
  rowIndex: number | null;
  action: string;
  information: string[];
  contactSection: "checklist" | "review" | "doi" | "litigation" | "attorneys";
  approval: string;
};
export function resolveSourceMatrix(
  conditions: MatrixConditions,
  checked: ReadonlySet<string>
): MatrixResult {
  const missing = checklistReadiness(checked).missing;
  const approval =
    conditions.approval === "approved"
      ? "Supervisor approval reported locally — verify recorded approval before any escalation. This page does not approve an action."
      : "No supervisor approval confirmed locally — every escalation must be approved before it happens.";
  const unknown = (information: string[]): MatrixResult => ({
    rowIndex: null,
    action: "Unknown / no approved path identified",
    information,
    contactSection: "review",
    approval,
  });
  const matched = (
    rowIndex: number,
    information: string[],
    contactSection: MatrixResult["contactSection"]
  ): MatrixResult => ({
    rowIndex,
    action: DECISION_ROWS[rowIndex][4],
    information,
    contactSection,
    approval,
  });
  if (!conditions.claimValue)
    return unknown([
      "Confirm which source claim-value band applies. No claim amount is inferred.",
    ]);
  if (conditions.claimValue === "under")
    return matched(
      0,
      [
        "Cost of legal pursuit exceeds recovery. Close the file and absorb the loss.",
        "Confirm claim value; document the file decision.",
      ],
      "review"
    );
  if (!conditions.documentation)
    return unknown([
      "Confirm whether all required documentation is present; use the pre-escalation checklist.",
    ]);
  if (conditions.documentation === "missing" || missing.length)
    return matched(
      1,
      [
        "Every required item must be confirmed before the claim goes to roundtable. Missing items = place on hold.",
        ...missing,
        "Police report (required if one was filed)",
      ],
      "checklist"
    );
  if (!conditions.policeReport)
    return unknown([
      "Confirm whether a police report was filed. Police report (required if one was filed).",
    ]);
  if (conditions.policeReport === "filed" && !checked.has(CHECKLIST_OBTAIN[0]))
    return matched(
      1,
      ["Police report (required if one was filed)"],
      "checklist"
    );
  if (!conditions.liability || !conditions.response)
    return unknown([
      "Confirm the liability-review status and carrier response. All conditions in a row must be true to trigger that action.",
    ]);
  if (conditions.liability === "not-defensible")
    return unknown([
      "No decision-matrix row covers liability not confirmed defensible. Review the facts with a supervisor; do not infer a legal conclusion.",
    ]);
  if (conditions.liability === "review" && conditions.response === "denied")
    return matched(
      2,
      [
        "All required present",
        "Needs review",
        "Denied",
        "Roundtable — Supervisor Required",
      ],
      "review"
    );
  if (conditions.liability !== "defensible")
    return unknown([
      "No source decision-matrix row matches these conditions. Supervisor review is required; no legal action or contact is inferred.",
    ]);
  const responseRows = {
    denied: 3,
    continued: 4,
    "doi-unresolved": 5,
    "notice-expired": 6,
  } as const;
  if (conditions.response === "low-offer")
    return unknown([
      "The decision matrix has no low-offer row. Use the separate Carrier Makes Low Offer workflow: evaluate liability strength and recovery versus risk, then determine counter strategy.",
    ]);
  const rowIndex = responseRows[conditions.response];
  const information = [
    "All required present",
    "Confirmed defensible",
    DECISION_ROWS[rowIndex][3],
    "Every escalation must be approved before it happens.",
  ];
  if (rowIndex === 3)
    information.push(
      "Send written rebuttal citing specific evidence. 10-day response deadline."
    );
  if (rowIndex === 4)
    information.push(
      "DOI complaint is selective. Log DOI filing in the claim after submission."
    );
  if (rowIndex === 5)
    information.push(
      "Issue a formal Notice of Intent to File Suit with 10–14 day deadline. If no resolution → send suit referral package to outside counsel."
    );
  if (rowIndex === 6)
    information.push(
      "Engage only after supervisor approval and after Templates 1–3 have been sent without resolution.",
      "Suit Referral Package Must Include: full demand package, written liability summary, contact attempts, all carrier communications, denial/non-response documentation, and statute of limitations reviewed and confirmed."
    );
  return matched(
    rowIndex,
    information,
    rowIndex === 4
      ? "doi"
      : rowIndex === 5
        ? "litigation"
        : rowIndex === 6
          ? "attorneys"
          : "review"
  );
}
export function buildMatrixReview(
  context: ReviewContext,
  conditions: MatrixConditions,
  checked: ReadonlySet<string>
): string {
  const result = resolveSourceMatrix(conditions, checked);
  return [
    "DENIED ESCALATION — SOURCE MATRIX REVIEW ONLY",
    `Claim reference: ${context.claimReference.trim() || "[Not provided]"}`,
    `Third-party carrier: ${context.carrier.trim() || "[Not provided]"}`,
    `Market: ${MARKETS.find(item => item.code === context.market)?.label || "[Not selected]"}`,
    `Source next action: ${result.action}`,
    result.approval,
    "Evidence / required information / review criteria:",
    ...result.information.map(item => `- ${item}`),
    "This is not approved correspondence. Nothing has been sent, filed, saved to a claim, or scheduled. Whip is not a member of ARB.",
  ].join("\n");
}
export function buildSituationChecklist(
  situationId: string,
  checked: ReadonlySet<string>
): string {
  const situation = SITUATIONS.find(item => item.id === situationId);
  return [
    "DENIED ESCALATION — SITUATION REVIEW CHECKLIST",
    situation?.title || "[No source situation selected]",
    "Source next steps:",
    ...(situation?.steps.map((step, index) => `${index + 1}. ${step}`) || []),
    "Required Before Roundtable:",
    ...CHECKLIST_REQUIRED.map(
      item =>
        `- ${checked.has(item) ? "[Confirmed locally]" : "[Missing locally]"} ${item}`
    ),
    "Obtain If Available:",
    ...CHECKLIST_OBTAIN.map(item => `- ${item}`),
    "Optional:",
    ...CHECKLIST_OPTIONAL.map(item => `- ${item}`),
    "Review criteria: total recovery amount; strength of evidence; filing costs versus expected recovery; collectability of judgment.",
    "Every escalation must be approved before it happens. Nothing has been sent, filed, saved to a claim, or scheduled. Whip is not a member of ARB.",
  ].join("\n");
}
