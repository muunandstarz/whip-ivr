import {
  MARYLAND_POA_FORM,
  resolveTLPoaMode,
  isTLPoaRequired,
  validateTLDraft,
  packetSlots,
  slotLabels,
  tlSettlementAdjustmentsSchema,
  type AttachmentSelection,
  type AvowAsset,
  type TLDraft,
} from "./avowprint";

/** Packet jurisdiction only; never an owner mailing address or a tax/fee schedule. */
export const tlPacketStates = [
  ["AL", "Alabama"],
  ["AK", "Alaska"],
  ["AZ", "Arizona"],
  ["AR", "Arkansas"],
  ["CA", "California"],
  ["CO", "Colorado"],
  ["CT", "Connecticut"],
  ["DE", "Delaware"],
  ["DC", "District of Columbia"],
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["HI", "Hawaii"],
  ["ID", "Idaho"],
  ["IL", "Illinois"],
  ["IN", "Indiana"],
  ["IA", "Iowa"],
  ["KS", "Kansas"],
  ["KY", "Kentucky"],
  ["LA", "Louisiana"],
  ["ME", "Maine"],
  ["MD", "Maryland"],
  ["MA", "Massachusetts"],
  ["MI", "Michigan"],
  ["MN", "Minnesota"],
  ["MS", "Mississippi"],
  ["MO", "Missouri"],
  ["MT", "Montana"],
  ["NE", "Nebraska"],
  ["NV", "Nevada"],
  ["NH", "New Hampshire"],
  ["NJ", "New Jersey"],
  ["NM", "New Mexico"],
  ["NY", "New York"],
  ["NC", "North Carolina"],
  ["ND", "North Dakota"],
  ["OH", "Ohio"],
  ["OK", "Oklahoma"],
  ["OR", "Oregon"],
  ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"],
  ["SC", "South Carolina"],
  ["SD", "South Dakota"],
  ["TN", "Tennessee"],
  ["TX", "Texas"],
  ["UT", "Utah"],
  ["VT", "Vermont"],
  ["VA", "Virginia"],
  ["WA", "Washington"],
  ["WV", "West Virginia"],
  ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
] as const;
export type TLPacketState = (typeof tlPacketStates)[number][0];
const identity = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLowerCase();
export function normalizeTLPacketState(value: string): TLPacketState | null {
  return (
    tlPacketStates.find(
      ([code, name]) =>
        identity(code) === identity(value) || identity(name) === identity(value)
    )?.[0] ?? null
  );
}
export function tlPacketStateName(value: string): string {
  return (
    tlPacketStates.find(
      ([code]) => code === normalizeTLPacketState(value)
    )?.[1] ?? value.trim()
  );
}

/** Labels are approved; email addresses must come from verified staff directory data. */
export const tlLetterHandlers = ["Giovanni Cabrera", "Monique Scott"] as const;
export type TLLetterHandler = (typeof tlLetterHandlers)[number];
export function normalizeTLLetterHandler(
  value: string
): TLLetterHandler | null {
  if (["gioni cabrera", "giovanni cabrera"].includes(identity(value)))
    return "Giovanni Cabrera";
  return identity(value) === "monique scott" ? "Monique Scott" : null;
}

/** Call on explicit state selection only. Originals, addresses, tax, fees and contracts are untouched. */
export function tlPacketStatePatch(state: TLPacketState): Partial<TLDraft> {
  return {
    claimState: state,
    poaMode: state === "MD" ? "maryland" : "uploaded",
    ...(state === "MD" ? MARYLAND_POA_FORM : {}),
  };
}

/** New unsigned preparation checks. Never apply these as a migration to frozen manifests. */
export function tlPacketStateReviewIssues(draft: TLDraft): string[] {
  const state = normalizeTLPacketState(draft.claimState);
  const issues: string[] = [];
  if (!state)
    issues.push(
      "Claim state is unsupported or missing. Select a US state or District of Columbia; the saved value is retained for review."
    );
  if (
    draft.variant === "1" &&
    state !== "MD" &&
    resolveTLPoaMode(draft) === "maryland"
  ) {
    issues.push(
      "Selected-state POA choice needs review: a non-Maryland packet requires an approved uploaded form. Apply the selected-state POA choice; retained originals and manual wording are unchanged."
    );
  }
  if (!state) return issues;
  const name = tlPacketStateName(state);
  for (const [key, text] of Object.entries(draft.edits)) {
    const stateMentions =
      text.match(
        new RegExp(
          `\\b(?:${tlPacketStates
            .map(([, label]) => label)
            .sort((a, b) => b.length - a.length)
            .join("|")})\\b`,
          "gi"
        )
      ) ?? [];
    const mentioned = tlPacketStates.filter(([, label]) =>
      stateMentions.some(mention => identity(mention) === identity(label))
    );
    const governingCode =
      /(?:laws?\s+of\s+(?:the\s+)?(?:state\s+of\s+)?|governed\s+by\s+)([A-Z]{2})(?=[\s.,;]|$)/.exec(
        text
      )?.[1];
    const conflicting =
      mentioned.some(([code]) => code !== state) ||
      (governingCode && normalizeTLPacketState(governingCode) !== state);
    const unconfirmedLaw =
      key === "release6" &&
      !mentioned.some(([code]) => code === state) &&
      governingCode !== state;
    if (conflicting || unconfirmedLaw)
      issues.push(
        `State-bearing wording override (${key}) needs review for ${name}: update the literal paragraph or reset this paragraph to the current built default. Manual contracts are not overwritten.`
      );
  }
  return issues;
}

/** Stable names/data-tl-control targets, shared by the yellow summary and parent blockers. */
export function tlPacketIssueTarget(issue: string): string {
  const wording = /State-bearing wording override \(([^)]+)\)/i.exec(issue);
  if (wording) return `edits.${wording[1]}`;
  const adjustment =
    /Settlement adjustment (\d+) (label|description|amount|type|action|id)/i.exec(
      issue
    );
  if (adjustment)
    return `settlementAdjustments.${Number(adjustment[1]) - 1}.${({ description: "label", action: "type", id: "label" } as Record<string, string>)[adjustment[2].toLowerCase()] ?? adjustment[2].toLowerCase()}`;
  if (/governing[- ]law|release paragraph 6/i.test(issue))
    return "edits.release6";
  if (/shipping[- ]label|shipping label|title-return|title return/i.test(issue))
    return "upload.document";
  if (
    /selected-state POA|Maryland POA mode|Restore the supplied Maryland/i.test(
      issue
    )
  )
    return "poaMode";
  if (/representative.*email/i.test(issue)) return "poaRepresentativeEmail";
  if (
    /POA form name and number|state POA form name|state POA form number|VR[-– ]?470.*relabeled/i.test(
      issue
    )
  )
    return "poaFormName";
  if (
    /state power of attorney|approved state POA PDF|uploaded POA|POA.*upload|power of attorney.*source/i.test(
      issue
    )
  )
    return "upload.poa";
  const source = /^(CCC valuation|Driver[’']s license|Registration|Title)\b/i
    .exec(issue)?.[1]
    ?.toLowerCase();
  if (source)
    return `upload.${source.startsWith("ccc") ? "ccc" : source.startsWith("driver") ? "license" : source}`;
  if (/co-owner.*email/i.test(issue)) return "coOwnerEmail";
  if (/co-owner.*(?:legal name|full name)/i.test(issue)) return "coOwnerName";
  if (/co-owner.*street/i.test(issue)) return "coOwnerStreet";
  if (/co-owner.*city/i.test(issue)) return "coOwnerCity";
  if (/co-owner.*state/i.test(issue)) return "coOwnerState";
  if (/co-owner.*ZIP/i.test(issue)) return "coOwnerZip";
  if (/co-owner/i.test(issue)) return "hasCoOwner";
  if (/claimant.*email/i.test(issue)) return "claimantEmail";
  if (/claimant.*name/i.test(issue)) return "claimantName";
  if (/street address/i.test(issue)) return "street";
  if (/^City\b/i.test(issue)) return "city";
  if (/mailing state/i.test(issue)) return "state";
  if (/^ZIP\b/i.test(issue)) return "zip";
  if (/claim number/i.test(issue)) return "claimNumber";
  if (/claim state|packet state/i.test(issue)) return "claimState";
  if (/named operator/i.test(issue)) return "operatorName";
  if (/handler|directory|handler copy/i.test(issue)) return "handlerName";
  if (/salutation/i.test(issue)) return "salutation";
  if (/letter date/i.test(issue)) return "letterDate";
  if (/date of loss|settlement date/i.test(issue)) return "dateOfLoss";
  if (/\bVIN\b/i.test(issue)) return "vin";
  if (/storage facility/i.test(issue)) return "storageFacility";
  if (/mileage|odometer/i.test(issue)) return "mileage";
  if (
    /adjustment|post-tax deduction|settlement amount cannot be negative/i.test(
      issue
    )
  )
    return "settlementAdjustments";
  if (/salvage/i.test(issue)) return "salvage";
  if (/tax percentage|tax rate|tax.*between 0 and 30/i.test(issue))
    return "taxRate";
  if (/DMV fee/i.test(issue)) return "dmvFee";
  if (/adjusted.*value|vehicle value|settlement amount.*large/i.test(issue))
    return "adjustedValue";
  if (/^Vehicle\b/i.test(issue)) return "vehicle";
  if (/wording|overflow|paragraph/i.test(issue)) return "wording";
  if (/POA|power of attorney/i.test(issue)) return "poaMode";
  return "packetReview";
}

/** Same advisory checks for preparation and parent Continue blockers; no mutation, I/O or effects. */
export function tlPacketPreparationIssues(
  value: TLDraft,
  attachments: AttachmentSelection,
  assets: readonly AvowAsset[]
): string[] {
  const poaRequired = isTLPoaRequired(value);
  const maryland = resolveTLPoaMode(value) === "maryland";
  const selectedHandler = normalizeTLLetterHandler(value.handlerName);
  const MD_FORM = MARYLAND_POA_FORM;
  const adjustments = tlSettlementAdjustmentsSchema.safeParse(
    value.settlementAdjustments ?? []
  );
  const errors = validateTLDraft(
    poaRequired ? value : { ...value, mileage: "", poaRepresentativeEmail: "" }
  );
  if (!adjustments.success)
    for (const issue of adjustments.error.issues) {
      if (
        typeof issue.path[0] === "number" &&
        typeof issue.path[1] === "string"
      )
        errors.push(
          `Settlement adjustment ${issue.path[0] + 1} ${issue.path[1]}: ${issue.message}`
        );
    }
  errors.push(...tlPacketStateReviewIssues(value));
  if (!selectedHandler)
    errors.push(
      "Letter handler needs an explicit approved choice. The saved handler is retained; choose Giovanni Cabrera or Monique Scott."
    );
  if (
    value.claimantEmail &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.claimantEmail)
  )
    errors.push("Enter a valid claimant email address.");
  for (const slot of packetSlots) {
    if (!attachments[slot].length && !value.unavailable[slot].trim())
      errors.push(
        `${slotLabels[slot]}: upload files or mark unavailable and enter a reviewed note.`
      );
    if (attachments[slot].length && value.unavailable[slot].trim())
      errors.push(
        `${slotLabels[slot]} cannot have both selected files and an unavailable note.`
      );
  }
  for (const slot of [...packetSlots, "poa", "document"] as const) {
    if (slot === "poa" && !poaRequired) continue;
    if (
      attachments[slot].some(
        assetId =>
          !assets.some(asset => asset.id === assetId && asset.slot === slot)
      )
    )
      errors.push(
        `${slot === "document" ? "Shipping label" : slotLabels[slot]} has a missing or mismatched selected source.`
      );
  }
  if (attachments.document.length) {
    if (value.variant !== "1" || value.titleReturnInstructions !== true)
      errors.push(
        "Shipping label requires variant 1 with title-return instructions enabled. Enable the applicable option or explicitly remove the label selection; originals are retained."
      );
    if (attachments.document.length !== 1)
      errors.push("Select only one shipping-label PDF before generating.");
    if (
      attachments.document.some(assetId => {
        const source = assets.find(
          asset => asset.id === assetId && asset.slot === "document"
        );
        return (
          source &&
          !(
            source.mimeType === "application/pdf" &&
            Number.isInteger(source.pages) &&
            source.pages > 0 &&
            source.size > 0 &&
            source.size <= 50 * 1024 * 1024
          )
        );
      })
    )
      errors.push(
        "Shipping label must be one actual PDF, 50 MB or smaller, with valid page metadata. Remove or replace the invalid selection."
      );
  }
  if (poaRequired && !maryland) {
    if (attachments.poa.length !== 1)
      errors.push(
        "Use a different POA: one actual approved state POA PDF upload is required."
      );
    if (
      !value.poaFormName.trim() ||
      !value.poaFormNumber.trim() ||
      /VR[-– ]?470/i.test(value.poaFormNumber)
    )
      errors.push(
        "Enter the approved state POA form name and number; Maryland VR-470 cannot be relabeled."
      );
  } else if (poaRequired) {
    if (attachments.poa.length)
      errors.push(
        "Maryland POA mode uses the supplied authentic VR-470; remove any uploaded POA selection."
      );
    if (
      value.poaFormName !== MD_FORM.poaFormName ||
      value.poaFormNumber !== MD_FORM.poaFormNumber
    )
      errors.push("Restore the supplied Maryland form name and number.");
  }

  return Array.from(new Set(errors));
}
