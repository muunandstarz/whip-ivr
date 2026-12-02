import type { TeamUpdate } from './teamUpdates';

/**
 * Team-facing release notes ship with the application, never from raw Git text.
 * Add a short, dated note and a working destination with each published change.
 * Include only verified, available behavior; deployment makes the note live.
 */
export const TEAM_RELEASE_NOTES: readonly TeamUpdate[] = [
  {
    id: 'release-mvp-recognition-20261202', publishedAt: Date.parse('2026-12-02T23:13:00Z'), source: 'release',
    title: 'A little extra shine for our weekly MVPs',
    message: 'Team MVP puts this week’s recognized teammates first, with crowned names and a warm gold card. Each winner also sees a matching MVP trophy badge beside their Home greeting while the recognition is active.',
    actionLabel: 'See Team MVP', actionHref: '/',
  },
  {
    id: 'release-compact-home-20261202', publishedAt: Date.parse('2026-12-02T22:29:00Z'), source: 'release',
    title: 'Home keeps filters compact and charts interactive',
    message: 'One Filters control expands the receipt, age, order and period options. The inbound card shows answered out of total, plus missed calls. Click a chart bar to open its supporting records; chart tables and the before/during/after-hours breakdown stay collapsed until needed. Captured outcomes are shown, but unavailable causes, queue waits and lunch/away evidence are not guessed.',
    actionLabel: 'Open Home', actionHref: '/',
  },
  {
    id: 'release-resource-content-search-20261202', publishedAt: Date.parse('2026-12-02T22:28:59Z'), source: 'release',
    title: 'Search inside resources; use traffic references without Workspace',
    message: 'Reference Hub searches static local page content and recorded reference text, with excerpts and matching-state links. Private records, uploaded documents and external app content are excluded. Traffic references show the selected negligence framework up front. The editable evidence matrix updates locally; source dates and longer cautions remain available. Market Directory and resource pages use tighter, clearer sections.',
    actionLabel: 'Search Reference Hub', actionHref: '/reference-hub',
  },
  {
    id: 'release-checked-time-off-20261202', publishedAt: Date.parse('2026-12-02T22:28:58Z'), source: 'release',
    title: 'Scheduled time off shows names, dates and local times',
    message: 'Home lists scheduled absences from the December 2 calendar check, including the owner’s confirmed personal-calendar absence. Timed entries use your local time zone. This is a dated saved schedule; automatic calendar refresh is not connected and older checks are labeled stale. All supplied 2026 company holidays are visible with past dates marked, separately from absences and the December 7 welcomes.',
    actionLabel: 'See team dates', actionHref: '/',
  },
  {
    id: 'release-intake-fragment-fix-20261202', publishedAt: Date.parse('2026-12-02T22:28:57Z'), source: 'release',
    title: 'Intake tabs no longer trigger the Fragment warning',
    message: 'Intake Records, By handler and Callback history keep their existing embedded layout without the invalid Fragment property warning. Existing return filters, records and Call Performance quality history are unchanged.',
    actionLabel: 'Open Intake Records', actionHref: '/intake?return=1',
  },
  {
    id: 'release-liability-restored-20261202', publishedAt: Date.parse('2026-12-02T19:56:00Z'), source: 'release',
    title: 'Liability resources, traffic laws and negligence rules are back',
    message: 'Reference Hub now groups Liability Guide, Traffic Laws, Negligence Rules and Denied Claim Escalation. Search selected official references across the ten existing guide states, review duties and exceptions, and copy dated source-linked notes. Florida guidance includes its comparative-fault and filing-date qualifications. Evidence matrices organize review; citations and AI drafts are not final liability decisions.',
    actionLabel: 'Open liability resources', actionHref: '/kb/liability-guide',
  },
  {
    id: 'release-recent-callbacks-20261202', publishedAt: Date.parse('2026-12-02T19:27:00Z'), source: 'release',
    title: 'Home callbacks start with the latest 48 hours',
    message: 'Home now starts with records received in the past 48 hours, with 24-hour, seven-day and explicit all-history options. Filter by elapsed time since receipt; leadership can also select a handler. Every count, highlight and chart opens its matching supporting records. The four-business-hour callback clock is unchanged and separately labeled.',
    actionLabel: 'Review recent callbacks', actionHref: '/',
  },
  {
    id: 'release-personal-call-performance-20261202', publishedAt: Date.parse('2026-12-02T19:26:00Z'), source: 'release',
    title: 'Call Performance shows your records; leadership can compare teams',
    message: 'Handler views use actual attributed records, including confirmed reporting aliases. Leadership can choose a team or individual across calendar periods and open the exact selected or comparison calls. Inbound answer shares and outbound volume stay separate. Missing ringing, queue-wait or away-time evidence is not guessed.',
    actionLabel: 'Open Call Performance', actionHref: '/call-tracking',
  },
  {
    id: 'release-team-calendar-20261202', publishedAt: Date.parse('2026-12-02T19:25:00Z'), source: 'release',
    title: 'Company holidays, welcomes and birthday greetings',
    message: 'Home shows supplied company holidays and early closures about two weeks ahead, separately from Planned Team Time Off. Welcome Tanasia Brown, Injury Specialist, and Monique Scott, Sr PD/Appraisal Specialist, joining December 7. Opted-in birthdays personalize the birthday greeting and team reminder. Planned absences remain unknown until the linked calendar is readable; an unavailable feed never means nobody is away.',
    actionLabel: 'See team announcements', actionHref: '/my-dashboard',
  },
  {
    id: 'release-full-demand-evidence-20261202', publishedAt: Date.parse('2026-12-02T19:24:00Z'), source: 'release',
    title: 'Medical review retains whole-demand source coverage',
    message: 'Supported bills and clinical records now retain original-page coverage, excerpts and missing-history warnings instead of silently stopping at the first pages. PIP payment calculations remain separate from BI evidence review. Claude advice is explicit and source-limited; unavailable Claude never produces a substitute-model result. Verify extracted lines, identity and clinical facts before using any draft.',
    actionLabel: 'Open medical evidence review', actionHref: '/medical-bill-review',
  },
  {
    id: 'release-cois-ask-visible-20261202', publishedAt: Date.parse('2026-12-02T19:20:00Z'), source: 'release',
    title: 'COIs are visible under Document Generator; Ask is easier to reach',
    message: 'Policy documents and certificates start expanded beneath Document Generator, with their existing access permissions unchanged. Ask Claims Desk remains below the sidebar logo and now has a direct mobile-header button without opening navigation. Questions still require an explicit Claude run; no records or messages are changed.',
    actionLabel: 'Open certificate tools', actionHref: '/doc-generator',
  },
  {
    id: 'release-pip-three-document-package-20261202', publishedAt: Date.parse('2026-12-02T18:16:00Z'), source: 'release',
    importance: 'major',
    title: 'PIP review creates the complete three-document package',
    message: 'Each successful PIP review creates a claim-wide payment letter, chronological PIP Payment Log and detailed provider-grouped EOR. Download all three in one ZIP or individually. Recipient, payees, review basis and sign-off are editable. Draft allocations, actual payment confirmation and benefit-limit reductions are clearly separated; clean black/gray PDFs keep the Whip logo in color.',
    actionLabel: 'Open PIP Bill Review', actionHref: '/pip-bill-review',
  },
  {
    id: 'release-ask-claims-desk-20261202', publishedAt: Date.parse('2026-12-02T13:03:00Z'), source: 'release',
    title: 'Ask Claims Desk adds explicit, sourced questions',
    message: 'Use Ask Claims Desk below the sidebar logo for authorized aggregate data and audited reference questions. Each question requires an explicit Claude run; unavailable Claude is reported without substituting another model. Answers show source dates, limitations and human-review requirements. No records are changed or messages sent.',
    actionLabel: 'Open Claims Desk', actionHref: '/my-dashboard',
  },
  {
    id: 'release-featured-calculators-20261202', publishedAt: Date.parse('2026-12-02T13:02:00Z'), source: 'release',
    title: 'Calculators are featured in Reference Hub',
    message: 'Find Pro Rata, Insurance Direct LOU/DV, the separate DV calculator, Subro Demand and TL Settlement calculations first. Pro Rata keeps its sidebar shortcut. Loss Intake, Medical/PIP, Liability Guide, Denied Escalation and Total Recon remain resources in the hub, with clearer filters, inputs and reset controls.',
    actionLabel: 'Explore featured resources', actionHref: '/reference-hub',
  },
  {
    id: 'release-performance-periods-20261202', publishedAt: Date.parse('2026-12-02T13:01:00Z'), source: 'release',
    title: 'Call Performance adds calendar periods and evidence',
    message: 'Choose week, quarter, half-year or YTD and compare equal elapsed periods. See answered and unanswered counts against the same inbound denominator, with exact supported record filters. YTD calendar progress is not a performance target. Missing wait, offered-call and historical availability evidence remains unavailable; the view refreshes while open.',
    actionLabel: 'Review Call Performance', actionHref: '/call-tracking',
  },
  {
    id: 'release-medical-pip-letters-20261202', publishedAt: Date.parse('2026-12-02T13:00:00Z'), source: 'release',
    title: 'Medical/PIP review repairs letter previews and downloads',
    message: 'Review editable bill lines, provider-specific payment letters and exhaustion notices with explicit prior-payment totals. Medical response drafts can be edited before PDF output. Optional Claude advice uses recorded injury, mechanism and source evidence; missing licensed pricing benchmarks remain unknown and advice never changes calculated payment amounts.',
    actionLabel: 'Open Medical / PIP Review', actionHref: '/medical-bill-review',
  },
  {
    id: 'release-reference-audit-20261202', publishedAt: Date.parse('2026-12-02T12:59:00Z'), source: 'release',
    title: 'Coverage Reference shows source dates and verification gaps',
    message: 'All 50 states and D.C. now expose qualified source-linked limits, requirements, taxes and fees from the December 1 audit snapshot. Every jurisdiction remains partial; unresolved fields say Needs verification. Vehicle acquisition charges do not automatically establish total-loss reimbursement or actual policy coverage.',
    actionLabel: 'Review jurisdiction sources', actionHref: '/kb/reference-hub',
  },
  {
    id: 'release-claims-guidance-20261202', publishedAt: Date.parse('2026-12-02T12:58:00Z'), source: 'release',
    title: 'Decision guides and rebuttal evidence are easier to review',
    message: 'Liability Guide and Denied Escalation add if-then evidence matrices and explicit Claude case review with editable or copyable drafts. Carrier Rebuttal pairs claim exhibits with exact supported Tesla collision-procedure sections, not a claim that all manuals were read. Source applicability, missing diagrams and Claude availability stay visible.',
    actionLabel: 'Open Liability Guide', actionHref: '/kb/liability-guide',
  },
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
    importance: 'major',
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
    message: 'Find recent improvements here and open the affected page. Routine updates remain in the weekly recap; major launches stay up to 30 days, with a 48-hour highlight for fresh updates. The same team updates appear on everyone’s dashboard.',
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
