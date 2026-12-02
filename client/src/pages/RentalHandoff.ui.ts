import type { RentalDraft } from "@shared/rentalHandoff";
import type { ManualRentalVehicle } from "@/components/rental/Steps";

export const rentalSteps = [
  "Details",
  "Vehicle & pickup",
  "Protection",
  "Signatures",
  "Packet",
];
export type HandoffIssue = { step: number; message: string };

/** Presentation only: the shared handoff validator remains the source of truth. */
export function groupHandoffIssues(issues: HandoffIssue[]) {
  return rentalSteps.slice(0, 4).map((name, index) => ({
    step: index + 1,
    name,
    issues: issues.filter(
      issue =>
        (issue.message === "Assign a rental vehicle." ? 2 : issue.step) ===
        index + 1
    ),
  }));
}

/** Mirrors the existing scheduling readiness check; adds explanations, not gates. */
export function schedulingIssues(
  draft: RentalDraft,
  mode: "inventory" | "manual" | "later",
  vehicle: ManualRentalVehicle
) {
  const issues: string[] = [];
  if (!draft.renterName.trim()) issues.push("Enter the renter’s full name.");
  if (draft.locationId <= 0) issues.push("Choose a pickup location.");
  if (mode === "inventory" && draft.vehicleId <= 0)
    issues.push("Select a rental vehicle, or choose Assign at pickup.");
  if (mode === "manual") {
    if (!/^(?:19|20)\d{2}\s+\S+\s+\S.*$/.test(vehicle.ymm.trim()))
      issues.push("Enter a valid year, make and model for the rental vehicle.");
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vehicle.vin))
      issues.push("Enter a 17-character rental VIN (no I, O or Q).");
    if (
      !Number.isInteger(vehicle.lastOdometer) ||
      vehicle.lastOdometer < 0 ||
      vehicle.lastOdometer > 2000000
    )
      issues.push("Enter whole-number rental mileage from 0 to 2,000,000.");
  }
  return issues;
}

// Scoped to this page, including its existing rental controls. Shared CSS is untouched.
export const rentalWorkspaceStyles = `
.rental-app.rental-resource {
  --r-bg: var(--background); --r-card: var(--card); --r-fg: var(--card-foreground);
  --r-muted: var(--muted-foreground); --r-border: var(--border);
  --r-primary: var(--primary); --r-primary-fg: var(--primary-foreground);
  --r-teal: var(--foreground); --r-teal-bg: var(--accent);
  --r-input: var(--background); --r-error: var(--destructive);
  --r-error-bg: var(--card); --r-callout: var(--muted);
  display: block; min-height: 0; width: 100%; min-width: 0;
}
.rental-resource .rental-frame { padding: 16px; }
.rental-resource .r-main { padding: 0; max-width: none; }
.rental-resource .r-topbar { height: auto; padding: 12px; flex-wrap: wrap; gap: 12px; border: 1px solid var(--border); border-radius: 12px; }
.rental-resource .rental-local-nav { display: flex; flex-wrap: wrap; gap: 6px; }
.rental-resource .rental-local-nav button { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; color: var(--card-foreground); background: var(--card); font-weight: 600; }
.rental-resource .rental-local-nav .r-nav-active { background: var(--accent); color: var(--accent-foreground); border-color: var(--foreground); }
.rental-resource .rental-toolbar-brand { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.rental-resource .rental-toolbar-brand img { width: 120px; height: 38px; object-fit: contain; background: white; border-radius: 4px; }
.rental-resource .rental-toolbar-brand p { font-size: 12px; }
.rental-resource .rental-toolbar-brand strong { color: var(--card-foreground); }
.rental-resource h1 { font-size: 24px; color: var(--card-foreground); }
.rental-resource .r-page-heading h2 { font-size: 20px; }
.rental-resource .r-card-head p, .rental-resource .r-page-heading p:not(.r-eyebrow),
.rental-resource .r-guidance, .rental-resource .r-callout p, .rental-resource .r-launch-note p,
.rental-resource .r-lock-note p, .rental-resource .r-summary-help { font-size: 13px !important; line-height: 1.65; }
.rental-resource .r-field > span, .rental-resource .r-check, .rental-resource .r-field small,
.rental-resource .rental-requirements, .rental-resource .r-missing button,
.rental-resource .r-save-status, .rental-resource .rental-step-hint { font-size: 13px; }
.rental-resource .r-field input, .rental-resource .r-field select, .rental-resource .r-field textarea,
.rental-resource .r-search input { font-size: 16px; }
.rental-resource .r-button { font-size: 13px !important; transition: none; white-space: normal; overflow-wrap: anywhere; }
.rental-resource .r-button:active:not(:disabled) { transform: none; }
.rental-resource .r-button:disabled { opacity: .7; }
.rental-resource .r-rental-row { overflow-wrap: anywhere; }
.rental-resource .r-rental-row strong { font-size: 13px; }
.rental-resource .r-rental-row span:not(.r-status):not(.r-avatar) { font-size: 12px; }
.rental-resource .r-rental-row > div:nth-child(3) { display: block; }
.rental-resource .r-summary { display: block; }
.rental-resource .r-summary dt, .rental-resource dt { font-size: 12px; }
.rental-resource .r-summary dd, .rental-resource dd { font-size: 13px; }
.rental-resource .r-status-out { background: var(--accent); color: var(--accent-foreground); border: 1px solid var(--border); }
.rental-resource .r-stepper { padding: 12px; }
.rental-resource .r-stepper ol { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; margin-top: 10px; }
.rental-resource .r-stepper li:after { display: none; }
.rental-resource .r-stepper li button { width: 100%; height: 100%; padding: 8px; flex-direction: row; gap: 8px; align-items: center; border: 1px solid var(--border); border-radius: 8px; font-size: 12px; text-align: left; color: var(--card-foreground); }
.rental-resource .r-stepper li button > span { width: 26px; height: 26px; }
.rental-resource .r-stepper li button .rental-step-copy { display: block; width: auto; height: auto; flex: 1; border: 0; background: none; border-radius: 0; color: inherit; font-size: inherit; }
.rental-resource .r-stepper .r-step-current button { background: var(--accent); color: var(--accent-foreground); border-color: var(--foreground); }
.rental-resource .r-stepper .r-step-current button > span:first-child { background: var(--foreground); color: var(--background); border-color: var(--foreground); }
.rental-resource .rental-step-copy small { display: block; font-size: 11px; font-weight: 400; margin-top: 3px; }
.rental-resource .rental-step-hint { margin-top: 8px; }
.rental-resource .rental-step-heading { margin: 0 0 12px; font-size: 17px; scroll-margin-top: 16px; }
.rental-resource .rental-step-heading:focus { outline: 3px solid var(--ring); outline-offset: 4px; border-radius: 4px; }
.rental-resource .rental-requirements { margin-bottom: 14px; padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card); color: var(--card-foreground); }
.rental-resource .rental-requirements ul { padding-left: 20px; margin: 8px 0 0; }
.rental-resource .rental-requirements li { margin: 5px 0; }
.rental-resource .rental-requirements summary { font-size: 13px; font-weight: 600; }
.rental-resource .rental-readiness-group h3 { font-size: 14px; margin: 12px 0 4px; }
.rental-resource .rental-readiness-group .r-missing { margin-bottom: 12px; }
.rental-resource .rental-requirements a { text-decoration: underline; }
.rental-resource .r-sticky-footer { margin: 14px 0 0; border-bottom: 1px solid var(--border); border-radius: 8px; flex-wrap: wrap; padding-bottom: max(10px, env(safe-area-inset-bottom)); }
.rental-resource .rental-footer-context { display: grid; gap: 4px; }
.rental-resource .r-sender-status, .rental-resource .r-sender-status small { font-size: 12px; }
.rental-resource .rental-schedule-status { color: var(--card-foreground); }
.rental-resource button:focus-visible, .rental-resource a:focus-visible,
.rental-resource input:focus-visible, .rental-resource select:focus-visible,
.rental-resource textarea:focus-visible, .rental-resource summary:focus-visible { outline: 3px solid var(--ring); outline-offset: 3px; }
@media (max-width: 1100px) {
  .rental-resource .r-two-column { grid-template-columns: minmax(0, 1fr); }
  .rental-resource .r-summary { position: static; }
  .rental-resource .r-stepper ol { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .rental-resource .r-rental-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .rental-resource .r-rental-row > div { grid-column: auto; grid-row: auto; }
  .rental-resource .r-rental-row > svg { display: none; }
}
@media (max-width: 600px) {
  .rental-resource .rental-frame { padding: 12px 10px; }
  .rental-resource .rental-local-nav { width: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .rental-resource .rental-local-nav button { padding: 8px; font-size: 13px; }
  .rental-resource .r-stepper ol { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .rental-resource .r-stepper li:last-child { grid-column: 1 / -1; }
  .rental-resource .r-grid, .rental-resource .r-pickup-readings, .rental-resource .r-pickup-photo-grid { grid-template-columns: minmax(0, 1fr); }
  .rental-resource .r-pickup-photo-grid .r-photo:last-child .r-actions { grid-template-columns: minmax(0, 1fr); }
  .rental-resource .r-date-time { grid-template-columns: minmax(0, 1fr); }
  .rental-resource .r-condition { grid-template-columns: minmax(0, 1fr) 54px; }
  .rental-resource .r-condition .r-field { grid-column: 1 / -1; }
  .rental-resource .r-sticky-footer .r-actions { grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100%; }
  .rental-resource .r-sticky-footer .rental-footer-context { width: 100%; }
  .rental-resource .r-rental-row { grid-template-columns: minmax(0, 1fr); }
  .rental-resource .r-rental-row > div:nth-child(4) { grid-column: auto; grid-row: auto; }
  .rental-resource .r-vin-entry { grid-template-columns: minmax(0, 1fr); }
  .rental-resource .r-vin-entry > .r-button { margin-top: 0; }
}
@media (prefers-contrast: more) {
  .rental-resource .r-card, .rental-resource .r-stepper, .rental-resource .r-field input { border-color: var(--foreground); }
  .rental-resource small, .rental-resource p { color: var(--foreground); }
}
`;
