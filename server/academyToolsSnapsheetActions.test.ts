import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ACADEMY_TOOLS, toolMediaReady } from "../shared/academyToolsCatalog";

// Content regressions only: these fixtures describe approved teaching, not source-system actions.
const exposures = ACADEMY_TOOLS.find(module => module.id === "tools-snapsheet-exposures")!;
const financials = ACADEMY_TOOLS.find(module => module.id === "tools-snapsheet-financials")!;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

describe("approved Snapsheet contacts and exposures teaching scope", () => {
  it("pins the current title, revision, native chapters and distinct complete transcript sections", () => {
    expect(exposures).toMatchObject({
      title: "Snapsheet: contacts and exposures", order: 3, version: "snapsheet-exposures-20261207-v2",
    });
    expect(toolMediaReady(exposures)).toBe(true);
    expect(exposures.media!.duration).toBe(114.12);
    expect(exposures.media!.chapters).toEqual([
      { title: "Contact", start: 0 }, { title: "Exposure", start: 64.8 },
    ]);
    expect(exposures.media!.transcript.map(section => section.title)).toEqual(["Create a contact", "Create an exposure"]);
    expect(exposures.media!.transcript.map(section => hash(section.text))).toEqual([
      "253e975707f1ea6b167882ff2f280458cb97ff2a6d6b57c3bf0b9a1f38e01cd1",
      "a40ccd654acb12129e35cc1b95c8a049fdea906b0cd4e85b4dbf0e632c770e90",
    ]);
    const canonical = exposures.media!.transcript.map(section => section.text).join(" ");
    expect(canonical.split(/\s+/)).toHaveLength(248);
    expect(hash(canonical)).toBe("d2a902d8ff0eb800f55c511731b468e7315b80a6d4156156b8ff00fa4a8b9dd9");
  });

  it("teaches duplicate checking, confirmed contact details and verifying the saved training contact", () => {
    const contact = exposures.media!.transcript[0];
    expect(contact.title).toBe("Create a contact");
    for (const phrase of [
      "reviewing the existing names to avoid duplicates",
      "Choose Add Contact, then Person",
      "Alex TrainingContact, our clearly labeled training person",
      "choose a value only when the person's actual relationship is known",
      "attorney representation, contact restrictions, and minor status from confirmed information",
      "Keep unknown optional details blank, or use an explicit unknown choice when available",
      "Mark a preferred method when that preference is known",
      "select Save, then verify Alex TrainingContact appears in Contacts with the details you entered",
    ]) expect(contact.text).toContain(phrase);
  });

  it("creates the correctly linked bodily-injury exposure without asserting unsupported policy coverage", () => {
    const exposure = exposures.media!.transcript[1];
    expect(exposure.title).toBe("Create an exposure");
    for (const phrase of [
      "From Claim Details, find Injured Person Exposures and choose Add New",
      "Select Bodily Injury as the exposure type",
      "Choose Third Party for this example",
      "select Alex TrainingContact from the existing injured-person list",
      "Reusing the contact keeps the person linked correctly instead of creating a duplicate",
      "Review the policy, vehicle, and date of loss before making that selection",
      "This test policy lists a different vehicle",
      "leave Coverage unselected rather than attach an unsupported coverage",
      "choose Create Exposure",
      "Wait for the save to finish and verify the new Bodily Injury exposure is linked to Alex TrainingContact",
    ]) expect(exposure.text).toContain(phrase);
  });
});

describe("approved Snapsheet reserves and payments teaching scope", () => {
  it("pins the revised five-section financial scope and full 742-word approved narration", () => {
    expect(financials).toMatchObject({
      title: "Snapsheet: reserves and payments", order: 4, version: "snapsheet-financials-20261207-v2",
    });
    expect(toolMediaReady(financials)).toBe(true);
    expect(financials.media!.duration).toBe(324.12);
    expect(financials.media!.chapters).toEqual([
      { title: "Create and verify a training reserve", start: 0 },
      { title: "Prepare and discard a Payments Dev practice request", start: 53.04 },
      { title: "Record a notification-only training payment", start: 188.64 },
      { title: "Clarify Date Issued and confirm financial cleanup", start: 262.68 },
      { title: "Save the financial File Note and verify History", start: 278.36 },
    ]);
    expect(financials.media!.transcript.map(section => section.title)).toEqual([
      "Create and verify a training reserve",
      "Prepare and discard a Payments Dev practice request",
      "Record a notification-only training payment",
      "Clarify Date Issued and confirm financial cleanup",
      "Save the financial File Note and verify History",
    ]);
    const canonical = financials.media!.transcript.map(section => section.text).join(" ");
    expect(canonical.split(/\s+/)).toHaveLength(742);
    expect(hash(canonical)).toBe("b665c47e650e5cff70d23c772253e5f869e715e5401ac56132bcf7fc93a5b345");
  });

  it("distinguishes a target reserve from an increment and discloses the saved real ledger entry and reversal", () => {
    const reserve = financials.media!.transcript[0].text;
    for (const phrase of [
      "select the Toyota Corolla exposure",
      "Check the vehicle and claimant before entering an amount",
      "choose claim as cost type and insured vehicle damage as category",
      "New is the target reserve, not an additional five dollars",
      "Change shows the difference",
      "Test for training purposes, five dollar reserve, reverse after recording",
      "Review the exposure, coding, new amount, and change, then save",
      "Verify the saved reserve in financials",
      "This is a real ledger entry even on a test claim",
      "reverse the training financial entries off camera",
    ]) expect(reserve).toContain(phrase);
  });

  it("keeps Payments Dev practice unsent and separates required support and actual payment completion evidence", () => {
    const request = financials.media!.transcript[1].text;
    for (const phrase of [
      "In Slack, open Payments Dev and choose Payment Request Form",
      "close it without submitting",
      "Test for Training Do Not Pay",
      "Urgent is only for a payment needed before the next scheduled Tuesday or Friday",
      "Copy the claim number and full VIN from Snapsheet and add the direct claim link",
      "This test exposure has no driver linked, so we'll leave that field blank",
      "Our process requires supporting documentation even though Slack labels this field optional",
      "This clearly labeled training file has zero dollars due",
      "We are closing this practice form and confirming leave",
      "It has not been submitted for payment",
      "For a real completed payment, Sandra adds the paid reaction and posts the check images",
      "Match the actual date, payee, amount, and payment reference to that completion evidence",
      "record the payment in Snapsheet Financials as notification only",
    ]) expect(request).toContain(phrase);
  });

  it("records only a notification with correct exposure, reserve and payment checks and explicitly no funds issued", () => {
    const payment = financials.media!.transcript[2].text;
    for (const phrase of [
      "Select the payee from the claims contacts",
      "Metro Cars Leasing Corporation",
      "Choose the method that matches the completed payment",
      "This five dollar training entry uses EFT",
      "Set notification only to yes",
      "Snapsheet records the payment for claim accounting",
      "The funds originate outside Snapsheet",
      "use the actual issue date and supporting payment evidence",
      "This training entry has no issue date because no funds were sent",
      "add the Toyota Corolla exposure",
      "Choose partial or final to match the actual transaction",
      "Available reserve is five dollars",
      "Remaining reserve becomes zero",
      "Test for training purposes, notification only, no funds issued",
      "Save once, then verify the saved payment transaction",
      "These are real financial records",
    ]) expect(payment).toContain(phrase);
  });

  it("does not treat auto-filled Date Issued as proof of funds and discloses off-camera cancellation and zero reserve", () => {
    const cleanup = financials.media!.transcript[3].text;
    for (const phrase of [
      "automatically filled date issued on the saved training record even though we left the input blank",
      "That date is not proof that money was sent",
      "This notification was canceled",
      "the training reserve was returned to zero off-camera",
    ]) expect(cleanup).toContain(phrase);
  });

  it("teaches a saved exposure-scoped financial File Note with payment links, cleanup disclosure and History verification", () => {
    const note = financials.media!.transcript[4].text;
    for (const phrase of [
      "adding a claim note to the correct exposure",
      "financial file review, not an unrelated phone call default",
      "file summary, claim summary, pending tasks, and next steps",
      "actual payee, amount, payment date and reference",
      "links to the request and support, and the matching notification entry",
      "the canceled notification, the reserve reversal, the unsent Slack practice request, and that no funds were issued",
      "Review it, choose the appropriate follow-up, then save",
      "Verify the saved note in history",
    ]) expect(note).toContain(phrase);
  });
});

it.each([exposures, financials])("keeps $id revision media behind only native authenticated module-scoped paths", module => {
  expect(module.media).toMatchObject({
    videoUrl: `/api/academy-tools/${module.id}/video`,
    captionsUrl: `/api/academy-tools/${module.id}/captions`,
    transcriptUrl: `/api/academy-tools/${module.id}/transcript`,
  });
  expect(JSON.stringify(module)).not.toMatch(/private\/|Signature=|X-Amz-|https?:\/\//);
});
