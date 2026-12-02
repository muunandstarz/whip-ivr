import type { TeamUpdate } from './teamUpdates';

/**
 * Team-facing release notes ship with the application, never from raw Git text.
 * Add a short, dated note and a working destination with each published change.
 * Include only verified, available behavior; deployment makes the note live.
 */
export const TEAM_RELEASE_NOTES: readonly TeamUpdate[] = [
  {
    id: 'release-claims-desk-navigation-usability-20261201', publishedAt: Date.parse('2026-12-02T02:47:00Z'), source: 'release',
    title: 'Documents are grouped; Reference Hub is easier to use',
    message: 'Find Klutch Policy Documents and certificates under Document Generator. Reference pages now have clearer search, filters and reset controls; Vehicle Anatomy has working component selection. IVR Setup is in admin Settings. The separate Reports button and floating workspace shortcut are removed.',
    actionLabel: 'Explore Reference Hub', actionHref: '/reference-hub',
  },
  {
    id: 'release-claims-workspace-repairs-20261201', publishedAt: Date.parse('2026-12-02T02:47:00Z'), source: 'release',
    title: 'Claims Workspace saves notes and scenes more reliably',
    message: 'Opening an unchanged note no longer triggers a save. Edits show saving or retry feedback, Today includes every due task, and saved accident scenes reopen with their facts and analysis. Vehicle editing, rotation and road labels are easier to control. Personal workspace data is unavailable in Handler View previews.',
    actionLabel: 'Open Claims Workspace', actionHref: '/claims-workspace',
  },
  {
    id: 'release-call-performance-overview-20261201', publishedAt: Date.parse('2026-12-02T02:47:00Z'), source: 'release',
    title: 'Call Performance puts the important counts first',
    message: 'Start with inbound and business-hours answer rates, voicemail and callback priorities. Focus Daryl or MJ, compare teams or individuals over time, and open the exact records behind supported metrics. Outbound calls stay separate. Missing ringing evidence and historical backlog are labeled, not estimated.',
    actionLabel: 'Open Call Performance', actionHref: '/call-tracking',
  },
  {
    id: 'release-claims-desk-pulse-links-20261201', publishedAt: Date.parse('2026-12-02T01:56:30Z'), source: 'release',
    title: 'Claims Quality and Reports open Claims Pulse',
    message: 'The Home header’s Claims Quality and Reports buttons now open the shared Claims Pulse page in a new tab. Use that page’s navigation to choose quality results or reports.',
    actionLabel: 'Open Claims Desk', actionHref: '/my-dashboard',
  },
  {
    id: 'release-claims-desk-home-20261201', publishedAt: Date.parse('2026-12-02T01:19:30Z'), source: 'release',
    title: 'Claims Desk brings your tools and callback priorities together',
    message: 'Your new Home opens the records behind its call and callback counts. Intake Records now includes By handler and Callback history. Existing documents and operational workflows are unchanged; team announcements are on the right.',
    actionLabel: 'Open Claims Desk', actionHref: '/my-dashboard',
  },
  {
    id: 'release-claims-desk-metrics-20261201', publishedAt: Date.parse('2026-12-02T01:19:30Z'), source: 'release',
    title: 'Call Performance uses clearer, consistent counts',
    message: 'Overall answer rate is inbound answered / inbound received, with business hours shown separately. Missed-call drilldowns and automatic/manual/unknown callback attribution explain the counts. Handler ringing rates are marked unavailable when evidence is missing.',
    actionLabel: 'Open Call Performance', actionHref: '/call-tracking',
  },
  {
    id: 'release-claims-desk-training-20261201', publishedAt: Date.parse('2026-12-02T01:19:30Z'), source: 'release',
    title: 'Training progress is saved for each person',
    message: 'Mark a module complete or undo it on Training. Leadership can review the actual team completion table. The three initial modules are listed; missing material links are labeled rather than invented.',
    actionLabel: 'Open Training', actionHref: '/training',
  },
  {
    id: 'release-team-updates-20261201', publishedAt: Date.parse('2026-12-01T23:27:25Z'), source: 'release',
    title: 'Dashboard updates now link directly to what changed',
    message: 'Find recent improvements here, open the affected page, and expand the recap to review the past 30 days. The same team updates appear on everyone’s dashboard.',
    actionLabel: 'View your dashboard', actionHref: '/my-dashboard',
  },
  {
    id: 'release-metrocars-fields-20261201', publishedAt: Date.parse('2026-12-01T22:54:44Z'), source: 'release',
    title: 'MetroCars ACORD: clearer required fields and shared dates',
    message: 'Standard details are locked for handlers; producer contact remains editable. Enter the member’s name/address and all vehicle details. The holder is optional. S0137 and the confirmed February 1, 2026–January 31, 2027 term are prefilled.',
    actionLabel: 'Open MetroCars ACORD', actionHref: '/kb/metrocars-coi',
  },
  {
    id: 'release-insurance-direct-20261201', publishedAt: Date.parse('2026-12-01T21:10:40Z'), source: 'release',
    title: 'Insurance Direct LOU/DV demands are easier to prepare',
    message: 'Complete your DV report, then upload it to prefill the demand and fill only missing facts. The uploaded report attaches automatically. DV PDFs up to 50 MB / 100 pages are supported; LOU-only skips the DV step.',
    actionLabel: 'Open Insurance Direct', actionHref: '/doc-generator?tab=lou-calculator',
  },
  {
    id: 'release-coi-navigation-20261201', publishedAt: Date.parse('2026-12-01T17:52:34Z'), source: 'release',
    title: 'COI options are grouped and clearly labeled',
    message: 'Klutch COIs contain the Florida Uber Black and minimum-limit options. MetroCars ACORD is the Liability workspace. Native MetroCars COI is labeled “Use only as permitted.” Existing access restrictions still apply.',
    actionLabel: 'Open Klutch COIs', actionHref: '/kb/acord-coi',
  },
  {
    id: 'release-klutch-letter-spacing-20261201', publishedAt: Date.parse('2026-12-01T17:52:34Z'), source: 'release',
    title: 'Klutch letters are more readable',
    message: 'Denials, carrier letters and cancellations have clearer spacing. Longer letters continue onto additional pages instead of cutting off the text.',
    actionLabel: 'Open Klutch Policy Documents', actionHref: '/kb/klutch-policy-documents',
  },
  {
    id: 'release-klutch-existing-poi-20261120', publishedAt: Date.parse('2026-11-20T21:59:13Z'), source: 'release',
    title: 'Klutch documents support an existing policy number',
    message: 'Choose whether to create a policy number or use a member’s existing proof of insurance. Existing-policy correspondence requires verified source details without creating a replacement policy.',
    actionLabel: 'Open Klutch Policy Documents', actionHref: '/kb/klutch-policy-documents',
  },
  {
    id: 'release-fleet-inventory-20261119', publishedAt: Date.parse('2026-11-19T23:20:01Z'), source: 'release',
    title: 'Rental Handoff can refresh available Fleet vehicles',
    message: 'Authorized staff can refresh available vehicles from Fleet. Vehicles without a source location remain unassigned until staff choose a location; reservation and pickup checks remain in place.',
    actionLabel: 'Open Rental Handoff', actionHref: '/rental-handoff',
  },
  {
    id: 'release-klutch-brand-20261119', publishedAt: Date.parse('2026-11-19T18:58:07Z'), source: 'release',
    title: 'Klutch documents use the updated company name',
    message: 'The logo, company block and correspondence now say Klutch Risk Retention Group. The existing NAIC number, address and policy terms are unchanged.',
    actionLabel: 'Open Klutch Policy Documents', actionHref: '/kb/klutch-policy-documents',
  },
  {
    id: 'release-repair-bill-reader-20261117', publishedAt: Date.parse('2026-11-17T18:42:30Z'), source: 'release',
    title: 'Insurance Direct has a separate repair-bill reader',
    message: 'Upload a final repair bill or estimate separately from the DV report to prefill available vehicle and repair facts. Repair totals are kept separate from DV and loss-of-use amounts.',
    actionLabel: 'Open Insurance Direct', actionHref: '/doc-generator?tab=lou-calculator',
  },
  {
    id: 'release-klutch-packets-20261116', publishedAt: Date.parse('2026-11-16T16:48:46Z'), source: 'release',
    title: 'Klutch packets include the selected supporting documents',
    message: 'Declarations include the standard endorsement and claimant TNC denial, with cancellation for ended rentals. Select additional documents for the same PDF. Reprinting a recorded cancellation no longer blocks the packet.',
    actionLabel: 'Open Klutch Policy Documents', actionHref: '/kb/klutch-policy-documents',
  },
  {
    id: 'release-klutch-signoff-20261113', publishedAt: Date.parse('2026-11-13T23:41:22Z'), source: 'release',
    title: 'Klutch sign-off is standardized',
    message: 'Klutch documents use Morgan Ellis / Liability Claims Specialist as the approved sign-off. Only Jasmine can change that shared sign-off; actual Direction of Pay signatures still require the authorized signer.',
    actionLabel: 'Open Klutch Policy Documents', actionHref: '/kb/klutch-policy-documents',
  },
  {
    id: 'release-rental-evidence-20261110', publishedAt: Date.parse('2026-11-10T23:45:40Z'), source: 'release',
    title: 'Rental pickup and return capture clearer vehicle evidence',
    message: 'Pickup and return require exterior and dashboard photos, recorded mileage and fuel level. Front/back license uploads are clearly labeled, and a Back to IVR Dashboard link is available throughout the workspace.',
    actionLabel: 'Open Rental Handoff', actionHref: '/rental-handoff',
  },
  {
    id: 'release-md-pip-history-20261110', publishedAt: Date.parse('2026-11-10T00:24:01Z'), source: 'release',
    title: 'Maryland PIP changes have their own endorsement',
    message: 'Record a confirmed PIP election or waiver change and its effective date. The endorsement shows the change within the existing policy term; it does not restart or extend that term.',
    actionLabel: 'Open Klutch Policy Documents', actionHref: '/kb/klutch-policy-documents',
  },
];
