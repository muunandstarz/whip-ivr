import type { TLDraft } from "./avowprint";

export interface TLTitleReturnSection { heading: string; paragraphs: string[] }
export interface TLTitleReturnContent { title: string; introduction: string; sections: TLTitleReturnSection[]; labelStatus: string }

/** Never infer transfer instructions from a retained upload or a legacy draft. */
export function isTLTitleReturnApplicable(draft: Pick<TLDraft, "variant" | "titleReturnInstructions">): boolean {
  return draft.variant === "1" && draft.titleReturnInstructions === true;
}

/** Structural selection only. Included-label wording still requires successful PDF preparation and copying. */
export function validateTLTitleReturnLabelSelection(draft: Pick<TLDraft, "variant" | "titleReturnInstructions">, selectedCount: number): string[] {
  const errors: string[] = [];
  if (selectedCount > 0 && !isTLTitleReturnApplicable(draft)) errors.push("A return shipping label requires enabled title-return instructions and variant 1 (Whip takes the vehicle). Remove the selected label before changing this option or variant.");
  if (selectedCount > 1) errors.push("Select exactly one return shipping-label PDF, or no label for a preview.");
  return errors;
}

/** The native renderer passes true only after every normalized label PDF page was appended successfully. */
export function buildTLTitleReturnContent(draft: Pick<TLDraft, "variant" | "titleReturnInstructions">, includedLabel: boolean): TLTitleReturnContent | null {
  if (!isTLTitleReturnApplicable(draft)) return null;
  const labelStatus = includedLabel
    ? "A return shipping label is included at the end of this packet."
    : "A return shipping label is not included in this packet. Contact your handler or the title team before mailing the original title.";
  return {
    title: "TITLE RETURN INSTRUCTIONS",
    introduction: "Whip takes the vehicle under this settlement. Follow these steps to sign and return your original paper title to Whip. State title forms differ; this page does not identify a state-specific box or replace instructions from your handler or the title team.",
    labelStatus,
    sections: [
      { heading: "1. Check the original title before signing", paragraphs: [
        "Compare the legal owner name(s) and VIN on the original title with this packet and the vehicle. Resolve any difference with your handler or the title team before signing.",
        "If you are unsure, there is a lien, the title is electronic or missing, or the form requires a notary, contact your handler or the title team before signing. Follow any required notarization process; do not guess.",
      ] },
      { heading: "2. Sign only the title's seller / owner assignment area", paragraphs: [
        "Sign only in the original title's labeled seller/owner assignment signature area, using your name as printed on the title. Print your name and enter a date only where the title form requests them.",
        "Do not sign the buyer/purchaser, dealer, or lien-release areas. When both titled owners are required to sign, each owner must sign their own designated line. If the appropriate area or required owners are unclear, stop and ask the title team.",
        "Do not cross out entries, use white-out, or guess which box to complete. Electronic signatures on the settlement acceptance, release, and power of attorney do not sign the original paper title.",
      ] },
      { heading: "3. Keep copies and prepare the originals", paragraphs: [
        "Keep copies or clear photos for your records. Enclose the ORIGINAL signed title, not a copy, and any other original documents explicitly requested by your handler or the title team.",
      ] },
      { heading: "4. Return the originals to Whip", paragraphs: [
        labelStatus,
        ...(includedLabel ? ["Print the attached label and affix it securely to the shipping envelope or package. Use the destination and carrier shown on that label to send the originals to Whip; do not substitute a guessed mailing address. Retain the carrier receipt and tracking information."] : ["Do not mail the title to a guessed address. Obtain the return label or confirmed mailing instructions from your handler or the title team first. When mailing, retain the carrier receipt and tracking information."]),
      ] },
    ],
  };
}
