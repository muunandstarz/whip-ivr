import {
  DEFAULT_RENTAL_RATES,
  emptyRentalDraft,
  type RentalActor,
} from "@shared/rentalHandoff";
import type {
  RentalRecord,
  RentalRow,
  RentalSession,
} from "@/components/rental/types";

/**
 * Parent browser-validation aid. Return these as mocked tRPC query data, not as
 * database records. Never allow unmatched API requests or mutation passthrough.
 * The parent owns separate auth.me / Claims Desk shell query fixtures.
 * No packet/evidence URLs are needed to exercise these presentation changes.
 */
export function rentalBrowserFixtures(
  role: RentalActor["role"] = "claims",
  unassigned = false
) {
  const session: RentalSession = {
    actor: {
      key: "fixture-only",
      name: "Fixture rental staff",
      role,
      locationIds: [1],
    },
    locations: [
      {
        id: 1,
        name: "Fixture pickup shop",
        address: "Fixture address",
        phone: "5550000000",
        timezone: "America/New_York",
        active: true,
      },
    ],
    vehicles: [
      {
        id: 1,
        locationId: 1,
        ymm: "2026 Fictional Demo Sedan",
        vin: "1DEMV0009TA000000",
        plate: "TEST ONLY",
        lastOdometer: 0,
        status: "Available",
        source: "demo",
        isDemo: true,
        pickupEligible: true,
        assigned: false,
      },
    ],
    settings: {
      counselApproved: false,
      registrationConfirmed: false,
      financialResponsibilityReference: "",
      omitFinancialReference: false,
      retentionYears: 7,
      senderEmail: "",
      emailProviderReady: false,
      rates: DEFAULT_RENTAL_RATES,
      rateVersion: 1,
    },
    sender: { configured: false, connected: false },
    launchGaps: ["Fixture only — launch approval pending"],
  };
  const draft = {
    ...emptyRentalDraft(),
    renterName: "Fixture renter",
    claimNumber: "FIXTURE-7",
    locationId: 1,
    vehicleId: unassigned ? 0 : 1,
  };
  const record: RentalRecord = {
    id: 7,
    status: "Scheduled",
    revision: 1,
    activePacketId: null,
    draft,
    rates: DEFAULT_RENTAL_RATES,
    assets: [],
    packets: [],
    emails: [],
    audit: [],
    returnData: null,
  };
  const row: RentalRow = {
    id: 7,
    status: "Scheduled",
    revision: 1,
    locationId: 1,
    vehicleId: draft.vehicleId,
    draft,
    updatedAt: "2026-12-01T15:00:00Z",
  };
  return {
    "rentalHandoff.session": session,
    "rentalHandoff.list": [row],
    "rentalHandoff.get": record,
    "rentalHandoff.reminders": {
      subscription: { enabled: false, canceled: false },
      suppressed: false,
      eligible: false,
      phoneValid: false,
      preview: null,
      slots: [],
      logs: [],
    },
    "rentalHandoff.reminderConfig": { ready: false },
  };
}

export const rentalBrowserTargets = {
  listRoute: "/rental-handoff",
  editorRoute: "/rental-handoff/7",
  frame: ".rental-frame",
  navigation: 'nav[aria-label="Rental navigation"]',
  theme: 'select[aria-label="Rental workspace theme"]',
  themeValues: ["light", "dark", "high-contrast"],
  steps: 'nav[aria-label="Rental handoff steps"] button',
  packetStep: '.r-stepper button[aria-label^="Step 5 · Packet"]',
  pickupStep: '.r-stepper button[aria-label^="Step 2 · Vehicle & pickup"]',
  focusedStepHeading: ".rental-step-heading",
  requirementDetails: ".rental-requirements details",
  packetRequirements: "#rental-packet-requirements",
  assignmentIssueText: "Assign a rental vehicle.",
  claimsCorrectionText: "Ask Claims to correct these read-only details.",
  nextButtonText: "Continue to Vehicle & pickup",
  allRequirementsButtonText: "Review all handoff requirements",
  scheduleButtonText: "Schedule & continue",
  schedulePrerequisites: "#rental-scheduling-prerequisites",
  renterLabel: "Renter full name",
  locationLabel: "Pickup location",
  newRentalButtonText: "New rental",
  clearFiltersButtonText: "Clear search & filters",
  summary: ".r-summary",
  completionButtonText: "Complete handoff & email packet",
  completionGuidance: "#rental-completion-guidance",
  viewports: [320, 390, 1280],
} as const;

/**
 * Safe validation: start with the list route; switch status to Scheduled and
 * Clear search & filters; open New rental, inspect blockers, enter a fixture
 * name and choose location 1, but NEVER press Schedule & continue.
 * On editorRoute, navigate steps and open requirement details. In Packet the
 * completion action stays disabled due to missing requirements, demo vehicle
 * and launch gaps. With shop + unassigned fixtures, choose the assignment
 * requirement and verify pickup opens; do not assign or upload anything.
 * Verify all steps, summary and focus at 320/390px and each theme. Block all
 * mutation calls (including save, create, complete, resend and reminder writes).
 */
