# Whip IVR — KB Migration Session TODO

## Phase 1: Document Generator Migration

- [x] Rename IVR title to "Whip IVR Dashboard & Knowledge Base" in sidebar/header/login/mobile
- [x] Add "Knowledge Base" section to sidebar nav with Document Generator link
- [x] Create /doc-generator route in App.tsx
- [x] Build DocGenerator page with all 17 subnavs (grouped by Contacts, Coverage, Denials, Settlements, Subrogation):
  - [x] Blank Letterhead (with AI Improve with AI)
  - [x] Claimant Contact Letter
  - [x] Failed Contact Letter
  - [x] Storage Mitigation Letter
  - [x] Certificate of Coverage
  - [x] Coverage Position — TNC Primary
  - [x] Denial & Acknowledgment (8 denial templates: TNC PIP, No PIP State, PIP Waiver, TNC Liability, LOR Acknowledge, LOR Deny BI, Empower Member, Empower Claimant)
  - [x] Damage Denial Letter
  - [x] Reservation of Rights
  - [x] PIP Exhaustion (FL/PA/VA) — state chips, benefit breakdown, PDF
  - [x] General Release — BI (with AI Settlement Email)
  - [x] General Release — PD (with AI Settlement Email)
  - [x] TL Settlement & Release
  - [x] Subro Demand Letter
  - [x] Carrier Rebuttal (with AI Generate + AI Polish Draft, line item table)
  - [x] Payment Receipt / Proof of Payment
  - [x] Towing Invoice (Urgently) — with line item charges table
- [x] Build docgen tRPC router with all 4 AI procedures:
  - [x] improveWithAI (Blank Letterhead)
  - [x] generateRebuttal (Carrier Rebuttal)
  - [x] polishRebuttal (Carrier Rebuttal)
  - [x] generateSettlementEmail (BI/PD Release)
- [x] Wire all PDF generation (client-side jsPDF with Whip letterhead/footer)
- [x] Update App.tsx with /doc-generator route
- [x] Update WhipLayout with Knowledge Base nav section
- [x] Write vitest tests for docgen router (4 tests passing)
- [x] Save checkpoint

## Phase 2 — Document Generator Enhancements

- [x] SOL notice on all 15 letter tabs (addSOLNotice called 22 times across all tabs)
- [x] State/market selector on all form fillers (WHIP_STATES selector on 8+ tabs)
- [x] General Release — BI tab: Minor toggle, Carrier/Subrogation Payee toggle, State selector, AI validation, SOL notice
- [x] General Release — PD tab: Minor toggle, Carrier-pay toggle, State selector, AI validation, SOL notice
- [x] GA Limited Liability callout on BI Release tab (amber alert when GA selected, links to Limited Liability Release — BI tab)
- [x] Rebuild TL Settlement tab (Felsenburg format, AI letter, doc upload): Felsenburg-format letter with settlement table, ACV + document uploads (estimates, tow bills), PDF settlement package output
- [x] LOU Calculator: vehicle class dropdown with Whip standard rates (Economy $30 → Luxury $85), custom rate input, days/total calc
- [x] Push-to-demand from LOU Calculator to Subro Demand Letter (sessionStorage bridge)
- [x] Carrier Rebuttal: document upload for carrier response documentation (carrierDocUrl passed to AI)
- [x] PIP Exhaustion: document upload + AI parse (parsePIPDocument procedure, extracts benefit breakdown)
- [x] Medical Bills Review tab: 200-page demand upload, vehicle photos, CPT code analysis, PIP/BI/UMBI exposure, AI response letter
- [x] Klutch COI tab: correct format, market-based note, prints correctly
- [x] Whip COI tab: correct format, market-based note, prints correctly
- [x] Towing Invoice: multi-provider dropdown (Urgently, Agero, AAA, Copart, Local, Other), per-provider PDF formatting

## Phase 2 — New UI Enhancements (from mockup, Aug 3)

- [x] DocGen UI: breadcrumb header "Document Generator > [Doc Title]" with star/favorite toggle
- [x] DocGen UI: favorite docs pinned to quick-access list in sidebar/header
- [x] DocGen UI: save draft (persist form state per tab to DB per user)
- [x] DocGen UI: real PDF preview (rendered iframe, not just text) with Full Screen modal
- [x] DocGen UI: recent documents list (Recent button in header, table with status/open/preview)
- [x] DocGen UI: My Documents / Templates section (saved/generated docs per user, sidebar bottom)
- [x] DocGen UI: share template to another handler's dashboard (Share Template modal)
- [x] COI/Dec pages: market-based (not accident location), note added, markets: MD (Glen Burnie, Rockville), VA, PA, FL, IL, GA, MA

## Medical Bills Review (expanded scope)
- [x] Rename "PIP Bill Review" to "Medical Bills Review" throughout
- [x] Multi-page demand upload (PDF, up to 200 pages) with AI parsing
- [x] AI extracts all medical bills, CPT codes, providers, dates, amounts from uploaded demand
- [x] Vehicle photo upload (both vehicles) for mechanism of loss assessment
- [x] Facts of loss input (narrative, impact type, speed, injuries reported)
- [x] State selector → auto-applies PIP limits, BI limits, UMBI requirements
- [x] AI matches each treatment/CPT code to mechanism of loss (applicable vs. not applicable)
- [x] AI flags codes inconsistent with injury mechanism
- [x] Expert summary output explaining applicable vs. not-applicable determinations
- [x] Calculates PIP exposure, BI exposure, UMBI exposure by state
- [x] Generates response/rebuttal letter with line-item analysis
- [x] Inline PDF preview after generating report/letter (iframe with Full Screen button)

## Phase 3 — Letterhead Standardization & PDF Fixes (Aug 3)
- [x] Standardize addWhipLetterhead: logo left, bold company name right, address, rule, footer rule — match PDDenial(2).pdf exactly
- [x] Remove letterhead from release tabs (General Release BI, PD, Limited Liability BI, TL Settlement & Release)
- [x] Fix all name fields to first-last order (not last-first) across all tabs
- [x] Update DocGen preview panel to render PDF-accurate letterhead layout (not plain text)
- [x] Fix signature block: "Sincerely, / Whip Claims Management / Respectfully, / [Handler Name bold]"
- [x] LOU Calculator: rebuild to match full carrier-defensible format (fleet utilization log, market rates, legal basis section)

## Session 3 — Continuation Fixes (Aug 3, 2026)
- [x] Fix missing addSOLNotice function declaration (corrupted from previous session)
- [x] Restore missing addWhipLetterhead and addLetterFooter helper functions
- [x] Implement MetrocarsDecPageTab component (Klutch Insurance branding, policy declarations, coverage table)
- [x] Implement KlutchDecPageTab component (Klutch COI format, state-based coverage rules)
- [x] Fix CertOfCoverageTab to match KlutchCOI.pdf format (landscape, Klutch branding, full coverage table with checkboxes, disclaimer box, producer/insurer grid, certificate holder/cancellation boxes)
- [x] Add dec-page-whip and dec-page-klutch to DocGenTab type
- [x] Wire MetrocarsDecPageTab and KlutchDecPageTab in renderTab switch
- [x] TypeScript check: zero errors confirmed
- [x] Add tRPC claimLookup procedure (docgen.claimLookup) backed by intakeRecords + lossIntakeClaims
- [x] Add lookupClaimForDocgen() helper to db.ts
- [x] Add Load from Claim UI (search bar + Load button) to CertOfCoverageTab
- [x] Add Load from Claim UI to MetrocarsDecPageTab
- [x] Add Load from Claim UI to KlutchDecPageTab
- [x] Embed real Klutch logo (KLUTCH_LOGO_B64) in CertOfCoverageTab PDF header
- [x] Embed real Klutch logo in KlutchDecPageTab PDF header
- [x] Separate Preview and Download buttons in PreviewPanel (onPreview prop)
- [x] Wire onPreview for CertOfCoverageTab, MetrocarsDecPageTab, KlutchDecPageTab
- [x] Remove DC/NJ/NY/NC/DE/OH from COI/Dec Page state dropdowns (already correct — only MD/VA/PA/FL/IL/GA/MA)
- [x] Fix FL state minimums: BI = MD limits ($30k/$60k), UM/UIM = N/A (not required in FL)
- [x] Fix policy number naming convention to [state]000S0137 across all three coverage tabs
- [x] Fix statute citations in STATE_RULES (IL, VA, MA, FL)
- [x] Update polNum fallback in PDF generation to use [state]000S0137
- [x] Update polNum fallback in PDF generation to use [state]000S0137

## Session 4 — COI/Dec Page Portrait Rebuild & Release Fixes (Aug 3, 2026)
- [x] Remove any remaining DC, NJ, NY, NC, DE, OH state options from Whip COI and Dec Page flows
- [x] Rebuild Whip COI PDF in portrait format to match KlutchCOI.pdf exactly
- [x] Rebuild Metrocars and Klutch Dec Page PDFs in portrait format to match Barkley_Dec_Page.pdf exactly
- [x] Add TX support to COI and both Dec Page flows (TX minimums: $30k/$60k BI, $25k PD, no PIP, UM/UIM optional)
- [x] Add FL PIP waiver/modification note field on COI and Dec Page flows
- [x] Allow UM rejection in GA on COI and Dec Page flows
- [x] Replace BI/PD/Limited release generation with fixed reference-template formatting (no AI validation)
- [x] Fix subro demand letter: remove dark header line, left-align date, remove 'for settlement purposes'
- [x] Verify all affected documents render and download correctly before delivery
- [x] Remove DC/NJ/NY/NC/DE/OH markets from COI/Dec Page (confirmed already clean - only MD/VA/PA/FL/IL/GA/MA/TX)
- [x] Add TX to all three coverage tabs (COI, Metrocars Dec Page, Klutch Dec Page)
- [x] Add FL PIP waiver checkbox on COI
- [x] Add GA UM rejection option
- [x] Fix policy number naming convention to [state]000S0137
- [x] Fix FL state minimums (apply MD BI limits, UM/UIM not required)
- [x] Rebuild BI/PD/Limited releases to use exact reference document formats
- [x] Remove AI Validate Release Language button from all three release tabs
- [x] Fix subro demand letter: remove For Settlement Purposes Only, left-align date, match reference format
- [x] Update subro demand to match Whip_SubroDemand reference (itemization table, demand for payment, payment instructions sections)

## Phase 5 — Mail Bot, Pro-Rata Calc, KB Migrations (Aug 3, 2026)
- [x] Mail Bot DB schema: mail_bot_config, mail_bot_agents, mail_bot_pto, mail_bot_assignments, mail_bot_runs tables
- [x] Mail Bot engine: server/mailBot.ts — classification, assignment, Slack posting, Google Sheet logging
- [x] Mail Bot tRPC router: server/routers/mailBot.ts — full CRUD + runNow + getStats
- [x] Mail Bot wired into appRouter in server/routers.ts
- [x] Mail Bot Dashboard UI: client/src/pages/MailBot.tsx — 5 sub-nav tabs (Bot Control, Assignment Log, Agent Rules, PTO Manager, Schedule Controller)
- [x] Mail Bot config seeded: Slack token, Apps Script URL, Google Sheet ID
- [x] Pro-Rata Calculator: client/src/pages/ProRataCalc.tsx — correct pro-rata logic
- [x] KB: Liability Guide — client/src/pages/kb/LiabilityGuide.tsx
- [x] KB: Fault Decision Tool — client/src/pages/kb/FaultDecisionTool.tsx
- [x] KB: Denied Claim Escalation — client/src/pages/kb/DeniedClaimEscalation.tsx
- [x] KB: Markets & Policy — client/src/pages/kb/MarketsAndPolicy.tsx
- [x] KB: Knowledge Base — client/src/pages/kb/KnowledgeBase.tsx
- [x] App.tsx routes added for all new pages (MailBot, ProRataCalc, 5 KB pages)
- [x] WhipLayout nav updated: Mail Bot in ADMIN_NAV_ITEMS; all KB pages in KB_NAV_ITEMS and HANDLER_KB_NAV_ITEMS

## Phase 6 — Fixes & Enhancements (Aug 3, 2026)
- [x] Mail Bot: admin-only access gate in MailBot.tsx UI (redirect non-admins)
- [x] Mail Bot: listAssignments — allow assigned handler to see their own items (remove adminOnly gate, filter by user's name/slackId for non-admins)
- [x] Doc Gen: My Documents — show list of saved docs (not a generator)
- [x] Doc Gen: Shared With Me — show list of docs shared with user (not a generator)
- [x] LOU Calculator: rebuild as exact match of LOU Calculator reference app (estimate upload Step 1, fleet utilization table, PDF output)
- [x] Pro-Rata Calc: replace with full PD/BI calculator from attached HTML spec (state selection, multi-claimant, negligence doctrine, letter gen, Snapsheet copy)
- [x] KB: fix all 5 pages to use exact CKB content (not generated content)
- [x] Markets & Policy: add Drivewhip Terms of Service and Glossary section
- [x] Mail Bot: add Total Loss Documents category (Daniel Giono primary, OB Subro secondary, General RR third)
- [x] Mail Bot: add Subrogation Documents category (outbound subro-related docs primary, General RR secondary)
- [x] Mail Bot: add Subrogation Documents category (outbound subro-related docs primary, General RR secondary)

## Phase 7 — LOU Calculator DocGen Integration & Mail Bot Roster (Aug 4, 2026)
- [x] LOU Calculator: add parseDocument procedure to lou.ts router (base64 → AI field extraction)
- [x] LOU Calculator: fix getMarketPricing to accept optional marketCode filter
- [x] LOU Calculator: replace LOUCalculatorTab in DocGenerator with exact reference Home.tsx implementation
- [x] LOU Calculator: PDF print output matches sample exactly (print window approach)
- [x] LOU Calculator: Push to Demand Letter writes sessionStorage + navigates to subro-demand tab
- [x] Remove standalone /lou-calculator route from App.tsx (redirect added)
- [x] Remove LOU Calculator from KB_NAV_ITEMS and HANDLER_KB_NAV_ITEMS in WhipLayout.tsx
- [x] Add LOU Calculator back to DocGen NAV_GROUPS Subrogation section
- [x] Mail Bot: seed Daniel Giono (slackId=D0B1BTBBJP9, role=total_loss) and Tim Chan (slackId=D0B22AZ6QB0, role=subro_docs)
- [x] Remove standalone LOU Calculator from WhipLayout sidebar nav
- [x] Add Diminished Value Calc entry in DocGen Subrogation section (opens dvcalc-unkzbfqd.manus.space/agent-login in new tab)

## Phase 8 — Remaining CKB Page Syncs (Aug 4, 2026)
- [x] KB: Reference Hub page (/kb/reference-hub) — 50-state coverage matrix, unauthorized driver rules, total loss fees, mail protocols
- [x] KB: Glossary page (/kb/glossary) — 57 terms with category filter and search
- [x] KB: Resources & Links page (/kb/resources) — claims systems, Slack channels, docs/sheets, external tools (no team contacts, no claim handling checklist)
- [x] KB: Vehicle Anatomy page (/kb/vehicle-anatomy) — matching mockup with vehicle selector, pin legend, component details, documentation guide tabs
- [x] Markets & Policy: Update Terms of Service tab with full 19-policy DriveWhip ToS (verbatim policy language + enforcement statements)
- [x] Hover-to-lookup on claim notes — text selection tooltip that pre-fills Policy & Terms Lookup scenario field
- [x] WhipLayout: Add Reference Hub, Glossary, Resources & Links, Vehicle Anatomy to KB_NAV_ITEMS and HANDLER_KB_NAV_ITEMS
- [x] App.tsx: Register 4 new routes

## Session 2026-08-04 Tasks

- [x] Build Reference Hub page with 50-state coverage matrix, UA rules, TL fees, mail protocols
- [x] Build Glossary page with 57 terms, category filters, and search
- [x] Build Resources & Links page (excluding Team Contacts and Claim Handling Checklist)
- [x] Build Vehicle Anatomy page matching mockup (SVG diagram, pin legend, component details, doc guide)
- [x] Sync DriveWhip ToS (42 sections, effective Aug 2025) into Markets & Policy Terms of Service tab
- [x] Add search/filter to ToS tab
- [x] Add hover-to-lookup tooltip on claim notes (PolicyLookupZone + PolicyLookupTooltip)
- [x] Add URL param pre-filling to KnowledgeBase (?tab=policy&scenario=...)
- [x] Register all new KB routes in App.tsx
- [x] Add Reference Hub, Glossary, Resources & Links, Vehicle Anatomy to nav sidebar
- [x] Merge Fault Decision Tool into Liability Guide as unified AI fault determination with FOL scenario box
- [x] Reformat AI fault output to structured cards (Accident Type, Fault Analysis, State Law Impact, Fault %, Recovery Likelihood, Key Evidence, Recommended Action)
- [x] Rename "Markets & Policy" nav label and page title to "Market and Policy Directory"
- [x] Rebuild Vehicle Anatomy with real sedan image (Toyota Camry), 15 interactive numbered pins, no vehicle picker, no Need Help section
- [x] Upload sedan anatomy image to webdev static storage
- [x] Remove Fault Decision Tool nav entry (merged into Liability Guide)
- [x] Recalibrate Vehicle Anatomy pin positions on sedan image
- [x] Add Copy Result button to Liability Guide fault determination output
- [x] Restrict COI and dec page state options to Whip operating markets only (MD, VA, FL, GA, IL, MA, PA, TX), pre-filled from member's originating market state
- [x] Remove Fault Decision Tool nav entry and route (merged into Liability Guide)
- [x] Recalibrate Vehicle Anatomy pin positions on Toyota Camry sedan image
- [x] Add Copy Result button to Liability Guide fault determination output
- [x] Restrict COI and dec page state selectors to Whip operating markets only (MD, VA, PA, FL, IL, GA, MA, TX)
- [x] Pre-fill COI/dec page state from member's originating market via URL param
- [x] Update stateOfCoverage derivation in db.ts to add TX, NJ, NC market mappings
- [x] Restrict COI and dec page state options to Whip operating markets only (MD, VA, FL, GA, IL, MA, PA, TX), pre-filled from member's originating market state
- [x] Add Preview button (onPreview prop) to all tabs missing it: BlankLetterhead, ClaimantContact, FailedContact, StorageMitigation, CoverageTNC, Denial, DamageDenial, ROR, ReleaseBI, ReleasePD, TLSettlement, SubroDemand, CarrierRebuttal, PaymentReceipt, UrgentlyInvoice, PIPExhaustion, LimitedLiabilityBI, LOUCalculator, MedicalBillsReview, KlutchCOI
- [x] Add Preview button (onPreview prop) to all tabs missing it: BlankLetterhead, ClaimantContact, FailedContact, StorageMitigation, CoverageTNC, Denial, DamageDenial, ROR, ReleaseBI, ReleasePD, TLSettlement, SubroDemand, CarrierRebuttal, PaymentReceipt, UrgentlyInvoice, PIPExhaustion, LimitedLiabilityBI, LOUCalculator, MedicalBillsReview, KlutchCOI
- [x] Add reassign dropdown to handler dashboard callback queue items
- [x] Add expandable call reason + quick reassign to intake records page (without going into view page)
- [x] Add processors to reassign/round-robin dropdown for file-a-claim calls
- [x] Route file-a-claim calls to processors automatically
- [x] Reassign existing file-a-claim intakes to processors via round-robin

## Session 2026-08-05 Tasks
- [x] Add reassign dropdown to handler dashboard callback queue items
- [x] Add expandable call reason + quick reassign to intake records page (without going into view page)
- [x] Add processors (MJ/Daryl) to reassign/round-robin dropdown for file-a-claim calls
- [x] Route file-a-claim calls to processors automatically
- [x] Reassign existing open file-a-claim intakes to processors via round-robin
- [x] LOU Calculator: sessionStorage persistence already implemented
- [x] LOU Calculator: persist state to sessionStorage so navigating away and back restores all fields
- [x] LOU Calculator: replace VEHICLE_CLASSES/MARKETS/STANDARD_RATES with tRPC market-specific pricing (lou.getMarketPricing)
- [x] LOU Calculator: use real utilization data from tRPC lou.getUtilRows
- [x] LOU Calculator: add VIN decoder button to auto-fill Year/Make/Model/Trim
- [x] Subro Demand: add VIN decoder button (NHTSA API) to auto-fill Year/Make/Model/Trim
- [x] Subro Demand: change attachments from free text to multi-select checkboxes
- [x] Subro Demand: add handler dropdown (Tim Chan + Daniel Giono first) to letter
- [x] Subro Demand: fix PDF generation to use structured sections not wrapText(preview)
- [x] Subro Demand: add editable opening paragraph textarea (free-text override of default language)
- [x] Subro Demand: add Storage field to damage itemization
- [x] Carrier Rebuttal: add separate upload slots for our estimate, image report, and carrier rebuttal
- [x] Tow Bill: add Dark Angel Towing (Chicago) and Bar Recovery LLC (Atlanta) from KB TOW_PARTNERS
- [x] Handler dropdown: add to all letter tabs that currently have a free-text handler/adjuster name field
- [x] Payment Receipt: add total_recon purpose (Total Recon — Repair Payment)
- [x] COI: make KlutchCOI state selectable (MD, GA, VA, PA, MA, IL, FL, TX)
- [x] DocGen: remove cert-of-coverage tab (redundant — not in nav, already excluded)
- [x] DocGen: sync Empower denial templates from original KB (empower_member + empower_claimant in DENIAL_TEMPLATES)
- [x] DocGen: Denial tab — rebuild template selector as 3-column card grid matching screenshot
- [x] DocGen: Denial tab — add PIP Exhaustion FL/PA/VA and Med Benefits PA as quick-access navigation cards
- [x] Coverage Position TNC: add Klutch/Metrocars carrier selector with logo buttons
- [x] Coverage Position TNC: PDF letterhead uses carrier logo (Klutch or MetroCars) based on selection
- [x] Process MetroCars logo (invert colors, transparent background) for use on white paper
- [x] Process Klutch logo (transparent background) for use in PDF
- [x] DocGen: remove carrier/subrogee from BI release (fields were orphaned, not in release text or UI)
- [x] TL Settlement: already uses Metro Cars Leasing Corp. — no Felsenburg reference found

## Session 2026-08-05 (Part 2)
- [x] Rename PIP Exhaustion tab to "PIP Bill Review"
- [x] Add Massachusetts (c.90 §34M) to PIP Bill Review states
- [x] Implement full PIP Bill Review: multi-file upload, AI HCFA-1500 extraction, fee schedule review (PA/FL/MD/MA), line-by-line results, EOR PDF generation
- [x] Add extractPIPBills tRPC procedure for AI HCFA-1500 extraction
- [x] Fix orange overuse in all PDF letterheads (title now navy, only logo remains orange)
- [x] Reduce Whip logo size by 20% (36x24 → 29x19) on all letterhead
- [x] Fix LOU Calculator section headers to navy
- [x] Fix Payment Receipt amount color to navy
- [x] Fix COI additional insured/waiver checkmarks to navy

## Session 2026-08-05 (Part 3 - COI Rebuild)
- [x] Rebuild unified COI form builder with insurer selector (Klutch vs Metrocars)
- [x] Klutch COI PDF matches approved form exactly (logo, disclaimer, coverage table with dashes, cert holder = Metrocars, Klutch footer)
- [x] Metrocars COI PDF matches approved form exactly (org header, self-insured disclaimer, dollar limits per state, cert holder = Whip Claims Management, Metrocars footer)
- [x] Insurer toggle with date guidance (Klutch = April 2026+, Metrocars = pre-April 2026)
- [x] State selector with 11 states (MD/VA/FL/GA/IL/MA/PA/TX/NJ/NY/DC)
- [x] Coverage options: Additional Insured, Waiver of Subrogation, UM Rejected, PIP Waived
  - [x] Consolidated nav: single "Certificate of Coverage" entry instead of two separate tabs

## Session 2026-08-06 Tasks
- [x] Slice 6 redesign: MyMailroom.tsx rebuilt per mockup — 5 stat cards (Overdue/Urgent/Legal/Demands/AllPending), dense table with signal column, right-side Sheet drawer on row click (no page navigation), full-width layout, sidebar label "myMailroom"
- [x] myMailroomStats tRPC procedure added to mail router (5 handler-scoped counts)
  - [x] WhipLayout: sidebar label updated from "My Mailroom" to "myMailroom" (camelCase)
  - [x] COI/Dec Page: coverage-through date logic (computeCoverageThrough), still-in-rental toggle, Expiration Date field, duplicate date fields removed
- [x] COI: removed ADDL INSD and SUBR WVD columns from PDF coverage table; removed Additional Insured and Waiver of Subrogation checkboxes from form
  - [x] Dec Page: Toyota make auto-presets Collision and Comprehensive deductibles to $500
- [x] Dec Page: removed "PIP waived per Maryland Transportation Article" sublabel from PIP row
- [x] Dec Page: BI row now always shows state limits (removed "Not elected" for FL biNotMandated)
- [x] Dec Page: "Page 1 of 2" label added to header; maxWidth on limits column to prevent overlap
- [x] COI PDF: ADDL INSD column restored (only SUBR WVD removed per spec); ADDL INSD form checkbox still removed
- [x] Klutch COI: darken the "Insurance Company" wordmark in the logo to match the rest of the logo
- [x] Klutch COI: prevent the word "coverage" from running into the right border of the top disclaimer box
- [x] Klutch COI: remove the strike-through artifact under Vehicle in the insured box
- [x] COI PDFs: widen the INSR LTR column without breaking the rest of the coverage table layout
- [x] COI PDFs: add half-line spacing after items 1 and 2 in Description of Operations / Coverages sections
- [x] Metrocars COI: enlarge the logo by 20%
- [x] Metrocars COI: remove the line through Vehicle under insured
- [x] Metrocars COI: add half-line spacing between the coverages paragraph and the coverage table
- [x] Metrocars COI: fix PIP limits overlap in the coverage table (widened LIMITS column)
  - [x] Dec Page: mainW increased to 67%, column positions adjusted, sidebar contact info fixed, row spacing improved
- [x] Denial letter: top-level field renamed "Letter Date" and auto-populated with today's date; dol template field remains for actual date of loss
  - [x] All Whip letters: addWhipLetterhead reformatted to clean letterhead only (logo + company info + rule); title/subtitle blocks removed; body font 9→10pt across all letters
- [x] Klutch COI logo: darken the PNG programmatically (multiply/darken filter) instead of text overlay

## Mailroom and Mail Bot — Indefinitely Suspended (Owner Directive, October 18, 2026)
- [x] Keep Mailroom and Mail Bot disabled, hidden, and unscheduled indefinitely. Do not perform live Gmail/Slack ingestion, classification, assignment, source marking, attachment recovery, forwarding, backfill, or verification work unless the owner explicitly reauthorizes this area in a future request.
- [x] Preserve existing feature gates and data without deleting or activating either system.

- [x] Slice 7: enable mailIngestGmail cron — Gmail OAuth read, parse raw email, store to mail_items
- [x] Slice 7: enable mailProcess cron — LLM classify, auto-assign handler, urgency scoring
- [x] Slice 7: enable reminder cron — due-date overdue/urgent notifications
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not send or process live test sources.
- [x] Slice 7 correction: switch Gmail ingest from service account to standard OAuth (personal inbox)
- [x] Slice 7 correction: remove is:unread filter — query all mail to:claims@ instead
- [x] Slice 7 correction: use label-based filter — to:claims@drivewhip.com -label:mailroom-done
- [x] Slice 7 correction: add mailroom-done label after processing (never mark read)
- [x] Slice 7 correction: preserve Reply-To/CC sender extraction (never assume From = sender)
- [x] Slice 7: store Gmail OAuth refresh_token in DB (mail_settings table)
- [x] Slice 7: add Gmail OAuth connect flow in admin UI (authorize → callback → store token)
- [x] Slice 7: admin panel — Setup Crons button + Trigger Now button
- [x] Slice 8: schema migration — extend mail_items.source enum to include fax and manual
- [x] Slice 8 Feature A: /api/mail/:id/files upload route (multer + storagePut + mail_item_files insert)
- [x] Slice 8 Feature A: addFile tRPC procedure (auth: assigned handler or admin)
- [x] Slice 8 Feature A: Upload control in MyMailroom drawer Attachments section
- [x] Slice 8 Feature A: Upload control in MailroomItem Attachments section
- [x] Slice 8 Feature B: New Intake form (manual create) with all required fields
- [x] Slice 8 Feature B: createManualItem adminProcedure with synthetic externalId
- [x] Slice 8 Feature B: Auto-classify button (runs classify() on uploaded file, pre-fills fields)
- [x] Slice 8 Feature B: New Intake button wired in admin Mailroom header
- [x] Slice 8: remove any compose/reply controls from mailroom
- [x] Admin Mailroom redesign: adminStats tRPC procedure (6 org-wide counts)
- [x] Admin Mailroom redesign: full-width layout, 6 stat cards with View links
- [x] Admin Mailroom redesign: filter tabs (All/Overdue/Urgent/Legal/Demands/Resolved/Mail Log)
- [x] Admin Mailroom redesign: admin filter row (status, category, handler, date range, search)
- [x] Admin Mailroom redesign: table with Status/Type/Subject/Category/Claim#/Handler/Due/Received/Actions
- [x] Admin Mailroom redesign: right-side Sheet drawer with routing block and Edit Routing
- [x] Admin Mailroom redesign: New Intake + Compose/Upload buttons in header
- [x] Dec Page fix: data merge — named operator, vehicle, VIN, dates, all 6 premiums + total
- [x] Dec Page fix: PIP conditional (waived/enhanced/statutory) not hardcoded
- [x] Dec Page fix: page number clear of logo, section headings navy, column headers fixed
- [x] Dec Page fix: right-align Limits/Deductible/Premium columns, navy premium amounts
- [x] Dec Page fix: sidebar blue left-border accents, online claim address as blue link
- [x] Dec Page fix: page 2 conditions as bold lead-in + paragraph bullets
- [x] Purge demo mail data (mail_items, files, notes, history) — keep config tables
- [x] Update mail tests to self-fixture (no reliance on seeded rows)
- [x] Upload mailbox PNG as static asset
- [x] Add mailbox widget to handler home dashboard (myPendingCount, links to /my-mailroom)
- [x] Add mailbox widget to admin home dashboard (adminStats allPending, links to /mailroom)
- [x] Fix New Intake Select empty-string crash (remove value="" items, use sentinel/undefined)
- [x] Move mailbox to small header icon on handler dashboard (not a section card)
- [x] Move mailbox to small header icon on admin dashboard (not a section card)
- [x] Fix Mailroom Legal tab — label/filter should be Legal only (not demands)
- [x] Fix Gmail OAuth 403 — redirect URI mismatch
- [x] Fix manual intake file upload route (/api/upload/document)
- [x] Add AI extract-and-fill endpoint: reads uploaded doc, returns subject/sender/claimNumber/category/urgency/dateOfLoss/responseDue/bodyText
- [x] Rebuild New Intake UX: upload-first flow, AI auto-fill button reads doc and populates all fields, one-click create+assign
- [x] Assignment cadence: 3 per handler per run, Tue-Fri only gate in triggerNow/mailProcess
- [x] Admin Mailroom: auto-refresh every 30s so new items appear live without manual reload
- [x] Admin queue: show "assigned" tick as items get assigned (live count update)
- [x] Status shows "assigned" but handler shows "Unassigned" — verified active data contains no assigned records without a handler; unassigned records are new or resolved
- [x] Add sort control to admin Mailroom table with newest-first source-received timestamp as the default
- [x] Slack ingest: download actual PDF files to S3 (mail_item_files), not just stub rows
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not debug or run live Gmail ingest.
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not alter live labels or Slack reviewed markers.
- [x] Bulk archive: checkbox column, select-all, archive button in admin Mailroom
- [x] Summary column in All Mail table showing brief note of what the mail is

## Session 2026-08-10 Tasks
- [x] Gmail ingest: fix query to is:unread to:claims@drivewhip.com (was querying all mail without is:unread)
- [x] Gmail ingest: add Pass 2 — also query is:read to:claims@drivewhip.com and insert those with status=resolved (auto-resolve already-read emails)
- [x] Gmail ingest: add resolvedInserted to IngestGmailResult interface and result tracking
- [x] Gmail ingest: add listReadMessages to GmailFetchFn interface and real implementation
- [x] Dec Page: verified handleDownload matches approved format; states MD/VA/FL/GA/IL/MA/PA/TX only confirmed
- [x] Slack backfill: attempted recovery of 139 Slack files into production S3; 131 restored and 8 permanently unavailable because their Slack source files were deleted
- [x] Verify file proxy works after backfill (four recovered Slack PDFs returned HTTP 200 with application/pdf through immutable file-ID proxy URLs)
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not run deployed Trigger Now.

## Session 2026-08-11 Mailroom Repairs
- [x] Fix Trigger Now parsing when an upstream endpoint returns HTML instead of JSON
- [x] Correct Slack assignment posts: resolve readable agent mentions, remove/correct the six incorrect posts, and preserve valid links
- [x] Add admin reassignment for individual Mailroom items and post the updated assignment to Slack
- [x] Restrict Slack ingest to unreviewed claims-mail files; record reviewed/checkmarked items as resolved only
- [x] Restore attachment records and proxy access for ingested Slack files
- [x] Persist and render Gmail email bodies in the Mailroom record drawer
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not perform deployed legacy recovery.

## Session 2026-08-11 Mailroom Legacy Completion
- [x] Quantify active records missing attachments, extracted content, actionable titles, or AI summaries (638 active email: 283 without file records and 16 without body/summary; 565 active Claims Mail: 0 without file records, 11 without body/summary, 26 placeholder summaries)
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not backfill legacy source attachments or content.
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not reclassify legacy records.
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not audit live Gmail or Slack source state.

## Session 2026-08-11 Default Queue and Priority Routing
- [x] Keep resolved records out of the default Admin Mailroom view; display them only via the Resolved filter
- [x] Immediately assign LORs, attorney correspondence, and demands to Jayla on receipt
- [x] Preserve the Tuesday–Friday cadence for all non-priority Mailroom work

## Session 2026-08-12 Mailroom Urgent Alarm Rules
- [x] Treat escalated records, all demands, time-limit demands, Holt matters, and court documents as urgent
- [x] Surface urgent-alarm records in the Urgent queue and send repeated handler reminders until resolved
- [x] Reconcile existing active priority legal mail into the urgent alarm path (47 records)

## Session 2026-08-12 Mailroom Reroute Usability
- [x] Replace numeric handler-ID entry with a named handler dropdown in all Mailroom reroute controls

## Session 2026-08-12 Handler-Addressee Routing
- [x] Route non-legal, non-injury, non-demand mail addressed to an active handler directly to that handler
- [x] Preserve priority legal, injury, demand, court, Holt, and time-limit routing over addressee routing
- [x] Correct the Alfred Ofili claim mail from Jovel to Natashia when the source confirms her as the addressee

## Session 2026-08-12 Storage Mitigation Letter
- [x] Replace the Storage Mitigation Letter body with the approved notice language

## Session 2026-08-12 Revised Storage Letter and Spacing
- [x] Replace the Storage Mitigation Letter body with the latest approved notice language
- [x] Apply 1.5 line spacing to applicable Document Generator letter bodies

## Session 2026-08-12 Mailroom Forward to Claim
- [x] Verify claim-email data and Gmail sending authorization for controlled Mailroom forwarding
- [x] Implement forwarding of original Mailroom content and recoverable attachments to a selected claim email with an audit record
- [x] Add a recipient-confirmed Forward to Claim action in the Mailroom record drawer
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not reconnect Gmail or request send permission.
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not send a live forwarding test.

## Session 2026-08-13 Fresh Fax Attachments
- [x] Retry fresh Slack file metadata and bounded storage uploads when newly ingested fax attachment persistence fails
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not ingest or forward a live fax.

## Session 2026-08-17 Medical Bills Queue
- [x] Detect medical bill, provider invoice, and medical demand mail from Claims Mail and eFax
- [x] Route medical bills and all demands exclusively to Jayla
- [x] Add Bills queue visibility in Admin Mailroom and Jayla’s myMailroom
- [x] Classify and place recoverable existing medical bill records into the Bills queue (21 active records routed to Jayla)

## Session 2026-08-17 Bills Backfill and Record Selection
- [x] Retroactively classify recoverable existing medical bills and route confirmed bills to Jayla (21 active records confirmed)
- [x] Move four confirmed legacy medical-provider bills into the Bills queue and assign them to Jayla
- [x] Move 17 additional active records with explicit medical-billing evidence into the Bills queue and assign them to Jayla
- [x] Repair Mailroom selection checkboxes so clicks toggle selection without opening the record drawer

## Session 2026-08-18 Mailroom Forwarding Integrity
- [x] Display original email body where present and meaningful fax/document context where source content consists only of page markers
- [x] Restore original attachment open/download access through immutable file-ID proxy URLs
- [x] Implement direct Slack source recovery for forwarded attachments and clean forwarded fax body construction
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not send a live recipient-confirmed forwarding test.

## Session 2026-08-18 Litigation and Queue Boundaries
- [x] Add a Litigated Claim action that escalates the item to the administrator and records the action
- [x] Allow handlers to select their Mailroom records with checkboxes
- [x] Limit Demands to demands, Bills to medical bills, and Legal to court/legal-service documents only

## Session 2026-08-12 Coverage Position and PDF Preview
- [x] Replace the Coverage Position Letter body with the approved TNC-primary notice language
- [x] Make applicable Document Generator Preview actions render the generated PDF in the preview pane

## Session 2026-08-12 Klutch Policy Declarations
- [x] Serve the approved Klutch Policy Declarations HTML verbatim at its own application route
- [x] Add a Document Generator entry that opens the verbatim policy declarations page
- [x] Verify state application and native browser Print / Save PDF behavior without altering the source layout

## Session 2026-08-12 Denial and Acknowledgment Claim Heading
- [x] Replace the served Policy Declarations source with the corrected approved HTML verbatim
- [x] Add date, claim, loss, vehicle, VIN, driver, and professional reference fields to every Denial and Acknowledgment letter

## Session 2026-08-11 Published Mailroom Verification
- [x] Verify the published Trigger Now response is valid JSON and its live run completes
- [x] Eliminate the published Trigger Now Service Unavailable response and return a prompt structured result
- [x] Move full Claims Mail polling and legacy attachment recovery into bounded scheduled Mailroom work
- [x] Run bounded Slack intake through the proven Gmail Heartbeat callback and retire the failing standalone Slack callback
- [x] Transition an already-ingested Slack item to resolved when it is subsequently marked reviewed in Claims Mail
- [x] Make Trigger Now execute one safe bounded Gmail and Claims Mail recovery batch rather than only acknowledging deferred work
- [x] Store and sort by the source received timestamp: Gmail received date or Slack Claims Mail upload date
- [x] Recover missing attachment rows through Slack and Gmail recovery paths
- [x] Re-run AI classification for unresolved items missing summaries or descriptive titles
- [x] Display the generated Mailroom summary in the record detail; verified alongside the captured email body on a live representative record
- [x] Extend the Mailroom search bar to find text in subject, summary, email body, and extracted document content
- [x] Verify live attachment open/download, generated summary, email body, and David Mason search after publishing this checkpoint

## Session 2026-08-11 Assignment Quality and Demand Queue
- [x] Require an unresolved, unreviewed source and successful content capture before Mailroom assignment
- [x] Keep items with unreadable or missing source content in the unassigned review lane rather than auto-assigning them
- [x] Fix the Admin Mailroom Demands card so it opens the populated demand-filtered queue
- [x] Measure the legacy Mailroom content backlog and estimate its completion timeline under the safe refresh throughput (797 items; approximately 159.4 minutes at 25 items per five-minute pass)

## Mailroom Content Refresh Eligibility Repair
- **Owner directive (2026-10-06): Mailroom and Mail Bot are dormant. Do not modify, activate, schedule, test against live sources, or expose either feature until explicitly resumed. All remaining Mailroom items below are intentionally deferred.**
- [x] Reprocess unresolved records with placeholder “attachment contents unavailable” summaries so stored Claims Mail PDFs receive content-based titles and summaries
- [x] Prevent unreadable manual-review items from repeatedly blocking later readable Gmail and Claims Mail records in bounded processing runs
- [x] Make the manual Trigger Now command non-blocking so it cannot be held open by a slow external source or database connection
- [x] Add a lightweight Mailroom warm-up callback and reduce scheduled Gmail, Slack, and content-processing batches below the callback deadline
- [x] Display per-job schedule-registration results in Mailroom Setup so failed background jobs are immediately actionable
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not run a recovery callback against live sources.

## Session 2026-08-11 Mailroom Pagination
- [x] Make the displayed result range update when the rows-per-page selection changes

## Session 2026-08-11 Mailroom Audit and Summary Quality
- [x] Audit all active email, mail, and fax records; resolve any source item already read, reviewed, or checked
- [x] Ensure active Mailroom records represent only unread/unreviewed source mail with complete captured content
- [x] Make the row summary action-oriented, including category, document type, and applicable action such as an attached demand
- [x] Use on-demand parsing updates at the user’s request instead of adding a recurring chat schedule

## Session 2026-08-11 Mailroom Assignment Source Marking
- [x] Mark Gmail claims messages read after a successful Mailroom assignment
- [x] Add the configured checked marker to the originating #claims-mail post after a successful Mailroom assignment

## Session 2026-08-11 Mailroom SLA and Demand Deadlines
- [x] Fix Admin Mailroom Assigned filtering so only records with a real assignee appear
- [x] Define overdue as a missed Mailroom review deadline, not merely an assigned status
- [x] Calculate four business review hours in Tuesday–Friday, 1:00–6:00 PM Eastern for ordinary assigned mail
- [x] Set LOR review deadlines to one business day after assignment
- [x] Store a distinct demand deadline calculated from the demand's stated timing and received date
- [x] Continue demand reminders until the assigned handler records a settled or denied resolution

## Session 2026-08-11 Mailroom Assignment Boundary
- [x] Prevent Mailroom ingest, classification, routing, and reassignments from creating Slack assignment posts
- [x] Preserve Mailroom internal assignment records and existing Slack reviewed-marker behavior
- [x] Verify a live Mailroom processing run creates no Slack assignment messages

## Session 2026-08-11 Mailroom Repairs

- [x] Make Trigger Now complete within a single request by batching Slack metadata lookups and limiting synchronous classification
- [x] Restrict Gmail ingest to unread claims-addressed messages while preserving resolved status for any already-stored read messages
- [x] Fix Trigger Now parsing when an upstream endpoint returns HTML instead of JSON
- [x] Correct Slack assignment posts: resolve readable agent mentions, remove/correct the six incorrect posts, and preserve valid links
- [x] Add admin reassignment for individual Mailroom items and post the updated assignment to Slack
- [x] Restrict Slack ingest to unreviewed claims-mail files; record reviewed/checkmarked items as resolved only
- [x] Restore attachment records and proxy access for ingested Slack files
- [x] Persist and render Gmail email bodies in the Mailroom record drawer
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not perform deployed legacy recovery.

## Document Generator Letter Corrections
- [x] Remove statute-of-limitations language from every Document Generator letter output
- [x] Correct Coverage Position Letter field mapping so the driver field cannot use the handler/adjuster name
- [x] Render and verify the corrected Coverage Position Letter with distinct driver and handler values

## Handler Mailroom Forwarding
- [x] Restore visible recipient-confirmed Forward to Claim controls for assigned handlers in personal and full item Mailroom views
- [x] Verify assigned handlers can forward while unassigned handlers remain blocked and every forwarding event remains audited

## Insurer Date-of-Loss Rule
- [x] Apply Klutch Insurance Company only to date-of-loss values on or after July 1, 2026
- [x] Apply Metrocars Leasing Corp. to all date-of-loss values before July 1, 2026
- [x] Replace insurer helper copy so it references the July 1, 2026 DOL cutoff rather than April coverage-start dates
- [x] Test the June 30 and July 1, 2026 boundary behavior in all relevant document forms

## Klutch Navigation
- [x] Remove the unfinished Klutch Dec Page from active Document Generator navigation
- [x] Preserve and verify the approved Klutch Policy Declarations entry

## Certificate Naming
- [x] Rename the active Certificate of Coverage navigation and workspace label to Certificate of Insurance
- [x] Rename the rendered certificate PDF heading and preview text to Certificate of Insurance
- [x] Verify the renamed certificate remains fully functional

## COI and Declarations Coverage Rules
- [x] List Metrocars Leasing Corp. as additional insured and the renter as the named operator on COIs
- [x] Mark applicable COI coverages as extending to the Metrocars additional insured
- [x] Enforce Florida BI limits of $10,000/$20,000, mandatory non-waivable PIP, and automatic UM rejection on COIs and declarations
- [x] Enforce automatic UM rejection for Georgia on applicable COIs and declarations
- [x] Render and verify Metrocars, Florida, and Georgia document outputs
- [x] Reduce the Metrocars Leasing Corp. named-insured emphasis and increase the Additional Named Insured emphasis in the COI insured block
- [x] Select Maryland’s mandatory UM and UIM coverages for both named-insured and additional-insured COI indicators

## Carrier Selection Date Source
- [x] Use Subscription Start Date, rather than Date of Loss, to select Klutch or Metrocars at the July 1, 2026 cutoff
- [x] Rename all related Certificate of Insurance labels and helper copy to Subscription Start Date
- [x] Test June 30 and July 1, 2026 Subscription Start Date boundary selection

## Project KIM — Owner-Authorized Staging Bootstrap
- [-] Deferred pending explicit owner resumption, AWS authorization, and the approved `KIM-GitHubOIDC-Bootstrap-Staging` template in the owner-controlled us-east-1 account.
- [-] Deferred with the staging bootstrap; verify OIDC trust and deployment-role outputs only after the owner resumes and authorizes provisioning.
- [x] Stop before provisioning application infrastructure or changing any production KIM system
- Deferred by owner on 2026-10-06. The required AWS authorization and approved CloudFormation template are not attached to this workspace; do not provision KIM resources until the owner explicitly resumes this staging-only task.

## Claims Workspace — Handler Productivity Desk
- [x] Add a handler-facing Claims Workspace route and sidebar entry without replacing the existing application navigation
- [x] Create user-scoped note, quick-note, task, and accident-workspace persistence with autosave support
- [x] Build the Notes workspace with rich text, checklists, tags, pinned/archive states, search, and task conversion
- [x] Build the personal Tasks & Alerts workspace with priority, due date/time, reminder, snooze, recurrence, and completed-history views
- [x] Build the Accident Workspace with editable diagrams, top-down vehicle objects, drawing, road controls, versions, and snapshot export
- [x] Add optional loss-location Map mode with draggable/rotatable vehicle overlays
- [x] Hand off workspace facts and scene analysis to the existing Liability Guide for documented liability and first-party recoverability reasoning
- [x] Add a persistent minimized Claims Workspace panel with quick note, new task, today’s tasks, and recent notes

## Claims Workspace Accident Diagram Enhancements
- [x] Add direct click-and-drag vehicle rotation plus discrete rotate controls to the accident diagram
- [x] Improve accident-diagram vehicle silhouettes so insured and claimant vehicles clearly resemble top-down cars
- [x] Add editable street and road labels to the accident diagram
- [x] Add address and approximate-location search that centers the optional map behind the accident diagram vehicles

## Document Generator, Dashboard Announcements, and Escalation Enhancements
- [x] Add estimate upload and structured estimate parsing to the Subro Demand Letter workflow
- [x] Add estimate upload and structured estimate parsing to the Carrier Rebuttal workflow
- [x] Add an admin-editable dashboard announcement system with new-feature callouts and a safe positivity message fallback
- [x] Add opt-in birthday collection in the announcement area and personalized birthday recognition for teammates
- [x] Restore the original Knowledge Base attorney names and contact information in Denied Claim Escalation

## September 2026 Document Generator Repairs
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not perform a live claims-email or Claims Mail verification.
- [x] Trace the user’s prior Gmail test message and correct any claims-only unread eligibility mismatch without requiring a resend (scheduled intake stored Liberty Mutual “RE: Uber claim 510206250” as Mailroom item 2880001)
- [x] Add a PD-only Failed Contact Letter date-of-loss field and computed statute-of-limitations notice above the footer
- [x] Replace invalid URL-only estimate parsing inputs with browser-upload compatible document parsing for Subro Demand and Carrier Rebuttal
- [x] Make the Klutch Dec Page still-in-rental expiration calculation and editable result visibly available in the form filler
- [x] Preserve the approved static Klutch Policy Declarations entry while separately exposing the interactive Klutch Dec Page form
- [x] Reformat BI and PD release PDFs against the attached approved release references

## September 2026 Standard Release Layout Refinement
- [x] Use approved 2–3 page legal-document margins and a centered title for BI/PD releases while keeping all non-title content standard weight

## Scheduled Mailroom and Threaded Claims Mail Intake
- [x] Repair all Mailroom schedule callbacks so Gmail intake, Claims Mail intake, classification, and reminders run reliably on their configured cadence
- [x] Ingest attachments from Claims Mail root posts and all related Slack thread replies using the same reviewed-marker rules
- [x] Resolve Mailroom reminder recipients through active Mail Bot Slack IDs when a handler email has no Slack directory match
- [x] Cap daily overdue Mailroom reminders at the ten oldest eligible items until the backlog is cleared
- [x] Restore automated deployment capacity after the current platform service-quota failure

## September 2026 Mailroom Assignment Cadence Repair
- [x] Keep Gmail and Claims Mail source ingestion running continuously while limiting routine handler assignment to the Tuesday–Friday 1:00 PM Eastern batch and preserving immediate priority routing

## September 2026 Claims Workspace Navigation and Layout
- [x] Add Claims Workspace as a sidebar tab for dashboard users
- [x] Make the Claims Workspace panel moveable so it can be repositioned instead of obscuring underlying claim information
- [x] Add an explicit close control to the floating Claims Workspace bubble so users can dismiss it and reopen it from the sidebar

## September 2026 Estimate Parser Repair
- [x] Repair the shared uploaded-estimate parser used by Subro Demand and Carrier Rebuttal when the AI response contains no directly parseable JSON object

## September 2026 Production Acceptance Validation
- [x] Confirm the repaired uploaded-estimate parser completes in both Subro Demand and Carrier Rebuttal using a real production document-upload flow
- [x] Confirm the Klutch Dec Page expiration calculator produces the required initial-term, weekly-renewal, editable-last-rental, and before-start-warning results in the production form

## September 2026 Data Visibility and Claims Mail Source Marking
- [x] Determine why the dashboard shows zero intake data and restore verified records or correct the active data view without deleting existing data
- [x] Wire Mailroom resolution to add the configured reviewed marker to the originating Claims Mail Slack post without blocking the resolution outcome
- [-] Deferred indefinitely under the owner’s Mailroom/Mail Bot suspension; do not resolve live Claims Mail or add a source marker.

## September 2026 Intake Trend Restoration
- [x] Restore processing for eligible Aircall voicemails so new intake records and the 7-Day Intake Trend reflect real current inbound work
- [x] Prevent bounded voicemail recovery from attempting a duplicate intake insert when a concurrent or prior intake record already exists

## September 2026 Remaining Actionable Repairs
- [x] Work through remaining actionable document, Mailroom, and live-verification checklist items while preserving data and leaving third-party authorization requirements explicitly pending. All remaining Mailroom entries are intentionally dormant under the owner’s feature-pause directive; Project KIM remains explicitly deferred pending restored AWS credentials and owner resumption.
- [x] Allow the legacy Mailroom content refresh to classify recoverable image attachments through the existing vision path instead of limiting refresh to PDF files
- [x] Verify the deployed image-refresh path creates an actionable Claims Mail summary (image record 630008 refreshed successfully)
- [x] Prioritize recoverable attachment-backed records so empty legacy emails cannot repeatedly block later Claims Mail image and PDF summary refreshes

## September 2026 Loss Intake QA Vision
- [x] Provide a written description of the intended Loss Intake recorded-statement, notes, field-completion, and SnapSheet QA function without implementing process changes
- [x] Expand the Loss Intake write-up to cover claims-channel monitoring, new-report tracking, member-contact speed, engagement scoring, documentation QA, and management reporting without process changes
- [x] Correct the write-up so Claims Channels specifically means #claims and #claims-remotemarkets
- [x] Add Helpdesk/processor channel posts, photo-triggered in-office timing, and remote-market statement-completion standards to the write-up

## September 2026 Mail Feature Controls
- [x] Temporarily disable Mailroom and Mail Bot activity, remove active Mailroom scheduled jobs, hide their sidebar and dashboard entries, block direct routes and background intake, and allow an administrator to restore each feature from Settings

## September 2026 Softphone Repair
- [x] Diagnose the reported Softphone loading failure and confirm the live embedded Aircall workspace loads successfully without changing the paused Mailroom or Mail Bot state

## September 2026 Mailroom Dropdown Repair
- [x] Diagnose and repair the reported Mailroom dropdown interaction failure while retaining administrator-controlled feature pausing. The Admin Mail sort selector now passes its selected mode to `mail.adminQueue` (it previously changed local state but never changed the server query); category, source/type, handler, status, date, and search filters remain wired to the queue query. No Mailroom schedule, direct-route gate, or visibility setting was enabled.

## September 2026 Settlement Demand and Form Reset Repairs
- [x] Add Total Loss itemized damages fields for ACV, storage, admin fee, sales tax, salvage deduction, and calculated total
- [x] Repair Settlement Demand preview opening and RE-line PDF formatting
- [x] Add a clear/reset action to every Document Generator form filler
- [x] Confirm the published production bundle exposes the repaired Total Loss fields, preview, and Clear Form control

## September 2026 Loss Intake Dispatch Migration
- [x] Replace the existing Loss Intake page with the specified Loss Intake Dispatch dashboard while preserving the Whip IVR visual system
- [x] Add a persistent dispatch data model for notices, duplicate-source links, claim filing state, intake work, and SLA audit data
- [x] Implement Slack source synchronization, duplicate collapse, and Slack-thread filing-state evaluation according to the specification
- [x] Implement the separate Unfiled Claims and Intake Follow-up views with business-hour SLA, on-site priority, and data-quality warnings
- [x] Add protected, disabled-by-default scheduled dispatch controls and editable-in-place Slack output support for the specified processor and intake-rep destinations
- [x] Add automated test coverage and development-preview validation for the Loss Intake Dispatch replacement
- [x] Enable Google Workspace access and add Claims Tracker corroboration before activating live Dispatch publishing schedules

## September 2026 Dispatch Structure and Blank Letterhead Refinement
- [x] Rebuild Loss Intake Dispatch to match the operational QA dashboard structure and visual hierarchy in the referenced completed dashboard task
- [x] Make Blank Letterhead modular so handlers can add, omit, and reorder applicable content areas
- [x] Keep a working formatted Blank Letterhead preview available throughout composition

## September 2026 Claims Tracker and Knowledge Export
- [x] Enable Google Workspace access and connect Claims Tracker corroboration to Loss Intake Dispatch before scheduling live publish output
- [x] Implement corroboration against the specified Liability Claims Tracker workbook (`1kh3QUnUBYolTmffRCnO1rGYEIEkSvm8ltLrn_Y0ua8A`), with Slack remaining authoritative when sources disagree
- [x] Add a separate app-level, read-only Google Sheets authorization path so deployed Loss Intake Dispatch can query the authorized Claims Tracker workbook at runtime
- [x] Resolve the stale production API artifact so the deployed Claims Tracker OAuth route matches the verified local route
- [x] Enable the Google Sheets API for the Whip Claims Hub Google Cloud project so the authorized read-only token can query the Claims Tracker workbook
- [x] Inventory Whip Claims knowledge-base content, claims operations, loss-intake processes, and document-generation workflows for export
- [x] Create a structured Claude Cowork knowledge package with source-grounded Markdown content and a CSV knowledge index
- [x] Deliver a ZIP containing the reusable knowledge package and CSV index
- [x] Verify the live Loss Intake Dispatch board exposes the connected Claims Tracker state, source health, and disabled-by-default publishing controls
- [x] Repair Dispatch rows that render an incomplete SLA target and surface the live Claims Tracker connection state in Source Health

## September 2026 Development Service Recovery
- [x] Restore the stopped Whip IVR development server and confirm the preview is healthy

## September 2026 Standard Release Layout Refinement
- [x] Use approved 2–3 page legal-document margins and a centered title for BI/PD releases while keeping all non-title content standard weight

## September 2026 Loss Intake Backfill Reconciliation
- [x] Reconcile September 7–11 Loss Intake records for unique losses, duplicate collapse, overall and segmented SLA attainment, median first-contact business minutes, statements obtained, and template posting

## September 2026 Loss Intake Data and Safeguard Audit
- [x] Audit the September 10 Gravity Forms exclusion, Eddie Jones duplicate pair, Chasten Baker and John Montague SLA clocks, unfiled evidence, Chicago routing, in-office detection, Contina Smith status, processor wording, and quiet-hours behavior without creating live Slack posts
- [x] Repair the discovered historical duplicate-collapse gap for the Eddie Jones / member 12850 / VIN 672938 pair without overwriting source links or operational evidence
- [x] Prevent unchanged Loss Intake Dispatch processor and intake worklist runs from posting or updating Slack messages
- [x] Restore authorized Slack source-history access for #claims, #claims-remotemarkets, and #escalations so excluded Gravity Forms posts and absent source notices can be counted and audited

## September 2026 Approved Klutch Declarations Consolidation
- [x] Remove the obsolete interactive Klutch Dec Page sidebar entry and retain the approved Klutch Policy Declarations entry
- [x] Add the still-in-rental expiration calculator to the approved Klutch Declarations page and unify Subscription Start Date with Date Issued in the COI and approved declarations workflows
- [x] Add Klutch Insurance Company NAIC 17966 to the appropriate insurer-identification area of the COI and approved Declarations output
- [x] Defer the pending Slack source-history audit per the user's request to put a pin in it; do not create an external Slack pin or post

## September 2026 Approved Klutch HTML Preservation
- [x] Restore the approved Klutch Policy Declarations HTML as the source-of-truth document view and integrate only the required rental-expiration/date behavior without replacing its layout

## September 2026 Shared Estimate Parser Repair
- [x] Repair empty structured-response handling in the shared estimate parser used by Subro Demand and Carrier Rebuttal uploads
- [x] Diagnose and repair the actual retained-upload parsing path when both structured model attempts return no usable estimate fields
- [x] Add scan-image recovery for retained PDF estimates so image-only source documents can be parsed without requiring manual field entry
- [x] Capture privacy-preserving stage diagnostics for the still-failing real sandbox estimate upload and repair the identified extraction stage

## September 2026 Total Loss Settlement Itemization
- [x] Add the ACV, storage, admin fee, sales tax, salvage deduction, and calculated total itemization block to the Total Loss Settlement form and formatted PDF preview

## September 2026 Estimate Workflow Field and Preview Enhancements
- [x] Extract claimant and insurer fields from usable repair-estimate evidence when present, while retaining editable handler fields
- [x] Add the requested insurance-company dropdown to Subro Demand and Carrier Rebuttal: Whip Claims Management, Assurant Claim Management, Klutch Insurance, Total Recon, Whip Inc., and Metrocars Leasing Corp.
- [x] Make the adjuster selection and formatted Preview action visible and usable in Subro Demand and Carrier Rebuttal

## September 2026 Carrier Rebuttal, Subro Demand, LOU, and Announcements
- [x] Parse the carrier offer, denial/rebuttal reason, adverse carrier, and adverse claim number from the appropriate Carrier Rebuttal uploads
- [x] Make the Carrier Rebuttal upload actions unambiguous and ensure the generated draft is an editable rebuttal letter rather than an unused field
- [x] Correct Subro Demand RE/salutation spacing and remove honorifics so it addresses the carrier or handling adjuster by name
- [x] Make LOU Calculator Clear Form reset all calculator inputs and output state rather than only showing a confirmation toast
- [x] Add controlled in-dashboard release notices that expire after 48 hours, fall away after a birthday has been supplied, and recognize upcoming/today teammate birthdays
- [x] Add a daily morning message behavior and choose a managed trigger that does not affect the paused Mailroom, Mail Bot, or Dispatch publishing schedules

## September 2026 Call Performance Tracking
- [x] Rebuild Call Tracking with a readable performance overview, period controls, and progress since tracking began
- [x] Segment live Aircall performance for Processors (Daryl/MJ), Intake (Ana/Bennet/Carlito), First Party (Jovel/Annie/Natashia/Lorraine), and Liability (Giovanni/Jayla)
- [x] Separate unnamed queue/ring-group calls from named-handler performance so missed-call coverage is not attributed incorrectly

## September 2026 Loss Intake Same-Loss and Intake-Only Corrections
- [x] Replace VIN-only filing correlation with same-loss matching: VIN fragment plus nearby date of loss and member where present; honor direct thread Claim IDs and thread-level VIN corrections
- [x] Remove the Processor queue, view, component, routes, and dedicated digest from the Loss Intake board; processor work remains outside this application flow
- [x] Use Slack Store Operations arrival evidence—not inspection schedules or arbitrary thread photos—to establish in-office priority and the 10-minute clock
- [x] Add read-only market inspection scheduling to prioritize today’s plan after confirmed Slack arrivals without treating the schedule as attendance evidence
- [x] Build one claimable shared Intake queue for Ana, Bennet, and Carlito, with atomic ownership, 30-second shared refresh, daily productivity, and visible store/remote depths
- [x] Schedule source refreshes at 8 AM, 11 AM, 2 PM, and 5 PM Eastern on business days using the existing Heartbeat gate; keep Slack digest destination-configured and disabled until a channel is supplied
- [x] Restore the prior leadership, Intake QA, metrics, filters, detail drawer, and source-health composition for the shared Intake workspace
- [x] Allow #claims and #claims-remotemarkets to refresh independently when one configured Slack source cannot be read; persist the exact missing-source warning and suppress the digest on partial coverage
- [x] Restore production bot history-read access for #escalations (`C03LK1Z8XFG`); the Intake bot now reads #claims, #claims-remotemarkets, and #escalations successfully (channel metadata lookup remains unnecessary and lacks its optional scope)
- [x] Set the remote-markets source to `C092UPKR79D` and verify production bot history access without changing the protected Dispatch publishing state

## September 2026 Claims QA Migration and Workflow
- [x] Rename Weekly QA to Claims QA and preserve 165 historical AI call-quality scorecards in Call Tracking with full migrated detail and handler-scoped visibility
- [x] Add the published v9 role rubric with 171 items, evidence and citation fields, N/A/not-determinable scoring, critical-first rating, and small-sample suppression
- [x] Add manual draft, human-confirmed critical score, release, handler response/sign-off, coaching message, independent calibration, and adjudication workflows with leader/handler row-level access controls
- [x] Add migrations, idempotent legacy-scorecard merge behavior, and rewrite flagging after repeated rubric-defect overturns; no 92-audit baseline was manufactured because no source set was present
- [x] Pause and hard-disable the legacy Weekly QA auto-publisher; new Claims QA work cannot be published automatically

## Dashboard tickets and Claims QA experience — September 22, 2026

- [x] Add a secured Tickets workspace for handlers to submit bugs, issues, suggestions, and other dashboard feedback; include personal history, administrator Team Triage, status/priority workflow, and a dashboard shortcut.
- [x] Configure the authenticated `daily-ticket-digest` Heartbeat (task `BNWh4gxdsCRCZmomrjyUEa`) to check hourly and send one idempotent weekday digest at 5:30 PM America/New_York; preserve ticket ownership and digest audit state in the database.
- [x] Add Claims QA handler filtering, month-over-month quality progress, and repeated-miss signals with the existing scored/critical/N-A rules unchanged.
- [x] Make Claims QA evaluations row-clickable for the evidence overlay; make the explicit Open Audit control use a dedicated audit URL, and correct the detail overlay’s responsive full-height layout to avoid narrow-card overlap.
- [x] Preserve strict separation between Claims QA and the 165 historical AI Call Quality records: Claims QA cannot list or detail those rows; Call Tracking retrieves them through its dedicated legacy-detail procedure.

## September 2026 Claims QA Trend and Review Workspace Redesign
- [x] Apply the visual contract for a trend-led leadership overview, scorecard risk, team pulse, most-missed and repeated-missed drilldowns, and a filterable audit queue
- [x] Implement role-specific right-side review workspaces while preserving manual release, response, adjudication, messaging, calibration, access controls, and audit logs
- [x] Keep all 92 imported claim audits unreleased and separate from the 165 preserved AI Call Quality records, which remain available only in Call Tracking
- [x] Validate the redesign with 12 focused Claims QA tests, the full 274-passing regression suite, TypeScript checks, production build, desktop admin and handler browser views, and mobile responsive capture

## September 2026 Claims QA Accessibility and Intake Backfill
- [x] Make every desktop Claims QA audit-table row keyboard-accessible and clickable, while keeping the Open review button independently actionable without duplicate propagation
- [x] Replace handler-facing leadership copy with released-results language and the Review my evaluations action; verified under Jovel Villa preview with unreleased audits withheld
- [x] Add bounded, explicit historical Slack replay support without altering the scheduled cursor behavior; reran September 7–11 non-publishing reconciliation across all configured source channels
- [x] Re-materialize 34 September 7–11 records from accessible Slack sources (75 bounded threads processed, 587 thread events); no Slack digest was published and the protected Intake publishing toggle remains off

## September 2026 Loss Intake Acceptance Reconciliation
- [x] Repair historical source replay to support an explicit bounded time window without adding ordinary open-work backlog targets
- [x] Ingest workflow-bot FNOL parent posts as valid source notices and verify the change against the Chasten Baker source thread
- [x] Reconcile the September 7–11 cohort across all three readable source channels and document named-case, Gravity Forms, filing, arrival, SLA, duplicate, and quiet-publish findings in `loss_intake_september_2026_audit.md`

## September 2026 Total Loss Settlement Breakdown
- [x] Add sales tax with a 6% ACV calculator, Maryland title and registration fees, administration fee, tear-down, storage, and salvage deduction to the Total Loss settlement form
- [x] Include each applicable component in the continuously calculated itemization, formatted preview, generated PDF, and AI Total Loss letter contract
- [x] Verify browser calculation with ACV $10,000, 6% sales tax, $185 title/registration, $295 admin, $450 tear-down, $1,260 storage, and $1,000 salvage for a net $11,790; preview rendered each itemization line

## September 2026 Claims QA Visual Replacement and Ticket Approval
- [x] Replace the Claims QA presentation with the approved evaluations-first queue: four KPI cards, compact status/search/role controls, exactly ten audits per page, pagination, and mobile audit cards.
- [x] Keep the queue visible behind a 44vw/max-760px right-side review workspace with a clear Overview hierarchy, leadership safeguard/actions, explicit reviewed-evidence cards, misses-first ordering, and all-items access.
- [x] Preserve handler privacy and workflow: impersonated Jovel Villa sees only released personal reviews, no leadership controls, and the handler filter resets correctly when switching from leadership view.
- [x] Validate the visual replacement through authenticated desktop admin, right-side review workspace, desktop handler, and mobile handler captures; run 12 focused Claims QA tests plus 278 application tests (1 skipped), TypeScript, production build, and diff validation.
- [x] Notify the owner immediately on ticket submission, record the delivery outcome, require a visible implementation summary before Ready for approval, and record a separate approved-for-production decision without automatic deployment.
- [x] Apply and verify the narrow ticket-approval schema migration: ready_for_approval/approved_for_production statuses plus owner_notified_at, production_ready_at, and production_approved_at.


## September 2026 — Total Recon Repair Workspace
- [x] Add direct **Total Recon Repairs** sidebar workspace for admins and handlers (`/kb/total-recon`).
- [x] Preserve the legacy CKB claimant pitch verbatim, including approved no-charge-loaner eligibility: active personal insurance plus comprehensive and collision, verified before scheduling.
- [x] Add nearest-shop lookup for Total Recon Laurel (3521 Whiskey Bottom Rd, Laurel, MD 20724) and Rockville (14670 Southlawn Ln, Rockville, MD 20850), with Google Maps geocoding, local MD/DC/NoVA ZIP/city fallback, distance ranking, copy-address, and directions actions.
- [x] Add repair scheduling and claim-file safeguards: full VIN/photo, lot/drop-off notation, Slack coordination, final-invoice use for subro, and Tesla-capable labor-rate guidance.
- [x] Add map loading/offline fallback so shop location guidance is never blank.
- [x] Validate: 7 focused Total Recon tests; full suite 286 passed / 1 skipped; TypeScript, production build, diff check, desktop/mobile visual capture.


## September 2026 — Repair Layout and Call Outcome Accuracy
- [x] Reduce lateral padding and expand the responsive content shell on Market and Policy Directory / Total Recon Repairs without compromising mobile gutters.
- [x] Normalize Aircall `missed_call_reason` in both API sync and webhooks so `abandoned_in_classic`, `abandoned_in_ivr`, and `short_abandoned` are stored as **abandoned**, rather than incorrectly grouped with no-agent misses; preserve answered, voicemail, and legacy statuses.
- [x] Validate responsive Total Recon layout and outcome mapping: 19 focused tests; full suite 293 passed / 1 skipped; TypeScript, production build, and diff check passed.


## September 2026 — Repair, Medical, and Call-Safety Completion
- [x] Add a fillable Maryland accepted-liability Total Recon claimant email. It ranks Laurel/Rockville from a searchable address, inserts the recommended shop and distance, describes Total Recon benefits, and conditions a loaner on verified active comprehensive and collision coverage.
- [x] Complete Total Loss settlement itemization with ACV, sales tax, title/registration fees, administration fee, tear-down charge, storage, and salvage deduction in the form, live itemization, AI-letter input, and PDF. Render a full VIN on its own line below vehicle details.
- [x] Repair Medical Bill Review uploads and structured analysis; preserve seven named intake slots, support PIP/BI/UMBI analysis, add a response-letter preview/download, and link the PIP review to the state-appropriate exhaustion notice.
- [x] Use signed, model-readable document URLs for both Medical Bill Review and PIP document parsing, with successful non-production PDF smoke tests for analysis and PIP parsing.
- [x] Add a formatted Pro-Rata explanation-letter preview/download and apply the restrained printer-neutral treatment to the document workspace while retaining the colored Whip mark.
- [x] Normalize Aircall outcomes (answered, missed, voicemail, abandoned) and create callback tasks for missed/abandoned Claims Line calls as a durable application-side safety net.
- [x] Complete Aircall administrator routing review and publish the Whip Claims Line update path: Claims Processors (Daryl and MJ) ring simultaneously for 48 seconds, then Claims First-Party Overflow (Annie, Jovel, Lorraine, and Natashia) rings simultaneously for 48 seconds, followed by a final 48-second processor retry and voicemail. This removes the prior 204-second last retry from the existing-claim path (300 seconds down to 144 seconds) without changing the separate new-claim route. Aircall availability remains user-controlled; the flow does not mark an offline person available.


## October 2026 — Georgia UM/UIM COI Correction
- [x] Make Georgia UM/UIM rejection a **named-insured choice**, not an automatic coverage election, in both Certificate of Insurance and the retained declarations renderer.
- [x] Apply the same rejection state to both applicable COI rows: UM and UIM now each display **REJECTED BY NAMED INSURED** and omit limits when selected.
- [x] Validate a Georgia COI PDF with the named-insured rejection enabled (Laroy Riley / Tesla sample): both UM and UIM rows render `REJECTED BY NAMED INSURED` with no limits.
- [x] Validate: 306 passing tests / 1 skipped, TypeScript, production build, and diff check.


## October 2026 — Document Workflow Verification
- [x] Confirm Total Loss Settlement form and rendered letter carry ACV, sales tax, title/registration, administration, tear-down, storage, and salvage deductions. Rendered proof keeps the full 17-character VIN on its own line.
- [x] Confirm Total Loss Subrogation Demand switches to total-loss itemization and includes ACV, storage, sales tax, admin fee, and salvage deduction in both the form and the two-page PDF.
- [x] Make Subrogation Demand section rules grayscale; all revised correspondence is printer-neutral outside the colored Whip mark/logo.
- [x] Confirm Medical Bill Review accepts a signed document URL and produces structured bill/diagnosis/PIP/BI analysis, expert summary, and response-letter draft; confirm PIP bill parser supports the same signed document route and PIP exhaustion PDF handoff.
- [x] Confirm the Pro-Rata Calculator is in the sidebar, matches the dashboard shell, calculates PD/BI allocations, and previews/downloads a formatted neutral letter with a colored Whip mark.
- [x] Validate: live Medical Review returned 1 bill, 1 diagnosis, $125 PIP allowed, expert summary, and response letter; live PIP parser returned structured output; 307 tests passed / 1 skipped, TypeScript, production build, and diff check passed.


## October 2026 — Direct Tool Access
- [x] Keep **Pro-Rata Calculator** as a top-level Knowledge Base sidebar item at `/pro-rata` for both leadership and handlers, with formatted letter preview/download after calculation.
- [x] Add **Medical Bill & PIP Review** as a direct sidebar item for both leadership and handlers, with stable direct routes `/medical-bill-review` and `/pip-bill-review` that open the Medical Bill Review instead of the general Document Generator landing tab.


## October 2026 — Document Generator Form Stability
- [x] Fix Blank Letterhead and direct Medical/PIP document routes losing field focus during unrelated app-level state updates. Route components are now stable module-level components instead of recreated inline functions.
- [x] Add a route-stability regression test guarding against inline Document Generator route functions.
- [x] Browser-validate sustained Blank Letterhead entry: entered `John Smith`, waited through live-preview regeneration, retained input focus, and confirmed the updated recipient and greeting in the formatted preview.
- [x] Validate: 309 passed / 1 skipped tests, TypeScript, production build, and diff check.


## October 2026 — LOU Demand Integration
- [x] Replace the fragile one-time LOU storage read with an explicit parent-managed handoff plus session recovery path. The handoff transfers LOU amount, Whip/adverse claim numbers, loss date, carrier, adjuster, vehicle, and VIN into Subro Demand.
- [x] Add a compact **Loss of Use calculator** directly in Subro Demand: repair start/end, daily rental rate, automatic day/total calculation, and **Add to demand** action. The standalone **Full LOU Packet** remains available for a separate calculation/documentation PDF.
- [x] Browser-validate full handoff: 5 days × $42.50 transferred $212.50 plus claim/carrier/vehicle fields; mini demand calculator: 3 days × $55.00 set demand LOU to $165.00 and updated the demand total.
- [x] Validate: 310 passed / 1 skipped tests, TypeScript, production build, and diff check.


## October 2026 — Utilization-Backed LOU Packet
- [x] Upgrade the embedded Subro Demand LOU calculator to use the same `lou.getMarketPricing` market-rate source and `lou.getUtilRows` daily utilization source as the standalone Full LOU Packet.
- [x] Add support inputs to the mini calculator: market/location, vehicle class/rate basis, repair facility, RO number, registered owner, and a live utilization-data indicator.
- [x] Append a complete Loss of Use Supporting Schedule to the same Subro Demand PDF when selected: claim/vehicle table, repair period, daily utilization log, rate basis, total LOU calculation, legal basis, methodology, and packet-enclosure notation.
- [x] Preserve the standalone Full LOU Packet for independent export; its full handoff now carries market, vehicle-class, repair, owner, and repair-date details into the demand mini calculator.
- [x] Validate live: Washington DC / Tesla Model 3 / Oct 1–6 returned 5 daily utilization rows at 98.0%; 5 days × $57.00 added $285.00 and generated a four-page Subro Demand PDF with the LOU schedule listed as an enclosure and appended in pages 3–4.
- [x] Validate: 311 passed / 1 skipped tests, TypeScript, production build, and diff check.


## October 2026 — Estimate-First Subro Demand
- [x] Move the repair-estimate upload ahead of every Subro Demand field, immediately beneath Quick Links.
- [x] Retain drag-and-drop auto-reading and the explicit **Read & pre-fill** control; its instructions now state the fields it populates below: claim, carrier, vehicle, VIN, claimant, loss date, and repair amount.
- [x] Add a layout regression assertion confirming the sole upload control appears before Claim Information.
- [x] Browser-verify the top-of-page sequence and validate: 312 passed / 1 skipped tests, production build, and diff check.


## October 2026 — Subro Demand Letter Pagination
- [x] Correct the supplied Subro Demand’s orphaned **Demand for Payment** heading and sparse split across pages.
- [x] Keep Itemization and Enclosures together; when payment/remittance/signature do not fit, begin a clean letterhead continuation page and keep that entire unit together.
- [x] Tighten section gaps and signature spacing without changing the colored Whip mark or letter content.
- [x] Render and inspect the NF108376 proof: two intentionally structured letter pages, no dangling heading, no split payment block, and no embedded LOU schedule unless selected.
- [x] Validate: 313 passed / 1 skipped tests, production build, and diff check.


## October 2026 — Compact Subro Demand Letter
- [x] Remove the printed enclosure block from the Subro Demand letter; selected documents still remain packet attachments, and the optional LOU schedule still appends separately.
- [x] Use a wider 0.7-inch text frame, 8.8 pt body type, and 4.25 pt leading to improve readability while retaining one balanced correspondence page.
- [x] Consolidate remittance language into Demand for Payment and add deliberate separation after Total Subrogation Demand before that section.
- [x] Render and inspect a full claim proof: one page, no enclosure list, no continuation page, no orphaned payment heading, and clear whitespace between itemization total and Demand for Payment.
- [x] Validate: 313 passed / 1 skipped tests, production build, and diff check.


## October 2026 — Subro Demand Carrier and Estimate Prefill
- [x] Replace the internal insurance-company selector on Subro Demand with a third-party/adverse-carrier selector: State Farm, Progressive, GEICO, Allstate, Liberty Mutual, Safeco, Nationwide, Travelers, USAA, Farmers, American Family, Erie, The Hartford, Kemper, The General, Auto-Owners, Chubb, plus manual entry.
- [x] Clarify recipient ownership throughout the form: **Their Adjuster Name**, **Their Claim #**, and **Their Claims / Subrogation Mailing Address**; preserve Whip’s full `XXX-1234-123456-123456` Snapsheet file number in its own field.
- [x] Extend repair-estimate extraction to return a printed carrier address, repair start/end, and repair-order number; prefill those only when explicitly present in the document. Carrier mailing addresses remain editable and require claim-specific verification because national carriers commonly route subrogation by state or claim.
- [x] Put VIN decode before Year/Make/Model, and reorder the mini LOU calculator so market/location and vehicle class come first; default editable repair facility to Total Recon; prefill repair dates and RO number from the estimate when available.
- [x] Browser-validate the desktop split workspace at 1440px: readable two-column claim fields, third-party carrier/adjuster clarification, VIN-before-vehicle, market/class-first LOU controls, and Total Recon facility default.
- [x] Validate: 314 passed / 1 skipped tests, TypeScript, production build, and diff check.


## October 2026 — Verified Carrier Address Presets
- [x] Add automatic editable address fill for Allstate: `Allstate Insurance Company, PO Box 660636, Dallas, TX 75266`, using Allstate’s official property-and-casualty claims mailing instruction.
- [x] Add automatic editable address fill for The General: `The General Claims Department, PO Box 8001, Stevens Point, WI 54481-9820`, using The General’s official claims-documentation instruction.
- [x] Research all other bundled national carriers against their own published sources. Their sites require state-, adjuster-, online-portal-, or claim-specific routing and do not publish a safe generic inbound auto-subrogation postal address, so no potentially incorrect address was fabricated. An address printed on the uploaded estimate continues to prefill the editable address field.
- [x] Browser-validate selecting Allstate: carrier set to Allstate and its three-line mailing address populated immediately.
- [x] Validate: 19 focused parser/form tests, TypeScript, production build, and diff check passed.


## October 2026 — Full Carrier Correspondence Directory
- [x] Give every bundled third-party carrier an editable mailing-address preset in Subro Demand: State Farm, Progressive, GEICO, Allstate, Liberty Mutual, Safeco, Nationwide, Travelers, USAA, Farmers, American Family, Erie, The Hartford, Kemper, The General, Auto-Owners, and Chubb.
- [x] Add the carrier-published preferred delivery method and a claim-routing caveat beneath the selector so a handler can use fax, email, portal, assigned-adjuster delivery, or the address as appropriate.
- [x] Preserve State Farm’s policy-state warning, Travelers’ FedEx-only subrogation-payment restriction, and The Hartford’s prohibition on using the NJ PIP-medical-billing address for PD demands.
- [x] Browser-validate State Farm selection: the editable default address and explicit portal/policy-state routing cue render together; full suite 314 passed / 1 skipped, TypeScript, production build, and diff check passed.


## October 2026 — Total Recon Exclusivity
- [x] Remove the unsupported “Other listed repair partners” section and its legacy repair-shop data from the Total Recon repair workspace.
- [x] Retain only the two actual Total Recon Maryland facilities: Laurel and Rockville.
- [x] Add a regression assertion preventing unsupported repair-partner listings from returning; browser-validated the clean Total Recon page, with 10 focused tests, TypeScript, production build, and diff checks passing.


## October 2026 — Total Recon Claimant Email and Aircall Readout
- [x] Update the accepted-liability email to copy the selected Total Recon location, official address, official phone number, and distance into the claimant-facing message.
- [x] Correct the Rockville repair-facility data to **627 Southlawn Lane, Rockville, MD 20850** and add the official Total Recon number, **(301) 762-2195**, for both locations (validated against totalreconauto.com).
- [x] Add a booked-service toggle that states Total Recon will contact the claimant within 24–48 hours, replace transportation/POI wording with **Claimant needs a rental** and **Confirmed comprehensive and collision coverage on dec page**, and keep both actions directly reflected in the email preview.
- [x] Browser-validate the complete Rockville flow: selected shop, correct address/phone, 0.1-mile recommendation, booked-service timeline, rental/coverage language, and copyable completed email.
- [x] Compare matched Claims Line business days before (Sep 24, 25, 28) and after (Oct 1, 2, 5) the latest Aircall tracking/callback deployment: answer rate increased from 40.3% to 52.9%, while all non-answered calls declined from 59.7% to 47.1%. The new status normalization distinguishes 37 caller abandons from 36 no-agent misses after deployment; earlier calls used only the combined missed label, so the individual abandonment rate is not historically comparable.


## October 2026 — Flexible Total Recon Follow-up
- [x] Replace the rigid accepted-liability email with a claimant-ready Total Recon repair follow-up that never assumes liability acceptance.
- [x] Add three message contexts: discussed as an option, referred to Total Recon, and left voicemail/follow-up.
- [x] Keep automatically selected nearest-shop name/address/phone/distance available, and add an optional paste-or-type field for precise location or appointment details; pasted details take precedence in the copied message.
- [x] Keep the simple rental and dec-page comprehensive/collision coverage language and tailor the 24–48-hour statement to whether a referral has already been made.
- [x] Validate the updated form visually and with 10 focused Total Recon tests, TypeScript, production build, and diff checks.


## October 2026 — Weekly Dashboard Updates
- [x] Preserve feature announcements after their 48-hour lead period in an active, handler-facing seven-day recap instead of dropping them from the home dashboard.
- [x] Add a visible **This week’s updates** section to the home header, with concise feature summaries and direct in-app actions; the current feature remains the primary banner without duplication.
- [x] Seed this week’s functional updates: Medical Bill & PIP Review, the estimate-first Subro Demand workflow, Claims Line callback safety net, and the flexible Total Recon follow-up.
- [x] Update admin wording so feature posts are understood as a 48-hour lead plus weekly recap, and validate the data contract, UI source, dashboard browser rendering, TypeScript, and focused announcement tests.


## October 2026 — TNC Denial Letter Corrections
- [x] Replace the parenthetical raw ISO loss-date sentence in both TNC PIP and TNC Liability denials with a direct North American date sentence (for example, “on October 2, 2026”).
- [x] Format the Date of Loss in the denial letter heading in the same North American form.
- [x] Remove “(if known)” from the entered TNC carrier claim-number line; an available input is now presented simply as **Claim Number**.
- [x] Browser-generate a populated TNC Liability Denial proof confirming the visible header and body both display October 2, 2026; focused letter tests, TypeScript, production build, and diff checks pass.


## October 2026 — Massachusetts Klutch COI Coverage Limits
- [x] Fix the Klutch COI coverage-table branch that replaced all state minimums with dash placeholders. Klutch certificates now use the selected state’s BI, PD, UM, UIM, and PIP rules just as Metrocars certificates do.
- [x] Confirm Massachusetts rule output: BI **$20,000/$40,000**, PD **$5,000**, UM **$20,000/$40,000**, UIM **$20,000/$40,000**, and PIP statutory minimum **$8,000**.
- [x] Browser-render and inspect a Massachusetts Klutch proof (Oct. 1, 2026 issue date): all five amounts are visible in the PDF limit cells; no dash placeholders remain.
- [x] Add a regression test preventing a return to Klutch blank-limit placeholders.


## October 2026 — Bounded Mailroom Recovery Trigger
- [x] Replace the browser-blocking Trigger Now path, which could sweep up to 30 Slack history pages and every file page in one tRPC request, with a bounded recovery that attempts at most one Gmail item, one Gmail attachment recovery, and one Claims Mail item.
- [x] Add an 8-second deadline with best-effort database teardown; a slow external source now returns a clear handoff result instead of holding the dashboard open until the proxy deadline.
- [x] Keep classification, content reading, routing, assignment, source acknowledgement, and broader attachment recovery in the bounded scheduled callbacks—not in the browser request. Existing manual-review holds stay skipped by the scheduled processor.
- [x] Preserve the disabled Mailroom/Mail Bot feature gate. No schedule was enabled, no Gmail/Slack job was run, and no mail was ingested, classified, assigned, marked, or sent.
- [x] Validate: targeted Mailroom suites 20 passed; full suite 321 passed / 1 skipped; TypeScript, production build, and diff check passed.


## October 2026 — Massachusetts COI Preview Verification
- [x] Reproduce the supplied MA/Klutch certificate in the published app using **MA**, **10/01/2026–10/08/2026**, and **KIS9312**. The formatted PDF preview opens and renders the Massachusetts BI $20,000/$40,000, PD $5,000, UM/UIM $20,000/$40,000, and PIP $8,000 amounts.
- [x] Add a regression assertion that preserves the Unified COI Preview wiring (`handleDownload(false)` → data URL → PreviewPanel iframe) alongside the existing MA limit test.
- [x] Validate against production in the connected browser and run 322 passing tests / 1 skipped, TypeScript, production build, and diff checks.


## October 2026 — Direct Handler Aircall Recovery
- [x] Audit the live Whip Claims Line flow and retain the existing **Key 1 — New Claim** and **Key 2 — Existing Claim** processor paths without expanding general call distribution.
- [x] Restore direct-extension tracking for Demily Flores (Aircall user `1763684`, extension `011`) and map both Demily and Bennet Carlos into the live voicemail sync’s handler directory, so direct calls and voicemails are retained in Claims processing and assigned to the correct handler rather than silently excluded or left unowned.
- [x] Add regression coverage for Demily’s direct Claims call scope and registered extension; full validation passes: 323 tests / 1 skipped, TypeScript, production build, and diff check.
- [x] Verify the 14 active Claims handler extensions remain provisioned in Aircall. Direct extensions are account-wide according to Aircall’s published support guidance; the shared Claims Line retains only the intentional Key 1/Key 2 routing and does not fan general inbound volume to individual handlers.


## October 2026 — Sidebar Alignment
- [x] Left-align wrapped Knowledge Base labels, including **Market and Policy Directory**, so two-line labels align with their icon rather than centering within the sidebar.
- [x] Apply the same reliable left alignment to Knowledge Base extra navigation items; full validation passed with 323 tests / 1 skipped, TypeScript, production build, and diff checks.

## October 2026 — Handler Productivity Dashboard and PIP Bill Review
- [x] Add a universally visible **Handler Productivity Dashboard** sidebar entry for both admin and handler navigation. It opens the owner-selected Claude source in a new tab and does not frame, copy, proxy, or alter the source’s independent schedule.
- [x] Rebuild the in-app **PIP Bill Review** as an editable five-step workflow alongside—not instead of—the existing AI-powered Medical Demand Review workspace.
- [x] Support PA Act 6 (110% Medicare), MD reasonableness review, FL 80% of 200% Medicare with EMC/14-day flags, and MA WC schedule with the first-$2,000 health-insurance coordination control; include editable lines, multi-file PDF/image/ZIP intake, and line-by-line PIP exhaustion allocation.
- [x] Add neutral, print-friendly PDF preview/download outputs: provider payment letter(s), provider EOR, internal EOR with review notes, attorney PIP log, and Generate All. Reuse the approved colored Whip logo with black/gray document styling.
- [x] Resolve document signer identity from the effective active handler, including handler-view/impersonation, rather than hard-coding an administrator. Browser-validated admin and Jovel Villa contexts plus a synthetic PA calculation and PDF preview.
- [x] Validate 330 tests passed / 1 skipped, TypeScript, production build, and diff check.

## October 2026 — PIP Scan-Only Upload Repair
- [x] Replace the incorrect PDF-as-image extraction path with a private, authenticated in-memory PIP upload route. PIP packet bytes are not placed in document storage or analyzer file history.
- [x] Add structured scan-safe extraction: embedded PDF text when present and rendered first-page vision fallback for scan-only HCFA/EOB/itemized packets; preserve editable bill lines and immediately run the PIP calculation when lines are found.
- [x] Add clear extraction status and error feedback rather than silently discarding unreadable uploads.
- [x] Browser-validate the supplied 61-page scan-only PA packet: extracted 7 editable bill lines, produced review results, and opened a payment-letter PDF preview. Full validation: 332 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — PIP PDF Preview and Formatting Repair
- [x] Replace the compressed inherited PIP PDF presentation with dedicated neutral templates: a full-width Whip letterhead, clean claim and total summary blocks, readable black/gray EOR/log tables, controlled internal-review notes, separate footer/page-number bands, and correct zero-payment wording.
- [x] Keep PDF object URLs alive for the entire PIP workspace and restore the same in-app iframe preview pattern used by the established Document Generator, with Open and Download fallbacks for each output.
- [x] Browser-validate a synthetic PA packet: all four preview payloads are nonempty `application/pdf` files; visually inspect the Payment Letter and Internal EOR in Chromium’s PDF viewer with no header/footer overlap or table clipping. Validation: 334 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — PIP Payment and Exhaustion Outputs
- [x] Add an explicit **PIP exhaustion letter** to PIP Bill Review. It is available for preview/download after a recalculated review reaches a $0.00 remaining PIP balance and is included in Generate All when exhausted.
- [x] Exhaustion notices show the applicable PIP limit, prior payments, payment in the current review, total benefits applied, $0.00 remaining benefit, state-aware neutral explanatory wording, and the effective handler signature.
- [x] Create five synthetic samples (payment letter, provider EOR, internal EOR, attorney log, and exhaustion notice); visually inspect the exhaustion notice and retain all samples as a review ZIP.

## October 2026 — Loss of Use Utilization Update
- [x] Import `UtilizationReport_9-30-26.xlsx` into the LOU runtime dataset: 204 market-month entries across 22 report months, through September 30, 2026.
- [x] Fix the standalone LOU and Subro-support schedules to use the workbook’s reported Occupancy/Utilization value rather than recomputing from incompatible columns. This prevents the prior impossible 10,000% rates.
- [x] Preserve source counts as **Available Fleet** and **Rented**, add the report month/source note (including an explicit latest-available-report label for future dates), and remove unsupported blanket claims about historical utilization ranges.
- [x] Correct the standalone LOU PDF total-box contrast so the claim amount remains readable. Browser/PDF validation: a synthetic October 2026 DC example renders 749 Available Fleet, 739 Rented, 98.7% reported utilization, and a visible $150.00 total.

## October 2026 — Standalone Loss of Use Footer Repair
- [x] Move the standalone Loss of Use legal support, note, and signature block to a separately letterheaded second page. The factual utilization schedule and total remain on page 1 with its own fixed footer, preventing the prior footer collision.
- [x] Browser-validate the regenerated two-page sample: page 1 ends with the $150.00 total and clear footer; page 2 contains the supporting basis and signature without clipping. Full validation: 340 passed / 1 skipped, TypeScript, production build, and diff check passed.

- [x] Refine the standalone Loss of Use pagination so the **Whip letterhead appears only on page 1**. Page 2 retains a clean supporting-basis title, signature, and footer without repeating the logo/contact header; visually validated in the regenerated two-page PDF.

## October 2026 — Claimant Total Loss CCC Valuation Prefill
- [x] Add a claimant-settlement-only CCC ONE Market Valuation upload in **TL Settlement & Release**. The deterministic parser reads a text-readable CCC PDF and prefills claimant, claim number, loss date, vehicle, VIN, supported market, adjusted ACV, CCC vehicular tax, and salvage/TMU deduction.
- [x] Treat CCC **Adjusted Vehicle Value** as the settlement ACV and display Prior Damage for review only, preventing a second subtraction. Expose CCC report reference, base value, prior damage, adjusted ACV, tax, CCC total, and the live settlement total so the handler can spot a mismatch before issuing a document.
- [x] Validate the supplied `ALEMANVAL.pdf` in browser: Jose Aleman / ATL-5683-480561-102835 / GA, $1,337.50 adjusted ACV + $88.28 tax − $1,100.00 salvage = matching $325.78 CCC and settlement total; generate a formatted claimant settlement PDF preview.

## October 2026 — Total Loss Claimant Release Output
- [x] Make **TL Settlement & Release** produce a separate matching **Claimant Property-Damage Release**, not only the settlement offer. The release uses the same claimant, calculated net settlement consideration, date of loss, and state/market jurisdiction.
- [x] Match the supplied approved `General_Release_Winston.pdf` format: an unbranded one-page legal document, centered bold title, compact plain-text paragraphs, Illinois/state-specific governing-law line, and side-by-side claimant and witness signature/printed-name/date blocks.
- [x] Add both Preview Claimant Release and Download Claimant Release actions; the shared PDF preview switches to the selected release output.
- [x] Browser-validate a synthetic Illinois release for Quianna Winston with March 20, 2026 loss and $9,223.44 consideration. Full validation: 344 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Klutch Policy Declarations Print Repair
- [x] Fix the Approved Klutch Policy Declarations print stylesheet so each intended declaration page owns exactly one 8.5×11-inch Letter sheet. The document no longer emits the prior footer-only blank pages.
- [x] Add a visible Print/Save PDF reminder that browser file names, URLs, dates, and other Chrome headers/footers are controlled by the native dialog; turning that setting off produces the clean document without browser-added fields.
- [x] Render and visually inspect a fresh Chromium PDF: exactly 2 Letter pages, page 1 and 2 declarations intact, one document footer per page, and no `file:`/user-path browser artifacts. Full validation: 345 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Total Loss Settlement Packet Repair
- [x] Make **TL Settlement & Release** produce two independent editable outputs: a claimant-facing Whip settlement offer and a compact, unbranded claimant property-damage release. Each now has its own Preview and Download action rather than the release replacing the settlement offer.
- [x] Rebuild the settlement offer to follow the supplied packet’s compact correspondence style: claimant address and claim details, a controlled settlement breakdown, editable opening/payment text, a clear tender paragraph, and a claimant acceptance block. All narrative body text is regular weight; only controlled headings/totals are emphasized.
- [x] Compact the release into a readable one-page legal form with a centered title, regular-weight legal paragraphs, state-law line, and aligned claimant/witness signature, printed-name, and date blocks.
- [x] Extend CCC upload parsing for claimant address and CCC transfer/title fees, and constrain AI drafting to optional editable opening prose so it cannot duplicate the controlled breakdown or closing.
- [x] Browser-validate the supplied `DidionSettlementPacket.pdf`: Eric Didion / GB-12601-299010-261171X / 2017 Acura ILX / MD; $9,035.00 ACV + $587.28 tax + $400.00 fees = matching $10,022.28 settlement. Visually inspect both the final one-page settlement offer and compact release with no clipping or abnormal spacing. Full validation: 348 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Loss of Use Monthly Utilization Reconciliation
- [x] Corrected standalone LOU and appended Subro Demand LOU schedules to present one source row per applicable monthly utilization snapshot, instead of incorrectly repeating a month-end snapshot as daily telemetry.
- [x] Added the source workbook's reported-unrented count and clear reconciliation: Rented + Reported Unrented = Reported Rentable Fleet. The source’s separate total-fleet unavailable/hold population is now explicitly identified as unallocated by individual market rather than inferred.
- [x] Verified the supplied Miami July 2026 packet facts: 147 rented + 14 reported unrented = 161 reported rentable fleet; source-reported occupancy is 91.0%. Generated and visually reviewed updated standalone and Subro Demand examples.
- [x] Retained the reported workbook occupancy without recomputing from incompatible columns. No dashboard announcement was created; await the owner’s explicit all-clear for team-facing announcement publication.

## October 2026 — Loss of Use Carrier-Safe Utilization Format (Reverted; Daily Source Pending)
- [x] Tested and visually validated an alternate carrier-safe monthly aggregate format without fleet-count fields.
- [x] Reverted that alternate format at the owner’s direction on October 19, 2026. The current standalone and Subro Demand LOU documents again use the prior monthly-reconciliation format from checkpoint `32b2dab`.
- [-] Pending owner-supplied or owner-authorized day-by-day utilization source. Do not represent monthly snapshots as daily evidence or announce the interim format as team-ready.

## October 2026 — TNC PIP Denial Carrier Fields
- [x] Add the missing **TNC Carrier Name** and **TNC Claim Number** inputs to the TNC PIP Denial template. The values now reach the generated denial instead of producing `[TNC Carrier Name]` and `[TNC Claim Number]` placeholders.
- [x] Make the carrier-reference paragraph conditional: it prints only when at least one carrier detail is supplied, avoiding an empty reference section in a denial that does not yet have a TNC carrier claim.
- [x] Browser/PDF-validate a synthetic TNC PIP denial: it displayed both inputs and rendered `James River Insurance` with `JR-987654321`; a second empty-field output omitted the carrier-reference block entirely. Full validation: 349 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Klutch Policy Documents Workspace
- [x] Replace the fragmented Klutch policy-document navigation with one **Klutch Policy Documents** workspace branded from the supplied Klutch logo/brand system. Legacy Klutch Declaration, COI, TNC coverage, and Dec Page links normalize to this workspace; the duplicate legacy TNC coverage-position entry is no longer exposed.
- [x] Add durable, additive policy, term, claim, document-audit, endorsement-approval, event, and sequence tables with a checked migration. Policy and Klutch claim identifiers are allocated server-side under transaction locks; handlers cannot hand-type or derive them from a VIN/SnapSheet number.
- [x] Support the supplied document set: Policy Declarations, TNC Coverage Denial, Carrier Coverage Position, Policy Cancellation Notice, and KIC-END-002 endorsement. The workflow applies guardrails: Period 0 is not deniable, carrier position requires the linked declaration and TNC denial, and KIC-END-002 requires carrier-request evidence plus server-recorded admin approval.
- [x] Add explicit in-workspace handler notes: **Created is not sent**, **Policy identity is server-issued**, and **Handler check**. Every preview/download only creates immutable policy/claim-file audit metadata with `CREATED_NOT_SENT`; the workspace has no email, mailing, or delivery action.
- [x] Browser-validate issue/select/audit/preview using a synthetic MD policy, then remove all test policy, terms, documents, claims, events, and reset empty sequences. The shared operational dataset is clean: 0 policies, 0 documents, 0 claims, 0 events.
- [x] Fix browser-found PDF defects before delivery: TiDB-compatible policy selection, DATE-object preservation in displayed and PDF terms, and actual millimetre paragraph leading so page-2 legal text does not overlap. The final declarations preview was visually checked at two pages with correct dates and clean spacing. Full validation: 363 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Klutch Preview, Print, and Field Completion
- [x] Add **Preview draft declaration** before policy issuance. It opens an on-page PDF with **Open / Print** (native browser Print/Save PDF) and **Download PDF** without issuing a policy, creating a Klutch number, recording an audit, emailing, or delivering anything.
- [x] Make issued-document actions explicit and reliable: every generated Klutch form now opens the same on-page PDF preview with Open / Print and Download controls, while preserving the created-not-sent audit behavior.
- [x] Replace the generic identity cards with handler-focused workflow notes: start with the Whip/SnapSheet claim, preview before issuance, and created is not sent.
- [x] Replace the free-form member address with street, city, state, and ZIP fields; render the formatted mailing address in policy notices. Add optional TNC insurer name and insurer claim number fields to Klutch TNC coverage denials and render them only when supplied.
- [x] Browser-validate the draft two-page declaration and the issued TNC denial: the generated denial showed `James River Insurance`, `JR-987654321`, the member’s structured address, Whip claim `GB-0000-000000-000002`, and separate server-issued Klutch policy/claim IDs. Remove the temporary policy, term, claim, document, and event afterwards; database count returned to 0 for each.

## October 2026 — Klutch Premium Allocation and Reference-Style Outputs
- [x] Replace manual annual premium entry with the legacy declaration model: weekly membership fee (default **$35.00**) × coverage weeks (52 for a standard 12-month term) = policy-period premium. Allocate it across eligible coverages using legacy weights: BI 30, PD 12, Collision 25, Comprehensive 13, PIP 8, UM 7, UIM 5; waive/reject/ineligible coverages receive no premium and the remaining elected coverages are rebalanced.
- [x] Replace generic dashboard-style PDF construction with document-specific, reference-style renderers for the declarations, TNC denial, carrier coverage position, cancellation notice, and KIC-END-002 endorsement. Remove printable preview/audit stamps and retain standard Klutch identity, form references, legal layout, and document-specific action controls.
- [x] Fix the preview lifecycle so switching Klutch document types revokes and clears a prior PDF rather than showing a stale document under the newly selected form.
- [x] Correct the TNC denial renderer so optional **TNC insurer name** and **TNC insurer claim number** actually print when entered, in a clear reference-only paragraph that does not imply a determination by that insurer.
- [x] Browser-validate a synthetic $35 × 52 = $1,820 declaration with Open/Print and Download controls, then a populated TNC Period 3 denial that rendered `James River Insurance` / `JR-987654321` without clipping. Delete the synthetic policy and all dependent rows after validation; database count returned to zero across Klutch policy tables. Full validation: 366 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Supplied Klutch Policy Documents Workflow Migration
- [x] Replace the prior React workspace surface with the owner-supplied `KlutchPolicyDocuments.html` workflow at `/klutch-policy-documents.html`, reachable from the single Document Generator navigation item. The page retains the supplied handler-facing form, live document preview, Policy Register, and native Print / Save as PDF control.
- [x] Replace the source page’s local-policy registry behavior with authenticated server endpoints and the durable shared register. Local storage retains only unsaved form convenience; policy number, term history, VIN registry, Klutch claim number, document audit, cancellation, renewal, correction, and endorsement approval are server-owned.
- [x] Add the applied additive `0018_klutch_shared_register.sql` migration: shared VIN lock/register, member and vehicle lookup columns, new-lease confirmation, term revisions, policy transaction fields, document metadata, and per-user draft persistence. Preserve policy records additively.
- [x] Enforce fixed premium policy server-side: $35 weekly membership fee × 26/52 weeks depending on a 6/12 month term, reallocated only across elected eligible coverages. The source page’s calculated premium cannot override the server rule.
- [x] Browser-validate the supplied page with synthetic data: it generated server policy `KIC-MD-100100`, rendered the declaration preview, and invoked the durable created-not-sent print flow with native print intercepted only for safe validation. Remove all synthetic policies, terms, documents, claims, events, VIN rows, and operator draft afterwards; shared counts returned to zero.
- [x] Update legacy navigation regressions for the source-page iframe. Full validation: 363 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Klutch Knowledge Base Relocation
- [x] Move **Klutch Policy Documents** out of Document Generator and into its own standard Whip Knowledge Base page at `/kb/klutch-policy-documents` for both administrators and handlers.
- [x] Remove the redundant Document Generator Coverage subnavigation group rather than leaving an empty section. Preserve staff bookmarks and historical recent-document links: `/doc-generator?tab=klutch-policy-documents` immediately redirects to the dedicated Knowledge Base page.
- [x] Browser-validate the dedicated admin page, its visible Knowledge Base sidebar entry, the supplied Klutch workflow inside the standard Whip shell, and the legacy-link redirect. Full validation: 363 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Quiet Phone Launcher and Klutch Note Removal
- [x] Remove launcher motion from the floating Aircall quick-phone button: no hover scale, no pulsing call-state status, and no animated status dot.
- [x] Add an accessible X to the closed quick-phone launcher. Dismissing it persists for that browser via local storage; the normal Softphone page remains available and incoming/live calls still surface the required call UI.
- [x] Remove the exact `Handler note: Created is not sent to the member…` fixed note from the live supplied Klutch page and remove the matching legacy workspace guidance card so it cannot reappear through an older route.
- [x] Browser-validate that the launcher’s computed animation is `none`, its X dismisses it through a page refresh, and neither removed Klutch text appears inside the live embedded page. Full validation: 364 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Klutch Intake Order
- [x] Make **Garaging state** the first question in the Klutch policy form so state-specific limits, elections, and rules are established before the handler enters policy details.
- [x] Move the new-policy **Create policy number** action to the final policy step, after member/vehicle details and coverage elections. Renewal and correction policy IDs remain read-only and are loaded through the existing-policy flow.
- [x] Browser-validate the live embedded form after resetting test values: Garaging state is the first label, Policy number is the final label, and the final action reads Create policy number. Full validation: 365 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — Virginia Klutch Declarations: No PIP
- [x] Remove PIP from the Virginia Klutch policy form: no PIP accepted/waived election appears after Virginia is selected.
- [x] Exclude PIP entirely from Virginia server-owned policy terms, premium allocation, and generated declarations rather than showing a zero-premium or “waived” PIP row. This applies to all states with no configured Klutch PIP coverage, while retaining PIP where the selected state requires/offers it.
- [x] Browser-validate the live Virginia form and declaration: only the UM election remains in the election area, and no Personal Injury Protection row prints. Full validation: 367 passed / 1 skipped, TypeScript, production build, and diff check passed.

## October 2026 — MetroCars COI: Liability Team Only
- [x] Restore a dedicated **MetroCars COI · Liability** Knowledge Base page at `/kb/metrocars-coi`, visible only to the active Liability handlers (Jayla Bernard and Geovanni/Geovanni Cabrera) and to administrators while impersonating one of those handlers.
- [x] Keep the certificate workflow permanently fixed to **MetroCars Leasing Corp** in the dedicated view. It no longer presents the general Klutch-versus-MetroCars selection/cutoff explanation; its sole carrier note says the Liability Team workspace is fixed to MetroCars.
- [x] Preserve the MetroCars certificate fields, state rules, preview, download, VIN decode, coverage-period calculation, and certificate numbering. Admin/non-Liability contexts get an access explanation instead of certificate controls.
- [x] Browser-validate the page as Jayla Bernard: the Liability-only sidebar entry and fixed MetroCars notice showed, a synthetic Maryland COI preview rendered MetroCars Leasing Corp, and no general carrier toggle/cutoff text appeared. Full validation: 370 passed / 1 skipped, TypeScript, production build, and diff check passed.

- [x] Follow-up: retain **administrator oversight access** to the Liability-only MetroCars COI. The sidebar and route now show/work in normal Admin View as well as for authorized Liability handlers; other handler views remain excluded.

- [x] Follow-up: widen the Klutch **Policy Type** control to a full form row so **New policy**, **Renewal**, and **Correction** stay fully visible at the supported form width.
- [x] Follow-up: repair standalone **Loss of Use** pagination with a fixed 20 mm footer exclusion zone. When the first-page calculation cannot fully fit, source/reconciliation support moves to page two rather than allowing the total banner to overlap the footer; Whip letterhead remains on page one only. Browser-generated and visually reviewed a populated two-page Baltimore packet with the total cleanly above the footer.
- [x] Follow-up: make Klutch policy-number creation draft-only. A new-policy form can prepare and preview with a `DRAFT-KIC-…` reference, but no shared policy/register entry or final KIC number is allocated until the handler selects Print / Save PDF. Browser verification confirmed the shared register remained at 2 policies before and after draft preparation.
- [x] Follow-up: all Document Generator **Towing Invoice** provider outputs now show **PAID IN FULL** in the textual preview and final formatted PDF, with an on-page paid stamp and a closing payment-status line. The tab remains in Subrogation and its Preview action now retains the generated PDF for in-app review.
- [x] Follow-up: Klutch declaration UM and UIM bodily-injury rows now show **REJECTED** whenever the named-insured/operator rejection election is made. **Not included** remains limited to coverage not offered in the form, such as UMPD. Browser-validated a Georgia rejected election; both bodily-injury rows visibly rendered REJECTED without printing or issuing a policy.
- [x] Follow-up: towing invoices now identify the original **Net 30** payment terms and calculate the original due date as invoice date + 30 calendar days, while retaining **PAID IN FULL** as the document’s completed payment status. No payment-reference number is requested or generated. Browser-validated a Copart invoice dated April 1, 2026 with an original due date of May 1, 2026.
- [x] Follow-up: remove Klutch document-form preview gates. With **All forms** selected, TNC Coverage Denial, Carrier Coverage Position, Cancellation Notice, and KIC-END-002 all render preview templates rather than blocking the form. KIC-END-002 no longer asks for carrier evidence or manager approval and is no longer restricted to administrators; protected authentication and created-not-sent document audit remain. Browser-validated empty TNC Denial and endorsement previews, including the absence of manager/claim gate messages. Full validation: 376 passed / 1 skipped, TypeScript, production build, and diff check passed.
- [x] Follow-up: remove the signed-in user as the Klutch document handler default. Handler Name and Handler Title now start blank in the active workspace and retained React workspace; an untouched legacy browser draft with an old auto-filled handler is cleared and persisted on load, while names entered by a handler are marked as intentional. Browser-validated an uncached live form with both fields and its stored draft blank. Generated and visually checked a seven-page, synthetic, SAMPLE ONLY all-forms packet (two-page declarations, TNC denial, carrier coverage position, cancellation notice, and two-page KIC-END-002) without issuing any policy or creating document records. Full validation: 377 passed / 1 skipped, TypeScript, production build, and diff check passed.
- [x] Follow-up: update all active and retained Klutch forms, COI/Dec Page renderers, letter footers, and carrier contact blocks to use 424 Church Street, Suite 800, Nashville, Tennessee 37219; remove the static Klutch phone number and Bobby Taheri CEO signature. Browser-validated a synthetic draft declaration without issuing a policy; it visibly rendered the Nashville address, no phone, and no CEO signature. Regression: 78 test files passed (379 passed, 1 skipped); TypeScript, production build, and diff check passed.
- [x] Follow-up: move the owner-approved personal-auto Klutch Dec Page into production: remove the page-one TNC exclusion, replace the page-two loss-payee block with a separate Vehicle lessor block for Metrocars Leasing Corp (14670 Southlawn Lane, Rockville, MD 20850), and remove loss-payee wording. Add a sixth, two-page MetroCars Direction of Pay & Vehicle Ownership Notice with editable carrier/loss fields, selectable Total Recon Laurel/Rockville repair, total-loss, and subrogation payment instructions, plus a supporting-document checklist. Add the durable `direction_of_pay` Klutch document-audit type and apply its additive enum migration. Browser-validated a synthetic, non-issued Dec Page and Direction of Pay: selected payment/document checkboxes appeared correctly on two pages, and all PDF preview footers retained 22px of lower clearance. No policy or document record was created during validation. Full regression: 78 passed / 382 passed / 1 skipped; TypeScript, production build, and diff check passed. Drizzle generation was intentionally cancelled at an unrelated historical table-rename prompt; only the reviewed additive SQL was applied.
- [x] Follow-up: rebuild the Klutch workspace’s MetroCars Direction of Pay & Vehicle Ownership Notice from the supplied MetroCars PDF rather than the prior Klutch-styled variant. The printed two-page form is now MetroCars-only (no Klutch logo/name): claim-information grid, plain checkboxes, supplied Total Recon Laurel/Rockville and Metrocars payment destinations, exact five-part attachment checklist, supplied payment-administration disclaimer, and signature/date/printed-name/contact lines. The filler exposes all top-page claim fields and both checkbox groups. Browser-validated typed form values and checkbox interaction, then generated and visually reviewed a clean 2-page synthetic validation PDF (no clipping/overlap; no policy or document issued). Regression: 78 files passed, 382 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: add an internal electronic signer to the MetroCars Direction of Pay form. The filler now captures the authorized representative’s name, title, contact, signing date, and either a pointer/touch-drawn signature or typed-signature alternative. Printing is gated until an explicit authority attestation is checked. Page 2 renders the signature plus an accurately labeled electronic-signature certification stamp directly beneath the signature line with signer identity/title, attestation date, and a generated `MC-DOP-…` trace ID; it does not claim to be DocuSign or a third-party certificate. Changing signer data, changing signature method, redrawing, clearing, or unchecking the attestation invalidates certification until reconfirmed. Browser-validated typed and drawn paths, the print guard, and a clean 2-page synthetic PDF with readable page-two signature/certification/footer spacing. Full regression: 78 files passed, 383 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: refine the MetroCars Direction of Pay to the supplied source form’s typographic scale and measured page-two geometry. Page 1 now uses the source-scale 10pt-style body text, larger grid values, reference-matched heading/checklist density, and clean footer clearance. Page 2’s department and signature rules were aligned against raster measurements from the supplied PDF (source vs. final top signature rule: y=355–356 vs. y=356–357 at 180 dpi); entered signature/date/name/contact values print directly on their rules rather than beneath them. The required electronic-signature certification stays immediately below the signature line in otherwise blank space. A 2-page synthetic final PDF was rendered and visually reviewed; no clipping or overlap. Regression: 78 files passed, 384 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: prevent wrong-state Klutch forms/policy numbers. New and legacy local drafts now require an explicit garaging-state confirmation before the remainder of the filler, draft policy-number action, or Print / Save PDF is available. A state change revokes confirmation and clears an unissued `DRAFT-KIC-<state>-…` number; it retains ordinary claim/member inputs. A shared `KIC-<state>-…` number locks the state control and rejects a forced change, requiring a separate correction workflow for a verified record issue. Register-loaded policies treat their recorded state as confirmed. Browser-validated Maryland confirmation, cleared synthetic MD draft after change to Georgia, and issued-number state lock/rejection; test data was cleared without policy/document issuance. Regression: 78 files passed, 385 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: add an optional Handler Phone Extension field beside the Subro Demand signatory selector. The on-screen text preview and generated PDF share one contact-line builder, so a populated extension prints as `Phone: (855) 906-5949 ext. <extension> | Email: claims@drivewhip.com`; blank extensions leave the shared number cleanly formatted. Browser-generated and visually inspected a synthetic one-page demand with extension 217: the signature contact line was readable and clear of the footer. The synthetic form and temporary validation PDF were then cleared/removed; no policy or document was issued. Regression: 78 files passed, 386 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: derive the Subro Demand handler extension from the authoritative Aircall directory. Selecting a signatory now auto-fills its IVR extension (for example, Tim Chan → 028) and remains editable before the extension is printed in the contact line. Add a claim-specific email correspondence panel keyed to the full Whip/Snapsheet claim number: recipient name/email, subject, message, and a recent-entries view. “Add correspondence to claim” writes only a `created_not_sent` record; it has no Gmail/Slack/Mailroom/Mail Bot send, forward, queue, or source-marking path. Added and applied `0020_claim_correspondence.sql`; verified the production table exposes only `enum('created_not_sent')` status and browser validation left the record count at 0. Live browser validation confirmed Tim Chan auto-filled to 028 and a populated synthetic correspondence draft enabled the Add button while visibly stating it is created-not-sent; browser inputs were reloaded/cleared without saving. Full regression: 79 files passed, 390 passed / 1 skipped; TypeScript, production build, and diff check passed. `drizzle-kit generate` was intentionally cancelled at its unrelated historical call_sessions → call_history rename prompt; the reviewed additive migration was applied directly.
- [x] Follow-up: correct Subro Demand extension autofill for the production handler roster. Root cause: 14 of 16 active handler rows have no stored `aircallUserId`, so the first version only reliably resolved the two rows with IDs. Move the canonical IVR directory into `shared/handlerExtensions.ts` and add exact-name/alias fallback resolution to both `handlers.list` and the client picker. The selected handler still uses the persisted Aircall ID when present, but every known name now resolves independently of missing legacy DB metadata and before/after the handler query returns. Browser-validated Daniel Giono → 048 and non-priority Jayla Bernard → 309; synthetic browser selections were cleared. Full regression: 79 files passed, 390 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Final Klutch/Subro corrective pass: Direction of Pay now omits the personal contact field and preserves only authorized representative name, title, signing date, signature, and authority attestation; it renders a compact internal `E-signature certified · MC-DOP-…` indicator beneath the signature rule and carries no generic certificate language. The signer explicitly supports draw or typed signature. Add the editable Carrier Coverage Request Email as a non-PDF Klutch tab: Copy Email is available, Print / Save PDF is hidden, it is excluded from Print All, it creates no policy/document audit, and it avoids its own printed page. Replace the mistaken Subro claim-correspondence log with one direct Carrier / Adjuster Email field inside the demand form; it does not print, send, forward, queue, or touch Mailroom. The Subro handler selector pre-fills the shared IVR extension directory correctly (live validation: Daniel Giono → 048). Browser validated the editable email (no packet sheets), the no-contact Direction of Pay signature page, and the field/extension behavior; synthetic browser values were cleared without printing. A fresh synthetic 2-page Direction of Pay PDF was rendered and visually reviewed. Full regression: 79 files passed, 391 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: restore the missing in-product Carrier Communication Guide as its own on-screen, editable Klutch tab, separate from the Carrier Coverage Request Email. It is visible and usable even before garaging-state confirmation, contains editable conversation facts, three talk paths, and seven expandable carrier-objection responses with explicit verify/escalate actions (commercial-policy question; self-insurance proof; no collision; Period 1/2; own-carrier; Direction of Pay; coverage denial). It has a Copy guide action, is excluded from all PDF/Print All/document-audit paths, and never sends correspondence. Refine the MetroCars Direction of Pay page-two signing block: typed/drawn signature, signing date, and printed name/title sit at the signature rules; the compact E-signature certified trace indicator is positioned beside—not below—the signature-label area. Browser validation confirmed the guide displays/edits without policy-state confirmation and hides Print, while the typed synthetic DOP signature showed the name, date, title, and certification with Print available only after attestation. A fresh independent 2-page synthetic PDF was rendered and visually reviewed with no clipping, signature/date lines aligned, and footer clearance. Synthetic browser state was cleared without printing or issuing anything. Full regression: 79 files passed, 391 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: rebuild the Carrier Communication Guide from a cramped all-scripts split pane into a focused call workspace. The left 350px desktop pane now keeps conversation details collapsible and exposes one clear vertical stage/objection navigator; selecting an item updates a single larger right-side reference card plus that item’s editable wording/action checklist, with next/previous controls. The static guide uses no packet sheet, audit record, or Print / Save action. Desktop browser validation measured a 350px navigator beside an 843px readable reference pane, confirmed a Direction of Pay objection updates the active state/editor/preview, and confirmed Print is hidden with zero PDF sheets. Independent Chromium validation at 390px confirmed one-column 342px panes, no horizontal overflow, and hidden Print; the rendered mobile layout was visually checked. Added a nineteenth Klutch workspace regression to protect focus navigation, screen layout, mobile stacking, and no-PDF behavior. Full regression: 79 files passed, 392 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Final correction: rebuild the MetroCars Direction of Pay page-two signature area after the visual review. Separate the limitation paragraph and department heading with deliberate white space; move typed/drawn signature and date values above their dedicated rules; keep their labels below; put printed name/title on its own second rule; and keep the compact e-signature trace below the signature rather than overlapping a label or date. Independently rendered and visually inspected the 2-page synthetic PDF: no collisions/clipping and ample footer clearance. Also correct Subro Demand claim-email behavior: replace the internal-only Carrier / Adjuster Email field with a Claim-Specific Reply-To Email that prints in the signature contact line, falls back to the general claims inbox only when blank, and explicitly tells the recipient in the demand body, “For claim-specific correspondence about this demand, please email [claim address].” Browser-generated and visually reviewed a synthetic one-page PDF with `gb-9269-626462-884829@claimmail.example`; it showed the explicit instruction and signature line cleanly above the footer. Synthetic browser inputs and downloaded validation PDFs were cleared afterward. Full regression: 79 files passed, 392 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Final correction: rebuild the MetroCars Direction of Pay signature block into distinct reference-form lanes. The signature mark is now on its rule; a compact certification pill at that line’s right edge shows the recorded certification date/time; the representative label sits immediately below the signature rule; the date remains on its own right-hand rule; and printed name/title is on a separated lower rule. Verified in a two-page rendered PDF with no overlap or clipping. Restore `claims@drivewhip.com` in the Subro Demand signature contact and header, while an optional claim-specific email now appears only as an explicit body instruction. Browser-generated and visually inspected a synthetic PDF confirming both placements. Full validation: 79 files, 392 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: when a 6- or 12-month Klutch original term predates the issuance date, Print / Save PDF automatically plans and issues the original declaration plus every calendar-contiguous renewal needed through that date under one policy number; no second form or policy number is required. The issuance transaction is atomic/idempotent, records every term and per-term declaration audit entry, and rejects manual renewal gaps/overlaps. A confirmed state remains required before the form, draft number, or issuance action is available. Applied additive `0021_klutch_annual_renewal_packets.sql` metadata migration. Visually reviewed a synthetic four-page packet: original Aug. 1, 2025–Aug. 1, 2026 declaration followed by labeled renewal Aug. 1, 2026–Aug. 1, 2027, both sharing one policy number, with clean continuation pages and footer clearance. Live authenticated issuance was not attempted because the sandbox browser has no Klutch session. Full validation: 79 test files, 395 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: repair Klutch declaration PDF pagination from the supplied sample. A normal Declarations Page action now uses only its dedicated durable print handler; packet printing remains reserved for an explicit annual sequence. Print-status notices are non-printing, the terminal packet-only page break is limited to true multi-document packets, and duplicate direct print listeners are removed. Browser preview and an independently rendered live PDF both show exactly two declaration pages, clean page-one footer clearance, no status text, and no trailing blank/endorsement page. Full validation: 79 test files, 396 passed / 1 skipped; TypeScript, production build, and diff check passed.
- [x] Follow-up: repair Carrier Rebuttal PDF pagination. Long rebuttal body text now flows paragraph-by-paragraph through a footer-safe `H - 20` body boundary, adds a continuation page before overflow, repeats only a minimal continued-letter rule (not the full Whip header), and finishes each page with the existing letter footer. Added regression coverage requiring the safe boundary, continuation route, paragraph splitting, and final write path. Verified with a synthetic 5-page stress PDF: pages 1 and 5 showed readable body text separated cleanly from the footer rule/text and correct numbering. Full regression: 79 files passed, 397 passed / 1 skipped; TypeScript, production build, and diff check passed. The proposed evidence-centered OEM rebuttal redesign is intentionally not in production pending owner approval; a clearly marked synthetic two-page approval sample was generated at `/home/ubuntu/whip-samples/carrier-rebuttal-oct-2026/Whip_Carrier_Rebuttal_OEM_Evidence_Approval_Sample.pdf` using a line-specific evidence schedule, conditional Tesla/Toyota repair-information framing, an itemized carrier response request, and non-legal conditional state-rule language.
- [x] Rebuild Carrier Rebuttal to the supplied generator specification and reference letter: structured case identity, accepted/not-disputed liability gate, full-total reconciliation, exact disputed-line table (our/carrier estimate lines, marked exhibit, factual basis), Tesla/Toyota repair-information framing only where vehicle-specific marked support exists, conditional state-rule section only when citation plus verified text are provided, revised-payment request, Direction-of-Pay payment instruction, reservation, signature, and enclosure logic. The renderer produces footer-safe PDF pages and a US Letter DOCX with one-inch margins; the Word closing block begins together on a continuation page to prevent a stranded signature tail. Word download was added through the supported `docx` package. Add an authenticated Carrier Rebuttal source-analysis endpoint that accepts the three sources in request memory only, never writes them to object storage/history, overwrites inner and outer buffers in `finally`, and returns normalized facts/exhibit suggestions; unsupported source types also reach cleanup. AI polish remains limited to user-supplied, verified line-specific facts and rejects unsupported authority/threat language. Full regression: 79 files passed, 397 passed / 1 skipped; TypeScript, production build, and diff check passed. Generated and visually checked synthetic 2-page approval-only PDF and US Letter DOCX: `/home/ubuntu/whip-samples/carrier-rebuttal-rebuild-oct-2026/Whip_Carrier_Rebuttal_Rebuilt_Approval_Sample.pdf` and `/home/ubuntu/whip-samples/carrier-rebuttal-rebuild-oct-2026/Whip_Carrier_Rebuttal_Rebuilt_Approval_Sample.docx`.
- [x] Carrier Rebuttal visual rebuild: replace the prior bright/loose presentation with the owner-supplied reference’s A4 Whip letterhead: transparent orange Whip logo at 18×11.92 mm, compact right-aligned company contact block, restrained header rule, reference-style identity rows, and a tight six-column evidence table with gray header/total row and marked-exhibit support column. The Word renderer mirrors the same first-page header/table and uses a clean continuation without repeating the letterhead. Preserve the evidence/gate/no-retention protections from the earlier rebuild. Correct the revised-payment page-break calculation to restore 10-point prose before measuring section height, so the whole revised-payment section moves as one unit rather than leaving its last line atop page two. Direct jsPDF validation and independent DOCX-to-PDF validation both produced exactly two A4 pages with clean table/footers and no clipping. Final synthetic artifacts: `/home/ubuntu/whip-samples/carrier-rebuttal-reference-matched-oct-2026/Whip_Carrier_Rebuttal_Reference_Matched_Synthetic.pdf` and `/home/ubuntu/whip-samples/carrier-rebuttal-reference-matched-oct-2026/Whip_Carrier_Rebuttal_Reference_Matched_Synthetic.docx`. Full regression: 79 files passed, 398 passed / 1 skipped; TypeScript, production build, and diff check passed.

- [x] Tesla Carrier Rebuttal evidence-library foundation and Training navigation: added only four verified outbound Tesla collision-procedure family index citations (Model 3 2017–2023 / 2024+; Model Y 2020–2024 / 2025+) plus four non-exportable owner-manual reference metadata records; no manual PDF/text/extract/screenshot/storage key was retained. The rebuttal now requires explicit Tesla Y/M/M confirmation, vehicle-matched source selection, a marked exhibit/page, a factual basis, and handler verification per disputed line; unsupported Tesla models/years and Toyota/TIS remain blocked/pending. Claude review is server-only, exact-model `claude-sonnet-4-6`, schema-gated, team-audited, and transparently falls back to manual review when the live catalog marks Claude unsupported—no substitute model. Added the globally visible external Training > Loss of Use & DV Training link (new window). Verified source-table columns and rows, no manual file paths in project, 80 test files / 406 passed / 1 skipped, TypeScript, production build, and diff check; authenticated visual form/PDF validation remains unavailable in the sandbox browser session.

- [x] Follow-up: Carrier Rebuttal now lists authorized, exact-claim existing correspondence bodies and attachments without exposing Mailroom, source storage keys, raw body text, original URLs, or attachment bytes to the client. A handler can mark up to 12 claim sources and transiently read one as Whip estimate, carrier response, or support; handler access is limited to assigned claim material and admins can access all. Claude review now receives only approved case fields, live Tesla-link metadata, and selected claim-source descriptors; the shared audit retains opaque source IDs only. The control checks the live catalog every 60 seconds and automatically enables exact Claude Sonnet 4.6 when it becomes supported, with no substitute model. Applied additive `0023_carrier_rebuttal_claim_source_references.sql`; source audit schema has no body/text/file/url/storage/bytes/content column. Read-only resolver validated metadata isolation. Full regression: 80 files, 408 passed / 1 skipped; TypeScript, production build, and diff check passed. Authenticated in-form browser testing remains unavailable in the sandbox session.
- [x] Insurance Direct: rename standalone LOU to Insurance Direct: Loss of Use in its own DocGen group, preserving lou-calculator links. Implement the supplied completed-repair LOU/DV demand template with LOU-only, DV-only, or combined output, reconciled utilization-adjusted LOU and appraisal-based DV, exact carrier/insured/driver identity, separate VIN line, verified liability/optional authority, payment/DOP language, handler extension autofill, Preview/Download, input-only draft wiring, stale-preview/confirmation invalidation, and working Clear Form. Preserve gross Subro LOU calculation/handoff unchanged. Mobile grouped form selector fixes the rail squeeze; desktop navigation remains intact. Browser-generated synthetic $450 LOU / $3,000 DV / $3,450 combined packets were independently rendered and visually inspected (3/2/3 pages, header on page one only, no clipping); table-header rounding and footer bounds are regression-locked. Missing or older-month utilization never defaults to 100%; overrides require source/date support. Actual repair/appraisal/fleet/DOP exhibits must be attached separately; no source PDFs were copied or retained by this build and no synthetic claim was saved/sent. Validation: 82 files, 436 passed / 1 skipped; TypeScript, production build, and diff check passed. Mailroom/Mail Bot remain paused; unrelated workflows preserved.

- [x] Owner correction (Nov. 3): restore standalone LOU to its prior days × effective daily rate calculation, with a calculator-first step and explicit Use LOU in Insurance Direct Letter action carrying the same amount into the supplied letter/support schedule. Remove occupancy multiplier/override gating; keep correctly labeled monthly snapshots as source context only. Move the existing DV Calculator tab from Subrogation into Insurance Direct without changing its external portal or stable tab ID; DV is a required manually entered amount, never imported or derived from optional appraised values. Optional pre/post values must reconcile when included without changing the manual amount. Add four editable liability starters (written, verbal, Whip evidence-supported, partial/disputed); selecting alone never inserts/verifies acceptance, and unresolved placeholders block output. Preserve subro handoff, first-page-only header, footer-safe PDF layout, preview/reset/draft behavior, and all unrelated workflows. Browser tests verified 10 × $50 = $500 before letter details, unchanged transfer, $3,000 manual DV/$3,500 combined, mismatch warning without changing DV, starter/placeholder behavior, Tim Chan extension 028, all three previews/downloads, stale-preview removal, and full reset without DB saves or sending. Independently rendered fresh 3/2/3-page synthetic PDFs and checked totals and clean pagination. Full regression: 82 files, 476 passed / 1 skipped; TypeScript, build, and diff check passed. Mailroom/Mail Bot remain paused.

- [x] Active-claim LOU clarification (Nov. 3): preserve the standalone calculator, pricing/override/VIN/repair/source/draft behavior and restore its normal Loss of Use / Rental Reimbursement Request preview/download. Replace this tab's Subro handoff with Push LOU to Active-Claim Cover Letter. One shared LOU record feeds the cover-letter amount and the full standard LOU form appended after the letter, including claim/vehicle/RO, repair period, calculation/total, correctly labeled monthly utilization, source note, reconciliation and supporting basis; no substitute mini-summary. DV remains manual and the handler separately attaches the DV report, estimate/final bill, image report, DOP/ownership notice and other source exhibits. Preserve editable verified-liability starters, first-page-only letterhead, footer-safe pagination, stale-preview invalidation and unrelated Subro mini-calculator behavior. Browser-tested $500 LOU to $3,500 combined with $3,000 manual DV, independent standalone preview/download, rate-edit carrythrough, all three packet variants, clean reset and no saves/sends. Independently rendered and inspected final synthetic two-page standalone, four-page combined/LOU-only and two-page DV-only PDFs; runtime tests require matching claim/VIN/period/amount and full source-record retention. Full validation: 83 files, 486 passed / 1 skipped; TypeScript, production build and diff check passed. No database/schema/mail/automation changes; Mailroom/Mail Bot remain paused.

- [x] Nov. 3 rate sheet + DV assistance: shared/louRates.ts now supplies all 26 workbook vehicle/model-year categories and 144 published weekly rates across 11 markets to the standalone and Subro mini-calculators. Preserve not-offered cells, add Tampa, exact dates/source cells, weekly ÷ 7 daily rounding, Atlanta's already-included 7.75% tax note, safe old-label migration and stale-rate clearing without other-market substitution. Both PDF outputs print the actual published weekly rate, not rounded daily × 7. Standalone still previews/downloads its normal LOU form and pushes only to the active-claim cover letter with that full form appended; no standalone Subro push. Add contractor DV field-location guide/editable source wording and optional authenticated request-only report prefill (20 MB/30 pages), explicit match/review/apply, no preset dollar values, no inferred pre/post pair/driver/carrier/acceptance/enclosures, exact cents-to-USD conversion and clean reset. Runtime-supported GPT/Gemini fallbacks use shared LLM helper with guarded schema/provider token contracts; CarSense reads every page deterministically. Reviewed/applied additive 0024 structured team review migration; one supplied-report review retained in USD, no source PDF/raw text/storage keys. Browser verified $429/week → $61.29/day → $612.90 for ten days in both calculators, market exceptions/tax note, $2,088.25 report opinion, mismatch blocks and blank next form. Independently inspected fresh 2-page standalone and 3-page Subro synthetic PDFs with source B12 and footer clearance; desktop/mobile checked. Final release: 87 files, 944 passed / 1 skipped; TypeScript, build and diff check passed. Mailroom/Mail Bot and unrelated workflow/data remain untouched.

- [x] Nov. 4 LOU document parity: replace Subro's shorter duplicate schedule with the same full standalone LOU renderer used by active-claim LOU/DV packets. All three share body, first-form-page header, tables, wrapping, calculation, monthly snapshots, source note, reconciliation, supporting basis and footer; only global packet page numbers differ. Keep Rate basis and exact weekly/daily math; remove the printed RATE SOURCE/workbook/source-cell line while retaining internal metadata. Preserve calculator/manual DV/liability starters and separate external exhibits. Six strict runtime drawing-stream parity regressions cover normal/custom rates, unavailable reporting and long identity. Fresh browser PDFs: two-page standalone, three-page Subro and four-page active-claim packet; both LOU attachment pages pixel-identical to standalone through footer contact, excluding only page numbers. Deliver the requested correctly numbered two-page new cover-letter sample and its full packet ($612.90 LOU + $3,000 manual DV = $3,612.90). Visually inspected pages and cleared synthetic forms without saves/sends. Release: 88 files, 950 passed / 1 skipped; TypeScript, build and diff check passed. No DB/schema/mail/automation changes.

- [x] Nov. 4 Total Recon Payment Receipt + active-claim letter spacing: replace generic receipt with exact one-page overlay of the supplied Total Recon PDF; retain logo, contact, labels, rules and footer. Add full form filler, integer-cent payments/remaining-balance calculation, no-issue preview and protected, database-unique, retry-safe receipt issuance (additive migration 0025). Browser verified distinct numbers and edit/reset clearing; remove only three synthetic issuance fixtures without resetting sequence. Match active LOU/DV cover to current Subro header and 18mm body margins, preserving the identical full LOU attachment. Fresh synthetic receipt and four-page LOU/DV packet visually reviewed; desktop/mobile validated. Release checks: 91 test files, 978 passed / 1 skipped; TypeScript, production build and diff check passed. No case/source PDFs retained; Mailroom/Mail Bot and unrelated data/workflows untouched.

- [x] Nov. 4 document refinements: lighten active-claim LOU/DV cover to regular 9.5pt Helvetica/charcoal, normal identity/section/table-header text, pale table fill and thinner header divider while preserving line/paragraph spacing, header/body margins and identical full LOU attachments. Demand and Payment now flow into page-one space; keep substantive closing prose/sign-off together. Fresh sample's unused first-page body area falls from 53.9mm to 18.3mm with no footer collisions. Receipt fills now use regular 9pt charcoal; approved template/layout/all inputs untouched. New database-derived receipt numbers are 8–10 digits; immutable snapshot format markers preserve old long-format reprints/retries. Browser confirmed unique 00060001/00060002, all 15 inputs + method, balance math, Light/Dark/HC controls and reset; remove only those two synthetic registry fixtures without sequence reset. Final synthetic PDFs rendered/visually verified, no live claim sends/changes. Release: 91 files, 982 passed / 1 skipped; TypeScript, build and diff check passed. No migration or mail changes.

- [x] Nov. 5 UAD denial: add Unauthorized Driver / UAD Denial to existing Denial & Acknowledgment and direct ?tab=denial&template=uad_denial link. Preserve all eight legacy templates verbatim; all ten source placeholders fillable, company optional, multiline text, blank defaults, valid North American dates, exact Section 8/12 quotations and rights/resubmission wording. Shared text/current-draft/A4 PDF content; measured footer-safe pagination; partial previews, validated final download, screen-only verification advisory without manager gates/AI coverage inference, stale URL cleanup, input-only Save/Load/Share and UAD/global reset. Browser verified populated one-page sample, partial preview, edits/selection clearing and all ten saved-field round trip; removed only synthetic draft 330001 through protected API, leaving original draft untouched. Lossless PDF compression reduced sample to 93KB with identical rendered pixels; long-input and source-wording tests pass. Desktop/mobile checked. Release: 93 files, 1005 passed / 1 skipped; TypeScript, build and diff check passed. Work-hours call analysis/recommendations saved outside app; no live IVR routing, schema, retained source-PDF, Mailroom/Mail Bot or automation changes.

- [x] Nov. 6 receipt generation: reproduce populated PREVIEW plus disabled Generate caused by unconfirmed payment checkbox below the form (not evidence of a Mexico-specific restriction). Move still-required attestation beside Generate in one desktop/mobile action panel, explain disabled/busy/preview states and reconfirm-on-edit. Preserve authenticated server verification, all template fields, exact USD/date values and short database-unique numbers. Add secure UUID-v4 getRandomValues fallback for browsers without randomUUID, attach download links before clicking, retain retry key through PDF/Blob creation, keep issued PDF and explicit same-number re-download if automatic delivery is blocked, and normalize accented Spanish names to NFC. Eight executable React DOM tests plus five browser-helper tests protect confirmation/preview/edit/retry/blocked-download behavior. Actual isolated es-MX / America-Mexico_City Chromium test with randomUUID disabled verified real protected synthetic issuance 00150001, download, same-number re-download, normalized José, unchanged dates/amounts, edit invalidation and 390px no-overflow layout. Rendered one-page receipt visually inspected; remove only guarded synthetic row 150001 without sequence reset and clear synthetic inputs. Release: 95 files, 1018 passed / 1 skipped; TypeScript, production build and diff checks passed (initial unrelated live Aircall credential timeout passed on rerun). No receipt-template, schema, live routing, Mailroom/Mail Bot or unrelated workflow changes.

- [x] Nov. 6 Pending Closure Letter: add Contacts tab and direct ?tab=pending-closure link without changing existing forms. Eleven source fields, optional information request, source-faithful PDF/letter and editable copy-only email; partial previews, final validation, North American dates, first-page-only logo and footer-safe pagination. Reconcile/import all 51 supplied SOL records as reference only, preserving VERIFY/RECENT CHANGE/CA RULE cautions; no auto-insertion, legal-expiry calculation, closure or sending. Generic time-limit wording defaults safely. Browser/visual one-page sample and desktop/mobile checks passed; all ten entered fields round-trip through Save/Load, no PDF retained, original draft preserved and only synthetic draft 390001 removed through protected API. Clear/reset and stale Blob cleanup tested. Release: 99 files, 1097 passed / 1 skipped; TypeScript, build and diff check passed. Existing UAD remount-list test extended for additive tab. No schema, live IVR, mail/automation or source-PDF retention changes.

- [x] Nov. 9 Maryland PIP history: add MD-only “Was PIP the same throughout the rental?” and confirmed election/limited-election/waiver changes with effective date, signed date, signed-source reference/scope and verification. Missing original forms stay explicitly unconfirmed; no waiver inferred. Automatically include dated MD-PIP-HISTORY endorsements using the final policy number with original/renewal declarations. Existing issued terms and premiums remain immutable; history is audited/append-only, identical replay safe, and declaration audits retain each term ID. New annual declarations use PIP at each term start rather than applying the latest waiver retroactively. Preserve other states, approved layouts and screen-only guides/email. Synthetic mocked-API desktop/mobile browser test verified the five-page packet, confirmation reset, limited/unknown selections, cross-member clearing and long-source footer clearance; no live policy/document issued. Fresh sample PDFs visually inspected. Release: 101 files, 1,210 passed / 1 skipped; TypeScript, production build and diff check passed. No migration, signed-source PDF storage, mail or automation changes.

- [x] Nov. 9 endorsement-only refinement: replace stacked letter-style Maryland PIP endorsement with a structured Klutch policy schedule, quiet masthead, separated identity/term/change/source sections and footer-safe continuation. Normal synthetic endorsement fits one readable US Letter page; full original+renewal packet remains five pages. Final endorsement uses server-issued term boundaries containing the confirmed change, preserves original expiration, and explicitly states no term restart/extension or inferred legal waiver. Next documented change/cancellation may end that selection sooner; later renewal remains a separate term. Final rendering rejects missing confirmed issued term metadata rather than inventing dates. Synthetic browser test plus PDF text/visual inspection verifies May 15, 2026 change inside Aug. 1, 2025–Aug. 1, 2026 original term; all four declaration pages pixel-identical to prior approved sample, long-source continuation footer-safe. Added executable transaction and renderer tests for immutable dates, boundary rejection, later selection, no renewal from history, and source-bound printing. Full release: 102 files, 1,220 passed / 1 skipped; TypeScript, production build, JS syntax and diff checks passed. No live policy issued, no schema/retained-source/mail/automation changes.

- [x] Nov. 10 Klutch print spacing: move declaration/PIP mastheads down to 48px and correspondence/standard endorsement to 56px; narrow scoped side gutters and compact section/grid gaps without reducing body text size. Preserve all wording, dates, premiums, issuance/history/expiration logic, two-page declaration allocation and fixed Letter sheets; Direction of Pay stays pixel-identical. Ten synthetic before/after outputs verify exact content, normal one-page MD endorsement, five-page original/renewal/PIP packet, long-source continuation and footer clearance; individual endorsement sample extracted from final issued-term packet, with original expiration unchanged. New five-test layout regression; 103 files, 1,225 passed / 1 skipped; TypeScript, production build and diff checks passed. No live policy/document issued, schema, mail, retained-source or automation changes.

- [x] Nov. 10 MetroCars Rental Handoff: standalone tablet/phone five-step workspace with Claims/Admin sidebar link, location-scoped shop invitations/login, vehicle inventory, encrypted payloads, audited CAS autosave, retained evidence, immutable signed versions and protected file streams. Supplied packet/vehicle-notice overlays plus owner-authorized renter/cardholder e-signatures; Option B non-insured-only. Technician-specific Gmail send/profile OAuth targets renter and claim email, with safe uncertain-send handling, isolated from paused Mailroom/Mail Bot. Return autosave and re-signing, separate return PDF, Claims-only settlement/close; no card or hold transactions. Closed shop accounts cannot access/re-email unredacted signed packets; Claims retains originals. Reviewed additive migrations 0026/0027 applied; owner approvals audited, not represented as independent counsel verification. No live rentals, vehicles, locations, shop accounts, assets, packets or sender tokens created; staff/location list and technician Gmail authorization/registered callback remain launch setup. Synthetic browser checks: tablet/phone no overflow, dark mode, full agreement, Option B restriction, missing-photo block, one completion, packet locking and shop Settings privacy; no live email sent. Synthetic pickup/return PDFs visually reviewed. Release: 111 files, 1,380 passed / 1 skipped; TypeScript, build, diff and project health passed. Unrelated workflows and paused mail preserved.

- [x] Nov. 10 rental refinement: half-inch packet print frame and completed initials immediately after Initials labels, preserving all wording/fields. Refine tablet/phone UI toward supplied mockup and use owner logo/PWA icons. Resources now groups Rental Handoff, Claims Workspace and Handler Productivity; Softphone first for both roles. Manual rental-vehicle creation transactionally adds inventory; protected VIN decoding for rental/claimant vehicles, separate date/time controls preserving edited return times, retained rental-only claim estimate/photos (not analyzer storage). Audited official Rockville/Laurel locations populated; Will's invite still needs confirmed scope. Replace personal Gmail connections with shared encrypted server-only Mailgun sender/admin setup and safe uncertain-send handling; require active verified custom domain and sending/domain-read credentials. Retire obsolete rental Gmail callback without reopening Mailroom/Mail Bot. Current Mailgun login has no Add/Edit control and reveals key IDs only; no key renamed/created/revoked, no live email sent; sender remains unconfigured pending actual secret/admin access. No real rental/vehicle/shop/asset/packet records created; existing pending OAuth state preserved. Actual synthetic tablet/phone checks: no overflow, original logo, no personal Gmail/datetime-local controls, dark mode, full agreement, Option B restriction, required photos and one locked completion. Updated synthetic 11-page packet visually reviewed. Release: 114 files, 1,513 passed / 1 skipped; TypeScript, build and diff passed. Unrelated policies/claims/paused mail preserved.

- [x] Nov. 10 rental follow-up: remove artificial Option A/B/Decline spacing; initials stay beside Initials. Move routine renter/contact/vehicle/payment facts into existing cover and office-use space; corrected normal sample is nine pages (cover + eight forms), with genuine overflow/signature audit pages retained only when needed. Switch rental delivery to one admin-connected shared Gmail for all technicians, strict send/identity scopes, encrypted fixed-owner token, native-admin-bound one-time state, verified read-only From identity, race-safe disconnect and preserved uncertain-send/no-blind-retry guards; no personal fallback or Mailroom/Mail Bot changes. Step 3 now explicitly shows DL front/back camera and upload slots; both required for completion. Isolated tablet/phone browser checks verified both asset kinds, no overflow, shared Gmail admin/error controls, shop Settings privacy and one locked completion; no live records/uploads/emails/OAuth consent. Google callback remains blocked by redirect_uri_mismatch: owning OAuth project must register https://whipclaimsivr.com/api/rental-handoff/gmail/callback, then intended shared mailbox needs one admin consent. Sender tokens remain 0; old pending state preserved. Corrected nine-page sample independently text/visually checked. Final release: 114 files, 1,555 passed / 1 skipped; TypeScript, build and diff passed. No migration or unrelated workflow changes.
- [x] Nov. 10 rental dashboard/mileage completion: mandatory dedicated instrument-cluster images at pickup and return; four exterior views remain required and extras/opposite-phase images cannot substitute. Record finite measured odometers (zero supported), start new return mileage blank, pause invalid/lower-reading autosave, and calculate miles driven. Both phases now use an accessible semicircle fuel gauge with five native keyboard-accessible radios and responsive/contrast support. Runtime PDFs append phase-correct dashboard evidence with odometer/fuel/time and print pickup/return/delta without OCR or inferred alert findings. Watermarked 29-page fictional Claims-review sample includes liability-only Option A, $60 protection/$50 separate hold, 42,610→42,734=124 miles and a clearly separate manual-only private license appendix outside repo; normal email still excludes DLs. Tablet/phone browser acceptance passed evidence gates, upload kinds, fuel keyboard behavior, mileage and locked completion. Fresh full suite: 116 files, 1,627 passed / 1 skipped; TypeScript, production build and diff checks passed. Rental records/assets/packets/email logs remain zero. Shared Gmail is unconnected pending Google callback registration and one admin consent. No migration or Mailroom/Mail Bot changes; ready for auto-publishing checkpoint.
- [x] Nov. 11 rental dashboard return: persistent Back to IVR Dashboard link at the top of every rental screen, including sign-in, without signing out. Native same-tab navigation retains existing beforeunload draft protection and dashboard authorization. Desktop header and clearly labeled mobile header row, 44px target, focus/hover and existing dark palette. Browser verified same-tab exit at 1440px, 390px and 320px, visible label/no overflow/no rental writes. Four navigation regressions added; 49 rental page/return tests, TypeScript, production build and diff checks passed. Rental PDFs, evidence, Gmail and paused Mailroom/Mail Bot untouched.
- [x] Nov. 11 rental foundations: assign rental vehicle at pickup, optional plate, false PAN warning fixes, eleven dedicated phase views and protected expandable gallery, compact single-sheet evidence PDFs; consent-bound Textline engine with encrypted credentials and signed opt-out callbacks (activation pending callback/schedule); strict registered-production-origin fix for shared Gmail. Full release: 122 files, 1,758 passed / 1 skipped; TypeScript/build/diff pass, synthetic browser tests only. Separate cover-first Maryland leadership agreement draft prepared; revised legal terms not yet operational/counsel-approved. No live rental/customer send.
- [x] Nov. 11 review follow-up: separate local-only Demo rentals area with two fictional scenarios, simulated pending pickup, eleven-view phase galleries, mileage/fuel and preview/download sample PDFs; no operational records or message/payment actions. Restore original cover and four agreement pages exactly; add only a face-page Maryland amendment and separate statutory disclosure in a superseding leadership draft. Claims Textline credentials/callbacks configured, scheduler registered (first execution verification pending); Gmail Claims mailbox consent pending. Browser desktop/mobile and six new local-only regressions pass. Full release: 123 files, 1764 passed / 1 skipped; TypeScript/build/diff pass.
- [x] Nov. 12: Remove both rental demos, the Demo rentals sidebar entry, promotional review card, demo component/styles and demo-only tests at owner's request. Preserve actual rental setup/pickup/return, agreement review/initials/e-signatures, evidence, protected documents, dashboard return link, sender/reminder settings and all live records. Add three role-specific navigation regressions; browser validates admin/Claims/shop desktop plus 390px/320px mobile with zero mutations. Targeted 77/77; full suite 122 files, 1761 passed / 1 skipped; TypeScript, production build and diff checks pass. No backend, database, mail, SMS, scheduling or unrelated workflow changes.
- [x] Nov. 13: Set Morgan Ellis / Liability Claims Specialist as the designated default Klutch document handler across fresh/blank drafts, reset and register refresh; show her attribution on declarations, both endorsements, cancellation, denial, carrier correspondence and Klutch-only COI/compatibility forms. Preserve explicit edits, issued snapshots, all coverage wording, unchanged page counts and real Direction of Pay signature/authority/certification requirements (never auto-sign). Synthetic desktop/phone and all seven printable PDF layout checks passed; no live policy, document audit or delivery created. Full release: 124 files / 1,783 tests passed / 1 skipped; TypeScript, production build, HTML script syntax and diff checks passed. MetroCars-only COIs and paused Mailroom/Mail Bot unchanged.
- [x] Nov. 13: All Klutch forms visible; explicit optional packet checklist replaces silently skipped ready-only output. Declarations always include END-002 and claimant-addressed Klutch TNC denial; cancellation auto-includes when terminated; documented MD PIP history remains conditional. Missing details offer a marked DRAFT with no issuance/cancellation/document/signature records. Final state, duplicate, signature and issued-term safeguards retained. Clean local PDF downloads use Klutch filenames/metadata and no browser headers/footers; native print coordinates/restores frame and parent titles. Exact-origin/iframe bridge, delayed-auth mounting and serialized busy cleanup tested. Phone checklist has no horizontal overflow; print geometry unchanged. Actual synthetic browser PDF checks: 5-page core, 2-page standalone END-002, 6-page optional-carrier/terminated packets and 1-page draft; PDF layouts reviewed. Full suite 127 files / 1,844 passed / 1 skipped; TypeScript/build/diff passed. No live policy/customer send, schema or Mailroom/Mail Bot changes.
- [x] Nov. 13: Lock Klutch printed sign-off to shared Morgan Ellis / Liability Claims Specialist settings. Only the exact native project-owner account may explicitly save name/title changes; other admins, handlers and owner handler-preview cannot edit. Server rejects forged aliases before policy effects and validates canonical attribution again under transaction locks; preserve earlier issued snapshots, replay fingerprints and real MetroCars Direction of Pay identity/signature evidence. Additive migration 0030 creates only settings plus append-only CAS audit tables; no seeds/test writes (both remain zero). Active iframe, compatibility workspace and Klutch COI use fresh approved settings; stale drafts ignored; load errors fail closed; owner permission refreshes on preview entry/exit. Owner editor and locked controls desktop/390px browser tested with mocked writes; existing packet composition, Klutch filenames and PDF pages retained. Full release: 131 files / 1,931 passed / 1 skipped; TypeScript/build/diff pass. No live policy/customer delivery, Mailroom/Mail Bot or unrelated changes.
- [x] Nov. 16: Fix Klutch declarations/packet failure “Only an active Klutch policy can be cancelled.” Read-only diagnosis confirms reported claim's policy already cancelled with one notice/event; no customer records changed. Packet preflights current cancellation state/date, records a same-date notice instead of cancelling again, updates local status after first cancellation and restores the actual recorded status/date rather than initial terms. Server supports serialized same-date cancellation retry without reactivation/date/status/terms writes or duplicate cancellation events; fresh notice remains auditable/created-not-sent. Reject changed/invalid dates and direct notice bypass before writes, attach notice to issued term containing date, preserve canonical owner-only Morgan sign-off and genuine signature evidence. Synthetic browser reproduced old exact error, then validated repeated six-page PDFs, one-page notice, post-cancellation print-failure recovery, fresh server state, changed-date preflight and 390px mobile. Actual downloaded notice rendered and visually checked; insurer names/layout unchanged. 73 new regressions; full release 133 files / 2,004 passed / 1 skipped; TypeScript/build/script syntax/diff pass. No schema, mail/SMS, Mailroom/Mail Bot or unrelated changes.
- [x] Nov. 17: Separate Insurance Direct final repair bill/estimate upload from the DV appraisal reader; DV upload is shown only for a selected DV demand. Protected transient 20 MB/30-page repair parser supports all-page text plus supported-model scan/image extraction, explicit source-page provenance, strict conflicts and memory cleanup; no raw document/repair-review storage. Only reviewed, selected repair fields apply; existing values retained by default, claim/VIN mismatch blocked, invoice totals/dates never become DV/LOU/rates or repair dates. Missing dates remain manual and evidence/enclosure attestation resets. Actual supplied three-page final bill tested through parser and authenticated caller; correctly extracts RO/vehicle/VIN/loss date, explicit Vehicle Out and exact repair total, with unknown claim ownership and no invented drop-off/completion. DV reader now gives repair-specific guidance instead of attempting invoice-as-DV; authentic appraisals with supporting invoices retained. Add Open DV Calculator in step 2 to the supplied login URL in a protected new tab, no automatic amount import. Browser checks desktop/390px verify invoice/DV/LOU separation, review/apply, mismatch, retry/reset and preserved form when opening calculator. Full release 136 files / 2,118 passed / 1 skipped; TypeScript/build/diff passed. No live claim, source retention, mail, schema, scheduling or Mailroom/Mail Bot changes.
- [x] Nov. 17: Repair combined Klutch PDF declaration word spacing by sharing exact already-loaded iframe fonts with html2canvas's host drawing/baseline realm, with reference-counted cleanup, cancellation/error rollback and preexisting host registrations preserved. No font substitution, CSS redesign, external font fetch or live draft/signature/issuance changes. Browser reproduces old fallback-font collapse, verifies corrected five-page direct/bridge downloads and identical Arial pages; declaration pages regain approved font/spacing. Reduce only Klutch denial body/sign-off by exactly 1pt (13.3px → 11.9667px), leaving other letters/footer/logo/page geometry and wording intact. Native/browser checks confirm exact point difference, same text, one-page denial, five-page combined PDF and Klutch filename/metadata. Fresh fictional watermarked proof packet outside repo; user source untouched. Full suite 136 files / 2,127 passed / 1 skipped; TypeScript/build/script syntax/diff passed. No policy/customer/DB/mail/schema/automation or paused Mailroom/Mail Bot changes.
- [x] Nov. 17 follow-up: Reorder Insurance Direct to Start/Request DV → Prepare LOU while pending → review completed DV appraisal/create demand. Exact external calculator opens separately; opening never falsely marks a submitted request or completion. Manual request/progress inputs survive drafts; source/evidence approval does not. LOU-only skips DV and retains standalone/full attachment math and layouts. Completed-report uploader appears only in final review after report-ready action; require USD/dollar contract, matching VIN/our-claim and explicit review/apply. Pending DV blocks final demand; genuine parser failures offer explicit manual completed-source verification, not auth/mismatch/repair-file bypass. Identity/amount/source edits, reset and stale uploads invalidate approval; invoice totals never DV/LOU, no raw report/browser storage or external polling. Desktop/390px synthetic tests cover ideal request→LOU→completed report→PDF, saved progress, bypass, fallback, wrong VIN/claim, reset and protected newtab. Final combined typography/workflow suite: 137 files / 2,146 passed / 1 skipped; TypeScript/build/diff passed. Preserve owner-locked Klutch sign-off, all policy/rental/mail/scheduling data and paused Mailroom/Mail Bot. No live customer sends or source records created.
- [x] Nov. 19: Rename printed Klutch issuer to Klutch Risk Retention Group in the active logo, upper-right company/address block, policy/letter/footer references and retained declaration/COI compatibility paths. Preserve existing Klutch wordmark/green mark with new exact descriptor and genuine RGBA transparency (alpha 0–255); upload screen asset and retain self-contained PNG in PDF renderers to avoid redirected-image capture failure. Contain logo aspect ratio within existing boxes and wrap legacy issuer/NAIC sidebar instead of overflow. Keep NAIC 17966, Nashville address, email/domain, KIC policy/form IDs, premiums/coverage/exclusions, packet presets, owner-only Morgan sign-off and original e-signature data unchanged; no backend/DB or live issuance/send. Synthetic desktop/390px browser confirms header fit, locked signer, transparent logo, all five renderers and actual five-page watermarked sample PDF; declaration/denial visually reviewed. Full release: 139 files / 2,158 passed / 1 skipped; TypeScript/build/diff pass. An unrelated call-performance timeout passed on final full rerun; no test gates relaxed. Mailroom/Mail Bot remain paused.
- [x] Nov. 19: Fix Unified/MetroCars COI overlap with measured, bounded text cells and footer-safe continuation without losing policy/coverage wording. Add Coverage > ACORD 25 builder on the exact supplied blank form: Florida Uber Black (Sunbeam named insured, Klutch RRG/17966, editable actual split/CSL format), MetroCars self-insurance minima (no invented insurer/NAIC), regular Klutch state-reference minima. Preserve ACORD notices, all field-fit warnings/continuations, draft watermark, real-coverage/licensing acknowledgments, input-only save/reset and fresh owner-controlled Klutch sign-off. Never treat $250k BI + $50k PD as policy CSL or auto-certify endorsements/UM/PIP. One-page fictional ACORD examples plus two-page corrected MetroCars COI generated/visually checked outside repo; desktop/390px actual downloads passed. Rental Fleet tab read-only runtime connection uses existing encrypted Sheets credentials, fixed tab/limited metadata columns, Available-only VIN-idempotent source rows and live pre-pickup checks. Blank/unknown locations remain UNASSIGNED; staff atomically selects a location; local measured mileage/reservations/Out returns preserved. Additive migration 0031 (seven columns only) applied. Explicit admin refresh adds exactly one labeled draft-only demo, blocked from final pickup/every email; no DemoRentals restored. Synthetic source/demo browser checks passed. Full final suite 144 files / 2,259 passed / 1 skipped; TypeScript/build/diff pass. Native source activation and count verification follow deployment; no sheet writes, real certificate issuance, rental records or sends during tests. Mailroom/Mail Bot unchanged.
- [x] Nov. 19 live-acceptance follow-up: Real Google Sheets grid is 175 rows; oversized 5000-row requests are clamped to 175 in responses. Fix Fleet reader to request independently verified real grid bounds and validate only the exact A:G/M/X contracts, preserving all fail-closed privacy/identity/status/header/max-grid checks. Actual read-only source parse now succeeds: 171 populated rows, 38 usable Available (all blank locations), 133 excluded, 1 unsafe identity; no inventory/source/customer writes in diagnostic. Add five mocked actual-API/bounds regressions including full last row, wrong tab/columns/bounds and oversized-grid rejection. Targeted 37/37 and full 145 files / 2,264 passed / 1 skipped, TypeScript/build/diff pass. Corrected native-admin activation is next after republication; no COI/ACORD or unrelated behavior changed.

- [x] 2026-11-20: Restore the original-style MetroCars custom COI to one measured, readable page with independently bounded date/identity/policy/limits cells and footer-safe text; preserve it at `/kb/metrocars-coi-original` for exact native-owner review only. Make `/kb/metrocars-coi` the Liability team's locked MetroCars minimum-limit ACORD 25 workspace; gray/disable the original link for nonowners and reject direct owner-route access server-side, including other admins and handler preview. All fresh ACORD contacts default to Jasmine Lane Acosta; producer lines are contiguous in original widgets; operations carry full driver name/address without duplicate vehicle/VIN; no PIP added. New clearly fictional three one-page ACORD proofs and restored custom proof validated outside repository. Add explicit existing-POI actual-number/source-backed coverage correspondence (no policy import/issuance/renewal/cancellation), exact member/VIN/state/term validation, user-bound expiring source authorization and reviewed determination; restore actual create-number action on complete letter tabs with explicit issuance confirmation and marked missing-fact draft fallback. Keep canonical locked Morgan Ellis sign-off and existing policy/packet/cancellation logic. Actual synthetic browser PDF/navigation/access/POI tests pass desktop/mobile with no live policy/customer/rental writes or sends. Final full suite: 147 files, 2,349 tests passed / 1 skipped; TypeScript, production build, embedded JS syntax and diff checks pass. No schema migrations, source-sheet writes, Mailroom/Mail Bot or unrelated changes.

## Session 2026-12-01 — COI navigation and Klutch correspondence spacing
- [x] Group ACORD COIs, MetroCars ACORD, and Original MetroCars COI directly below Document Generator and repeat the adjacent workspace links on all three pages; label each audience clearly, use exact route highlighting, and remove nested-link/prefix collisions.
- [x] Provide distinct /kb/acord-coi with all three selectable presets; keep /kb/metrocars-coi locked to MetroCars minimums and preserve /kb/metrocars-coi-original source/server native-owner authorization. Jasmine's native admin view has every workspace; restricted links remain genuinely disabled for other roles, including handler preview and failed/stale capability.
- [x] Handle incoming Document Generator query/direct-tab changes without resetting ordinary tab selection or form inputs during background updates.
- [x] Improve only Klutch correspondence line/paragraph/header/sign-off spacing. Keep the existing denial minus-one-point size; paginate long denial/carrier/cancellation letters using real DOM/footer geometry with intact closings and no text loss. Existing-POI correspondence shares typography and retains its prior length guard. Approved declarations, PIP endorsement, standard endorsement, Direction of Pay, premiums, terms, wording, Morgan Ellis owner-only sign-off, and issuance controls remain unchanged.
- [x] Targeted COI checks 34/34; new correspondence regressions 21/21; final complete suite 149 files, 2,385 passed / 1 skipped; TypeScript, production build, and git diff --check pass using the exact restored ACORD fixture.
- [x] Isolated browser acceptance: owner, other admin, Liability and other Claims views, all presets, repeated destination changes/exact active links, locked versus unlocked workspace, original access denial, query-only deep links, 390px and 320px mobile fit; no application writes or page errors.
- [x] Native renderer PDFs: normal denial/carrier/cancellation and existing-POI each one page, long carrier three footer-safe pages, unchanged declarations and DOP each two pages. Actual in-app PDF bridge downloads denial/carrier one page each and long carrier three pages, correct Klutch draft filenames, no page errors, only intercepted expected draft calls and no live API/policy/document-record mutations. Three-page fictional review sample visually inspected outside repository.
- [x] Preserve all unrelated IVR, Claims QA, Fleet, rental and Document Generator behavior/data. Mailroom and Mail Bot remain paused/hidden indefinitely; no mail work, operational certificates/policies, customer sends, account changes or migrations.

## Session 2026-12-01 — Simplified Insurance Direct demand workflow
- [x] Replace the superseded multi-stage/request/review checklist workflow with two steps: get Carfax and complete the separate DV report through the exact calculator link; upload the completed DV report, fill only missing facts, and produce the active-claim demand. LOU-only begins directly in Step 2 without a DV upload. Remove manual Apply and redundant report/repair/evidence/DOP/liability gates; retain editable accepted-liability default, optional exception details, correct identity/chronology/money/source validation, and genuinely failed-parser manual fallback.
- [x] Automatically prefill supported claim/vehicle/carrier/driver/repair/DV facts, effective handler name/email/extension, full-prefix market aliases (RCK→Rockville, GB→Glen Burnie, ATL/GA→Atlanta, RVA→Richmond and all other approved markets), and uniquely identifiable offered model/year rates. Ask for unknown markets; preserve deliberate manual edits. Corrected reports replace unchanged prior automatic DV values, with transient source approval invalidated by identity/value/source changes.
- [x] Honor explicit Vehicle In first, otherwise labeled estimate-written date as brought-in; Vehicle Out as release. Never promote invoice date, report date, repair total, labor hours or unsupported adverse/our party roles to demand facts. Require missing repair dates, expose the convention in the form, and retain the editable Total Recon default.
- [x] Increase completed DV source capacity consistently to 50 MiB / 100 pages across UI/API/parser. Parse all text pages and sequential bounded scan batches of up to eight pages with one-page overlap, original page references, global identity/final-opinion conflict checks, cleanup and no partial report on later failure. Repair sources retain 20 MiB / 30-page limits. Preserve authenticated transient processing and structured-only review recording; no raw source retention, new database schema or storage writes.
- [x] Add subtle source/claim/vehicle/repair/rate section colors, editable collapsed completed facts, mobile-wrapped step labels, and preserved dark/high-contrast modes. Keep standard standalone LOU rates, days×rate formula, return-date exclusion, utilization context and the identical full appended LOU support form. Printed letter geometry/branding unchanged; absent optional carrier adjuster/insured omitted rather than placeholders. External DV, estimates, image reports and other exhibits remain separately attached by handlers; no automatic delivery.
- [x] Final release: 152 test files passed, 2,507 tests passed / 1 skipped; new executable workspace suite 12/12 including estimate-date fallback. TypeScript, final rebuilt production assets and git diff --check passed. Only superseded workflow assertions were replaced; unrelated medical/subro/COI/Klutch and other application tests preserved.
- [x] Actual isolated browser tests passed desktop 1440px and mobile 390px/320px, Both/DV-only/LOU-only, automatic prefill/rates/handler, changed-report/manual-value source invalidation, known/unknown/overridden/changed-prefix markets, missing release dates, mismatched VIN, full Clear Form reset, dark/high contrast and complete mobile labels, with all API calls intercepted and no real data writes. Network-disabled actual 100-page PDF smoke found the final DV opinion on page 100 and confirmed source cleanup. Actual app-generated fictional Both/DV-only/LOU-only/standalone PDFs and refreshed screenshots inspected outside repository; full Both packet preserves the two-page standard LOU support after the cover.
- [x] Preserve all unrelated IVR, Claims QA, Fleet, rental, COI and Klutch behavior/data. Mailroom/Mail Bot remain paused/hidden indefinitely; no mail operations, customer submissions/sends or account changes. Verified checkpoint and automatic publication follow these checks.

## Session 2026-12-01 — Automatic DV packet attachment and COI audience cleanup
- [x] Append the exact uploaded completed DV source automatically to both Insurance Direct preview and download, after the active-claim cover and any unchanged full standard LOU support. Preserve all source PDF pages, order, dimensions and visible content; support whole PNG/JPEG/WEBP images without stretching/cropping. Enforce 50 MiB / 100 source PDF pages, reject empty/corrupt/truncated/encrypted sources and never download a partial packet. Strip source executable actions and embedded attachments without claiming comprehensive PDF security validation.
- [x] Keep the source File only in browser memory, never in drafts/session storage/database/server file storage. Clear on invalid replacement, explicit report clear, changed identity, LOU-only switch, form reset and full unmount; preserve matching blank-identity repair prefill and genuine parser-failure manual completion. Retain existing source/value/identity correctness gates. Add busy controls, revision/unmount guards and object-URL cleanup so changed/reset inputs cannot receive stale async output. Require re-upload after refresh; other exhibits remain separately attached and no document is sent automatically.
- [x] Rename the grouped general workspace to Klutch COIs / Management/Admin Only, with an advisory audience rather than an admin access gate. Restrict this page's dropdown to Klutch Florida Uber Black and Klutch Minimum Limits; safely migrate obsolete MetroCars selections without losing editable facts or retaining old confirmations. Keep dedicated MetroCars ACORD page, locked minimum preset, labels and underlying PDF unchanged; generic compatibility builder remains intact.
- [x] Rename the retained custom workspace Native MetroCars COI / Liability Only and add red Use only as permitted. Authorize effective Liability handler IDs and non-preview native administrators; deny other handlers, forged/malformed preview headers and mismatched preview assertions. Match fresh capabilities to authenticated viewer and active preview identity. Preserve exact owner-only Klutch Morgan Ellis sign-off permissions and custom PDF renderer.
- [x] Isolated desktop and 390/320px browser checks pass for all four COI roles, labels, two Klutch options, exact navigation, dedicated locked MetroCars preset, Native access/denial, no overflow/errors and no live writes. Insurance Direct desktop/mobile, source replacement, manual edits, wrong VIN, dates, markets, reset and dark/high-contrast checks pass. Actual Both packet has 104 pages (4 existing cover/LOU + all 100 DV source pages); DV-only has 102 (2 cover + all 100). Every appended page's extracted text matches the original, and first/final appended pages were visually checked. Standalone and LOU-only outputs remain unchanged.
- [x] Final complete release: 154 test files, 2,600 tests passed / 1 skipped with the exact original ACORD fixture; helper real-PDF/image/limits/immutability/sanitization suite 35/35. Final TypeScript, production build and git diff --check pass. No schema/migrations, live customer/policy/rental/sheet writes, delivery, mail operations or unrelated feature changes. Mailroom/Mail Bot remain paused/hidden indefinitely. Verified checkpoint and exact production acceptance follow these checks.

## Session 2026-12-01 — Handler-safe ACORD defaults and confirmed MetroCars term
- [x] Lock prefilled producer/company identity, phone/fax/email, liability limits/format and covered-auto scope for Claims handlers and admin handler previews. Producer contact defaults to Jasmine Lane Acosta and remains editable. Native Admin View retains company/limit/scope editing; canonical normalization protects restored drafts, input changes and the renderer snapshot. Preview/identity transitions revoke confirmations, stale URLs and asynchronous output.
- [x] Put MetroCars member details at the top with a prominent Required panel and explicit member—not company—name/address instructions. Require named operator, member mailing address, year, make, model, valid VIN and license plate. Keep certificate holder name/address optional and editable, including correct draft missing-details messaging. Other presets retain their holder/plate validation.
- [x] Fix all MetroCars modes to shared self-insurance record S0137, blank/no revision, canonical source reference, and a gray/read-only state-based conditional self-insurance description. No carrier/NAIC, PIP, extra coverage or endorsement inference. Keep actual-source/scope/in-force/authority confirmations and explicitly entered authorized representative.
- [x] Apply owner-confirmed certificate/effective date February 1, 2026 and expiration January 31, 2027 at 12:00 a.m. across all viewers. Print midnight expiration in remarks because the ACORD date widgets are date-only. No invented timezone, today's-date substitution, rental-based term or automatic renewal/extension; update shared dates only when renewed certificate dates are confirmed.
- [x] Shorten equivalent standard remarks and omit the redundant MetroCars source line so ordinary final certificates remain one page at the unchanged original 8pt font and exact supplied template geometry. Keep full member address, vehicle/VIN/plate, state, S0137 and midnight expiration. Preserve readable continuations for genuinely long inputs and marked draft explanations.
- [x] Actual isolated browser acceptance passes native owner/other admin/Liability desktop and 390/320px phones, required-field gating, editable contact, state changes, optional holder in final and draft outputs, shared dates/record, reset and stale preview removal. Ordinary real app-generated PDFs are one page; final page visually inspected. All APIs intercepted, no real application writes or page errors. New exact-template integration checks cover all eight supported states.
- [x] Final complete release: 155 test files passed, 2,661 tests passed / 1 skipped with the original ACORD fixture; TypeScript, production build and git diff --check passed. Preserve unrelated Klutch sign-off/policy documents, COI audiences, Insurance Direct DV attachments, IVR, Claims QA, Fleet, rental and all existing data. No migrations, customer certificates, operational writes or sends. Mailroom/Mail Bot remain paused/hidden indefinitely; live Mailroom verification stays deferred. Save checkpoint with automatic publication, then verify exact production assets and rerun the isolated acceptance harness against production.

## Team-wide dashboard updates — December 1, 2026
- [x] Replace manually populated seven-day-only header recap with a protected, shared rolling 30-day feed merging shipped team-safe release notes and manual feature announcements. New updates lead for 48 hours; future/archived items stay out, expired highlights remain in the monthly recap. Keep legacy weekly API compatibility and existing daily greeting/birthday automation.
- [x] Ship 13 verified high-level release summaries covering this dashboard, MetroCars ACORD fields/dates, Insurance Direct workflow/DV attachment/capacity/repair reader, COI organization, Klutch correspondence/POI/branding/packets/sign-off/PIP history, and rental Fleet/evidence. Every summary has a date and registered affected-page link; no raw development, secrets, customer facts, unfinished mail/SMS activation or access grants.
- [x] Show the same feed on leadership and handler dashboards, with three initial recap cards and accessible View all / Show fewer controls. Refresh every minute and on focus; retain viewer-specific greetings, opt-in birthday recognition and no loading birthday-prompt flash.
- [x] Move publication controls to native Admin Settings → Team Updates, with a direct dashboard Manage updates link. New records do not overwrite daily announcements. Require a safe internal page link for new feature posts; sanitize every rendered action. API list/save/archive reject handlers and active administrator preview requests. Settings are hidden in preview.
- [x] Executable component/Settings regressions 37/37; feed/catalogue 70/70; API integration 8/8 including 20-day retention, identical role feeds, archive, safe links and authorization. Full release: 157 test files, 2,770 passed / 1 skipped; TypeScript, final production build and git diff --check passed. Existing integration tests create and clean only their own temporary fixtures.
- [x] All-API-intercepted browser acceptance passes admin/Liability/Claims desktop, 390px and 320px phones, expand/collapse, actual MetroCars/Insurance Direct destinations, Settings deep link and simulated publishing, handler Settings exclusion, and admin → handler → exit without reload. No page errors, header horizontal overflow, live API mutations or live mail operations; generated proof screenshots stay outside the repository.
- [x] Document the native release workflow in docs/TEAM_UPDATES.md: meaningful future verified published changes must include a concise dated, linked team-facing catalogue note in the same deployment; do not announce unverified/withdrawn functionality. Deployment makes those notes appear automatically; no extra schedule or chat/Git-message scraping. A matching durable project-instruction proposal has been submitted and remains pending user approval; do not claim it has applied or resubmit it.
- [x] Preserve unrelated IVR, DocGenerator, COI/Klutch policy terms/sign-off, Insurance Direct attachments, Claims QA, Fleet/rental and existing operational data. No migrations or customer delivery. Mailroom/Mail Bot remain indefinitely paused/hidden; live Mailroom verification remains deferred. Save checkpoint/automatic publication and verify exact production assets plus read-only live dashboard next.

## Claims Desk upgrade — December 1, 2026
- [x] Rename actual shell/title/meta; preserve orange Whip logo; rebuild compact WORK/TOOLS/LEARN navigation and actual SDK status; relocate retained resources without deleting routes.
- [x] Rebuild Home with scoped live metrics, exact two-query drilldowns, oldest-first table, daily inbound and weekly first-telephone business-SLA charts, right-hand real announcements and native-admin on-page management.
- [-] Intake consolidation is partial: Records return count/list parity and retained callback history/flags pass. Final live By handler shows 718 open-status records versus the 695 return cohort; strict shared return-cohort parity is not certified. No operational deadline or write changes.
- [x] Add SELECT-only canonical inbound/voicemail/SLA/backlog reporting, Eastern equal-elapsed period comparisons and first-three-day unavailability, exact time/handler/assignment drilldowns and supported aliases. Giovanni/Geovanni history is combined; D'emily/Demily remain flagged/separate. Configured MJ/Mary Joy and Carlito/Jr call attribution reconciles.
- [x] Retain Call Performance roster/trends/filters/logs/recordings/transcripts and all legacy Call Quality detail. Active legacy rate displays and QA prompts use unavailable rather than zero or answered/all-call inference; merged transcript evidence preserved. No QA regeneration.
- [x] Add persistent own Training completion/undo and actual native-admin matrix, including confirmed Giovanni alias/account completion union. Reviewed additive migrations 0032/0033 applied; no seeded completions or synthetic announcements.
- [x] Independent read-only full November 30 Eastern Aircall comparison: configured Claims scope API/local 196 total,40 inbound,21 answered,19 unanswered,10 voicemail; business21/35=60%,overall21/40=52.5%; missing0,extra0,outcome differences0;10/10 voicemail intakes linked.
- [x] Final release TypeScript, build and whitespace checks passed. Complete original-ACORD-fixture suite:178 files,3063 passed/1 skipped. Isolated browser:227 checks across6 cases;5 fully green; native-admin1440Light functional checks pass but strict safety guard flags locally intercepted, unforwarded POST /api/v2/logs; zero page errors/error reports/mail calls, no live browser writes.
- [-] External dependencies remain deferred: exact Pulse Quality/Reports URLs, Snapsheet 401/external notes, two training materials, historical backlog/note-state snapshots, inbound target and actual ringing/offer evidence. Do not mark these complete or invent substitutes.
- [x] Preserve unrelated capture/SDK/auth/DocGen/Claims QA/Fleet/rental and all operational data. Mailroom/MailBot remain indefinitely suspended/hidden; no live mail verification or ingestion performed.
- [x] Native Publish latest version deployed e91a0a4c076c805590868bc502e9b6dd7e9398b7; exact main JS and retained Klutch HTML verified. Fourteen authenticated production screenshots, numbered honest acceptance report and curated evidence ZIP are complete. Exit Handler View restores native permissions and the 695 badge without reload. This documentation-only completion follows the published checkpoint; no new application-source changes.
- [-] Live preview-only discoverability: extra Handler View controls clip Training in the 1816x872 sidebar; native Training works. Durable cross-chat project rule is still pending, not applied. Acceptance remains partial; see the delivered report.
## Claims Desk approved Pulse landing links — December 1, 2026
- [x] Owner supplied the main Claims Pulse URL for Claims Quality and Reports. Enable both Home header buttons at that exact URL, same as Claims Pulse, opening a new tab with noopener noreferrer. No invented quality/report section destinations or hashes.
- [x] Add one concise dated team-facing release note linking to Home; retain the existing 48-hour highlight/30-day recap and permissions.
- [x] Home/productivity-link regressions 33/33 and feed/catalogue/navigation regressions 83/83 pass. TypeScript, production build and git diff --check pass. Only the newest catalogue-note expectation changed beyond the header-anchor tests; existing metric/privacy coverage preserved.
- [x] Checkpoint e91ef4409c508017fd4e5a197f9e6cc8f84bfb52 published via native Publish latest version. Exact production JS and unchanged Klutch HTML verified; authenticated live DOM confirms all three exact href/target/rel anchors and the new dated note. Clean production screenshot and JSON proof saved outside the repository. No operational or mail writes by these checks. This completion is documentation-only after publication; no app source changed.
- [-] Sidebar follow-up: owner reports missing items. Asked whether to restore all non-mail entries in grouped expandable sidebar menus, expose them in Reference Hub, or restore named entries. Awaiting direction; no restoration scope assumed. Existing routes/data preserved; Mailroom/Mail Bot remain indefinitely paused and hidden.
- [-] This fixes only the user-confirmed header landing links. It does not resolve the prior release’s other partial acceptance findings, missing source evidence, Training materials, or By handler return-cohort mismatch.

## December 1, 2026 — Navigation and Reference Hub Usability (Current Review Build)
- [x] Group Klutch Policy Documents and permission-aware Certificates of insurance under Document Generator in the sidebar and its desktop/mobile navigation; retain approved renderers and separate routes.
- [x] Move IVR Setup to native-admin Settings with working `?tab=ivr` and the same protected legacy alias; no routing/account changes.
- [x] Remove Reports discovery from Reference Hub and Home; retain code/data and Claims Pulse access.
- [x] Remove the global floating Claims Workspace shortcut, retaining the workspace route and source.
- [x] Restyle the persistent floating phone and compact sidebar Softphone with violet/teal accents, true SDK status and no wiggle; keep iframe lifecycle and call controls unchanged.
- [x] Improve Reference Hub resource search/category/reset and explain where policy documents/COIs moved.
- [x] Repair Vehicle Anatomy with searchable components, keyboard/focus guidance, labeled optional diagram and image failure fallback; retained instead of hidden.
- [x] Improve Market/Policy, Coverage Reference, Glossary, Resources/Links and Rental Handoff usability with preserved source facts and approved forms.
- [x] Finish Claims Workspace note revision serialization/flush/error retention, complete task buckets and saved scene/workpad/map hydration; retain ownership and reject every preview workspace API before DB access.
- [x] Finish canonical Call Performance overview, inbound/business-hours denominators, separate outbound counts, equal-time comparisons, five teams/13-person roster, Daryl/MJ focus and exact supported record drilldowns; preserve history/recordings/transcripts and legacy Call Quality detail.
- [x] Finish read-only native-admin Analytics with truthful dated-only period filters, all-history breakdown labels, value tables/retry and accessible caller history; handler/preview UI does not mount unscoped reporting.
- [x] Fix the shared Maps loader's invalid/missing SDK, timeout, retry and teardown; keep unavailable messaging/retry above scene overlays. Stack inner Document Generator certificates so labels no longer overlap, without changing wide certificate pages or permission gates.
- [x] Final complete original-ACORD-fixture suite: 192 files, 3,263 passed / 1 skipped; TypeScript, production build and whitespace checks pass.
- [x] Final all-API-intercepted acceptance: 6 reference cases / 54 checks plus 4 operations cases / 175 checks, 10 cases / 229 checks total; desktop 1440, mobile 390/320, Light/Dark/HC and admin-preview gates, zero page errors or live operational forwarding/sends. Sixteen note/scene saves are local simulations only. Generated proofs visually inspected; user uploads not re-viewed.
- [x] Add three dated linked high-level team release notes in the same validated review build; they become live only on deployment. Prepare the exact validated build for a WebDev review checkpoint.
- [x] Prepare Reference Hub, Call Performance and Claims Workspace previews for owner review; leave production e91ef440 unchanged, with no automatic publication of this broader request.
- [x] Mailroom/Mail Bot remain indefinitely disabled/hidden; no ingestion, verification or customer sends performed.
- Limits retained: actual handler offered/ringing denominators and historical backlog/note state are unavailable; no live call/reconciliation, model, rental or customer tests in this review. Maps browser acceptance intentionally exercises failure rather than a live basemap; pointer rotation/drag logic is covered by component tests, visible rotation by browser. Unscoped legacy Performance/Analytics backend authorization is unchanged; this build adds frontend suppression, not a blanket API security rewrite. Source coverage/policy facts, approved PDF renderers, Fleet/signatures/delivery gates and operational data remain preserved. No migration, account, routing or scheduling change.

## December 1, 2026 — Six Selected Tools (Review Build After 25e8f5dd)
- [x] Owner selected Loss Intake, Pro Rata Calculator, Medical/PIP Bill Review, Liability Guide, Denied Claim Escalation and Total Recon Repairs for retention plus meaningful workflow/design improvements.
- [x] Latest placement override: the five non-calculator tools belong in Reference Hub; only Pro Rata gets a separate sidebar entry. Do not restore Claims QA or Tickets discovery. Retain current Document Generator/COI organization and prior usability improvements.
- [x] Improve all six modules with retained calculations/source facts/output formats/data/access gates and scoped usability tests. Targeted light/dark/high-contrast/mobile/keyboard checks passed; no exhaustive accessibility certification.
- [x] Final stable original-ACORD-fixture suite: 221 files, 3,868 passed / one skipped. TypeScript, production build and diff checks passed. Synthetic browser acceptance: 23/23 cases, 193 checks, all APIs intercepted; actual Pro Rata, PIP payment/exhaustion, edited medical and Carrier PDF bytes downloaded and checked.
- [x] Add six verified dated affected-page notes in this review build; save validated review checkpoint only, with no automatic publication. Production remains e91ef440.
- [x] Mailroom/Mail Bot remain indefinitely disabled, hidden and unscheduled; no live mail/source ingestion or verification.

## December 1, 2026 — Added Performance, Claude and Reference Accuracy Requirements
- [x] Investigate the observed answer rate: fixed December 1 Eastern cutoff confirms 22/57 answered (38.6%) and 35 unanswered; 30 during business hours, three before and two after. Exact prior 38/62 snapshot not reproducible. Retain actual source reasons and distinguish total duration from unknown queue wait.
- [x] Inspect historical availability: no retained evidence supports named-person over-one-hour lunch/away findings. Unknown is not zero; no blame inferred from calls/current presence. Sanitized read-only report saved outside repo.
- [x] Add Today, Week, Month, Q1–Q4, H1/H2 comparison, year selection and YTD progress with truthful partial/future/missing coverage and exact record drilldowns. Earliest retained March 31 Eastern; full-year continuity unverified.
- [x] Refresh visible/focused performance views every 30 seconds, distinguishing UI refresh from ingestion; preserve routing and Aircall iframe lifecycle.
- [x] Latest placement override: all calculators are featured in Reference Hub, including DV, LOU and Pro Rata. Pro Rata retains its separate sidebar shortcut. Include existing embedded settlement calculators with accurate direct-tab links.
- [x] Build Liability and Denied if-then matrices and explicit case-specific Claude-only advice. Production model availability is NOT claimed: the selected Claude remains unsupported in the project catalog; no other-provider fallback. Automatically eligible again only when the selected catalog model is supported.
- [x] Strengthen Medical/PIP line review tied to loss/injury/mechanism, editable lines/draft and explicit Claude benchmark/unknown handling. No licensed pricing database or Enlyte/ClaimIQ parity claim; parser page/file limits remain visible.
- [x] Repair actual PIP payment/exhaustion renderer and create/visually inspect clean fictional one-page PDFs. Integrated browser download validation remains below.
- [x] Improve Carrier Claude/exhibit grounding and exact fetched Tesla GUID sections with in-feature skill. Four Model 3/Y collision families supported; not every full manual mirrored; owner manuals are not collision procedures. Toyota TIS remains future work, selected Claude unavailable.
- [x] Audit all 51 jurisdictions and integrate 904 source records / 926 qualified fields / 222 Needs verification / 652 stricter helper facts. ALL jurisdictions remain PARTIAL, zero fully certified. Supported snapshot date only 2026-12-01; acquisition tax is not automatic TL reimbursement. Preserve private/internal rules as unverified.
- [x] Integrated release validation complete; six dated linked notes retained for eventual deployment only. Save review checkpoint only. Mailroom/Mail Bot indefinitely off; no customer sends or automatic publication.

## December 1, 2026 — Ask Claims Desk
- [x] Add accessible Ask control below the logo, explicit Claude runs, server-expanded known citations and honest unavailable-source/model states; no extra nav inventory item or floating bubble.
- [x] Ground answers in the bounded PARTIAL 2026-12-01 audit. Actual GA adapter integration tested: qualified 7% TAVT and separately qualified settlement duty, no universal TL percentage or live-law claim. Deterministic percent validation is not complete legal entailment; human review required.
- [x] Use server-authorized canonical aggregates and server-owned alias membership, never client scope/history/facts. No private caller/transcript/QA/policy rows or historical-break inference. Confirmed aliases accepted; foreign/unconfirmed/broader scope fails closed.
- [x] Clear pending/displayed answers on raw viewer/preview changes and close/reset; no persisted chat history, autonomous actions or customer sends. Focus and stale-response regressions pass.
- [x] Actual adapter/canonical alias integration and UI tests plus synthetic keyboard/mobile/preview/stale/error/citation browser acceptance passed; dated affected-page note included in the same unpublished review checkpoint. Real Claude generation remains unavailable/unexercised.

## December 2, 2026 — Final Integrated Review Validation
- [x] Root registers audited Ask and real independent Processors routers. All advice routes retain exact selected Claude catalog gate; the latest actual catalog check reports unsupported. Interrupted direct Anthropic setup was left aside, not silently treated as attached or tested.
- [x] Six dated linked team-release summaries added to this review build only. No live announcement send, publication, schema migration or customer/source mutation.
- [x] Requested dev-server restart completed; local and forwarded preview HTTP 200 verified again at 13:07 UTC.
- [x] Real Processors integration complete: 101 focused tests across eight files, separate counts/access/viewer caches and remembered selection, inline actual workflows, IDs 3/30002 and exact read-only previews; Intake reads only native admin/IDs 4/6/30003. Original source/order/personal ownership/privacy assertions preserved.
- [x] Generated-only intercepted acceptance passed 23 cases / 193 grouped checks: calculator/TR 3/36; Medical/Ask/Performance/Processors 17/139; additional desktop Liability/Denied/Carrier 3/18. Zero page errors/unknown API contracts/live operational browser writes. Only generated proofs inspected; user-uploaded screenshots not re-viewed. Mobile coverage is targeted, not every flow at every viewport.
- [x] Final stable suite passed 221 files / 3,868 tests / one existing skipped Snapsheet test; final TypeScript, build and diff checks passed. Existing chunk-size/package-manager warnings remain nonblocking. Final local/forwarded preview HTTP 200 at 13:20 UTC; no additional app edits after stable validation, only this ledger.
- [-] Deferred outside the liability restoration: standing Processors 8 a.m. Eastern Slack digest / in-place message updates remain NOT IMPLEMENTED/NOT ACTIVATED. No new schedule activated. Board updates use eight-second visible/focus polling and a 60-second Tracker source cache, not push.
- [x] Material source limits retained: November API found 21 calls missing locally, nine inbound, no matched outcome conflicts; no repair sync performed. YTD/early-year completeness, agent-offer history and proven queue waits remain unavailable. All 51 jurisdiction audits partial; Medical/PIP lacks licensed benchmark pricing; Carrier manual coverage bounded; selected Claude unavailable.

## December 2, 2026 — Customer-Sample PIP Three-Document Package (Unpublished Review)
- [x] Latest owner instruction: produce all three every time. Successful extraction/review now automatically creates the claim-wide payment letter, chronological PIP Payment Log and detailed landscape Explanation of Review; one ZIP contains exactly these three PDFs, with individual previews/downloads retained. Exhaustion notice and internal EOR are additional optional outputs, never replacements.
- [x] Payment correspondence follows the supplied structural contract with standard first-page Whip letterhead, colored logo only, grayscale body, editable addressee/delivery/payees/payment destination/review and reconsideration wording/cc, effective handler sign-off and canonical extension. Continuations retain footer-safe body space without repeating letterhead.
- [x] Preserve all service rows, printed source descriptions, modifiers/units, reference/reviewed/final allocations, provider/grand totals and complete reasons in the EOR. Log is compact, chronological, retains unfamiliar reasons verbatim and separates price adjustments, bundling, benefit-limit and coordination reductions. Retain pre-limit amounts and exact reductions; stable valid-DOS ordering, missing/invalid dates warned and retained at end. Existing rate/rule values unchanged.
- [x] Generated allocations remain drafts, not proof of payment. Explicit issued-payment confirmation changes wording only and resets on recalculation, bill-line/payment-destination changes and handler transition; no payment or delivery action. Edits/reset/unmount discard stale previews/ZIP; full package rendering is atomic and retryable.
- [x] Added source-only description extraction/editor field without inventing benchmarks, eligibility or medical advice. Existing extraction model and first-12-text/8-scan-page, six-file/50-MB limits unchanged. Claude-only advice remains gated on the selected project's model support; latest actual check unavailable, no substitute-provider advice or successful live Claude review claimed. No licensed pricing or Enlyte/ClaimIQ parity claim.
- [x] Final validation: 224 test files passed, 3,914 tests passed / one existing skipped; TypeScript, production build and git diff checks passed. Stable isolated actual-PDF browser acceptance passed desktop 1440/light, mobile 390/dark and 320/high-contrast, including exactly-three ZIP, individual downloads, all 53 synthetic service rows, edit/rebuild/issued/reset and additional exhaustion output. No page errors, unknown API contracts or live operational browser writes. Browser extraction is synthetic/intercepted; complete suite retains inherited live read-only Aircall credential test, not claimed wholly offline.
- [x] Actual generated fictional proofs verified: two-page payment letter, three-page log, eight-page detailed EOR and separate two-page exhaustion letter. PDF contents/geometry/pagination checked; only generated proofs inspected, customer originals not reopened or copied into source/tests. Outputs remain outside the repository.
- [x] Same-build dated PIP-linked team update added for eventual deployment. No Pro Rata changes pending owner's sample; DocGenerator standard letterhead callbacks and unrelated IVR/Claims QA/Fleet/rental features preserved. No schema/migration/new schedule/source-data/customer delivery changes. Mailroom/Mail Bot stay indefinitely paused/hidden; live mail verification deferred.
- [x] Save review checkpoint only, do not publish automatically. Production remains e91ef440. Final local preview HTTP 200 verified at 18:20 UTC; owner review samples are actual application PDFs.

## December 2, 2026 — Authorized Push and Personalized Claims Desk Follow-up (In Progress)
- [x] Owner explicitly authorized publication of the approved PIP three-document rebuild (3c667b7c); prior no-publish direction superseded for this release.
- [x] Published approved 3c667b7c through the native website Publish UI after exact checkpoint synchronization; deployment succeeded. Independent live HTML/asset verification at 19:18 UTC changed production to /assets/index-Cu-tzT_e.js, matching the approved build and containing the three-document PIP package. Follow-up corrections remain unpublished until integrated acceptance and a new checkpoint.
- [x] Repair real handler-specific Home metrics, graphs and pending callbacks; every metric opens its exact supporting records. Recent callback windows default 48 hours received with 24-hour option, handler/time-since filters; keep old backlog separate and four-business-hour SLA accurate.
- [x] Populate real Call Performance with handler scope and native leadership team/individual views, privacy and record drilldowns.
- [x] Keep COIs easily visible under Document Generator and Ask directly available on desktop/mobile.
- [x] Read complete supported medical demand/bills/clinical history with explicit page coverage and source evidence; separate PIP and BI Claude advisory analysis, unknowns preserved, no unsupported medical/coverage/value determinations; preserve automatic three-document PIP package.
- [x] Separate supplied 2026 Company Holidays from Planned Team Time Off; upcoming two weeks, optional full company list, no invented early-close times or 2027 dates.
- [x] Add December 7 welcomes for Tanasia Brown (Injury Specialist) and Monique Scott (Sr PD/Appraisal Specialist), own opted-in birthday greeting/team reminders, valid dates and preview-safe preferences.
- [x] Routine linked team updates remain seven days with 48-hour highlight; major updates may stay longer.
- [x] Truthful time-off unavailable state and exact supplied calendar link; public ICS returned 404, Calendar connector request was not accepted, local browser skipped. Never substitute unavailable for no absences or expose private reasons.
- [x] Mailroom/Mail Bot remain indefinitely paused/hidden; no new mail, schedule, policy/customer/payment or source-calendar mutations authorized here.
- [x] SELECT-only diagnosis repaired omitted exact MJ/Carlito aliases and current configured assignment name taking precedence over stale handler ID; no fuzzy identity merge, operational record rewrite or account relink. Real point-in-time card/record totals reconciled; private offered denominator remains unknown.
- [x] Explicit Claude medical response drafting retained with complete-review/source/stale/manual-edit guards; manual editor/local PDF remain usable on model error. All declared pages attempted within explicit limits, partial/unreadable evidence marked; source credits retained as reconciliation. Latest selected Claude unavailable: no real model success or licensed-pricing parity claimed.
- [x] Final stable validation: 236 files / 4,096 passed / one existing skipped; TypeScript/build/diff passed. Final asset /assets/index-0eJWZUmN.js. Synthetic intercepted browser 17/17 cases / 354 checks passed, zero page errors/unknown contracts/forwarded APIs. Actual fictional medical/PIP PDFs/ZIP inspected; no live providers/extraction/calendar certification. Settled Ask is opaque. Onboarding hours corrected to actual weekday9am–6pmEastern clock/holiday limitation.
- [x] Follow-up checkpoint cb2d90e5 synchronized and actually published through the native website UI. At19:59UTC production /assets/index-0eJWZUmN.js matched local6,613,612bytes exactly, SHA2561cccaedd1437097b34364edc097a22ac130d41523b8dd09acb88e6ca5854ab13. Actual authenticated native-admin Home/CallPerformance populated; Jovel Home preview showed personal counts/no leadership selector, and exiting restored native counts/selector without reload or alerts. Point-in-time sanitized evidence retained outside repository. Liability changes began only after this saved boundary.

## December 2, 2026 — Liability Resources Restoration (Separate Follow-up)
- [x] Restore easy Reference Hub discovery under Liability & recovery: Liability Guide, Traffic Laws, Negligence Rules and Denied Claim Escalation. Exact query/hash destinations work; five featured calculators and hidden QA/Tickets/mail unchanged.
- [x] Official-source research completed for existing MD/VA/FL/GA/IL/MA/PA/TX/NC/NJ scope; selected provisions, historical/roadway/applicability gaps explicit. MA/NC/NJ partial. Stale Florida pure-comparative wording must be corrected across UI/backend/matrix with filing/effective-date caveats.
- [x] Integrated searchable controlled state/topic/scenario references with dated source titles/publishers/original URLs/recorded excerpts, scope/conditions/exceptions/applicability and clipboard fallback. Ten independent negligence records verified; overall-partial MA/NC/NJ and gaps remain.111 traffic entries comprise108 verified and3 explicitly Needs verification (IL private-lot priority, NC/NJ door-opening).167 source entries; selected snapshot only, not exhaustive or live-law certification.
- [x] Preserve scene imports/edit/stale/review/copy/privacy and protected exact-Claude gate. All ten complete source contexts fit unchanged64k cap; invalid/oversized/unproved context fails closed without excerpts or substitution. Eight scenario routes/evidence remain with neutral investigation prompts, no automatic fault/denial from citations, rear impacts, dooring or mechanical failure. Original Always Do This First/options and archived fixture preserved.
- [x] Removed stale Florida blanket pure-comparative labels from guide/fault/backend/matrix and Market Directory; directory negligence/application now comes from the same snapshot, contributory glossary/MD/VA notes retain exceptions. Other policy/coverage/contacts/calculators unchanged. Dated linked team-update note ships with this release only.
- [x] Focused14files386tests passed. Stable complete original-ACORD-fixture suite241files4285passed/1existing skipped; TypeScript/build/diff passed. Added readable negligence-label regression separately43/43 after full-suite collection; production label-only refinement tested, other rules untouched. Final asset /assets/index-B0NU7rJC.js. Full suite retains inherited read-only Aircall test and own temporary DB fixtures, not wholly offline.
- [x] Bounded synthetic all-API-intercepted browser desktop1440light/mobile390dark/320HC/native-handler/preview:57passing grouped checks,3formal groups incomplete from duplicate Reference Hub selector in escalation return, no application defects/pageerrors/unknown raw contracts/forwarded APIs/operational writes observed. One initial + one targeted recheck, no third run. Generated proofs visually inspected only; raw enum display refined afterward to readable generic labels, unit tested. No actual Claude success or measured contrast certification claimed.
- [x] Separate liability checkpoint bb26587f exact-SHA synchronized and actually natively published. At20:16:47UTC production /assets/index-B0NU7rJC.js exactly matched6,956,259localbytes SHA2567f8c6578bc861a0e8da81f33ef4e02bb68c151d1e0eea5e8c98c4efa40fcb4fe. Actual authenticated read-only Hub/Traffic/Negligence/MApartial/Deniedunknown-manual/default/Hubreturn/DirectoryFL and dated linked Home team-note checks passed; nativeAdmin restored,zeroalerts,no model/copy/save/customer/operational mutations. Sanitized live evidence outside repo. This is post-publication documentation only; application code unchanged from bb26587f. Mailroom/MailBot indefinitely paused/hidden; no migrations/new schedules/customer sends/account/routing/payment/source writes. Selected Claude still unsupported; source/reference/manual decision workflows do not substitute another model.

## December 2, 2026 — Compact Home, Content Search and Scheduled Dates
- [x] Fix the three instrumented embedded Fragment aliases with a DOM-less application wrapper; retain JSX-location instrumentation and the proper keyed Intake table Fragment. Actual transform regression6/6, earlier isolated warning checks6/6, and final Intake/CallPerformance route checks clean. Reported CallPerformance warning preceded its navigation and came from Intake; no speculative CallPerformance patch.
- [x] Honor the latest Home override: one closed Filters disclosure with receipt/age/order/handler/calendar controls and reset, answered/total/missed in the first card, one closed timing/outcome breakdown, interactive keyboard chart bars and closed chart tables. Remove giant denominator/filter panels and permanent chart linklists; exact independent summary/record queries and privacy remain unchanged. Missing causal why, proven wait and lunch/away history stay unknown.
- [x] Tighten resource gutters and group Hub/Market Directory information with restrained section colors. Index all19 local resource cards using1623 static passages/23 allowlisted sources plus existing structured references; external DV is metadata-only. Deterministic AST extraction excludes runtime/private records, documents, prompts and unrelated templates. Validated legal content destinations include matching state before the hash; framework-label matches rank first. Current ten-state scope has no pure-comparative state: pure search legitimately finds Florida’s historical caveat without relabeling its modern framework.
- [x] Make traffic/negligence browsing and the manual AI form independent of Claims Workspace; optional scene import stays closed and only explicitly enabled personal access queries it. Put the selected negligence framework above traffic controls and longer cautions/sources below. Editable scenario/path/evidence/notes/checklist matrix updates locally with honest unknowns and copy fallback; eight original sourced prompts, state law facts and exact Claude gate preserved.
- [x] Authorized Calendar connector read verified six shared absences plus owner’s confirmed personal Dec23 OOO. Server-only sanitized seven-entry dated snapshot: JasmineDec23, DarylDec24, AnaDec25 timed, Jovel/BennetDec31, MJ/AnaJan1. Ana8AM–noonPhoenix is10AM–2PMEastern; actual instants localized, all-day civil dates/exclusive ends retained. Protected feed labels checkedAt/window/non-live and stale after24hours. Automatic runtime refresh NOT connected; no source-calendar events changed or personal entry copied into shared calendar. All11 supplied2026dates remain visible/past marked; Dec7 welcomes visible.
- [x] Final focused19files245tests and stable full original-ACORD-fixture suite251files4381passed/1existing skipped. TypeScript, static-index freshness, production build and diff checks pass. Initial four older metadata-only navigation assertions updated to retain exact original-route fallbacks and validated state destinations; all other Klutch checks unchanged. Full suite retains inherited read-only Aircall and own temporaryDBfixtures, not wholly offline.
- [x] Final own-context all-API-intercepted browser4/4cases116checks passed:1440light/390dark/320HC admin and390light nativehandler; exact filter/bar/record drills, dates/welcomes, glossary and state content matches, standalone law/manual matrix, directory, both warning routes. Zero pageerrors/Fragmentwarnings/unknown contracts/operational API forwarding. Generated final UI proofs inspected once; user uploads not reopened. One concurrent feed observation was intercepted synthetic data, not a real-server verification; clearly labeled outside repo.
- [x] Four concise dated linked team release notes included for deployment. Latest owner separately requested weekly MVP picks: published ONE actual native-admin Team MVP announcement8700005 forNov25–Dec1, LorraineTria/FirstParty, GiovanniCabrera/Liability, DanielGiono/Subro, explicitly provisional pendingQA. Exact saved feed/UI verified; windowDec2T22:37:21Z→Dec9T22:37:21Z. Owner-provided selections, not independently scored; detailed performance/QA rationale omitted.
- [x] Preserve all unrelated IVR/DocGen/ClaimsQA/Fleet/rental/data, approved PIP package, paused Mailroom/MailBot and inactive/unimplemented8AM processors digest. No schema/migrations/new schedules/calendar/customer/payment/account/routing writes; only the latest explicitly requested team MVP announcement was posted. Selected Claude remains unsupported; no provider/model success or substitute advice claimed. Application changes await the new checkpoint and exact publication verification; production remainsbb26587f at this validation boundary.

## December 2, 2026 — Crowned MVP Presentation (Unpublished Review)
- [x] Latest owner override: Team MVP is a special warm-gold card first in Announcements, listing only crowned team/name rows. First Party: Lorraine Tria; Liability: Giovanni Cabrera; Subro: Daniel Giano (owner's latest display spelling). No visible prior title/date/provisional/scoring paragraphs. The existing active award controls visibility and expiry; do not generate awards from performance data.
- [x] Winner-only trophy/crown Weekly MVP badge beside the Home greeting, with team label. Exact current native/preview viewer matching (not the admin's metric selector or a first-name/fuzzy match); confirmed Giovanni/Geovanni alias retained. Feed error, mismatched preview state, inactive/expired award, ambiguous matching awards and sign-out suppress the badge. Opt-in birthday greeting and scoped metrics preserved; existing feed refresh reused.
- [x] Display-only correction for the known award8700005 Daniel Giono→Daniel Giano; stored profile, source announcement message, QA records and original publication window unchanged. Native admin Edit/Remove under a closed Manage recognition disclosure; ordinary handlers/preview have no CRUD. No live announcement save/archive, profile/database/calendar/source edits or publication performed in this request. The earlier live provisional announcement remains unchanged until the reviewed release is approved.
- [x] Normal discovered targeted suite6files90tests passed; TypeScript, deterministic static-index freshness, production build and git diff checks passed. Pure helper tests placed in server discovery, no separate undiscoverable shared tests. Prior full-suite4381 evidence belongs to17beb3d3, not a new full-suite run for this narrow preview.
- [x] Final bounded synthetic browser desktop1440light29checks, nativewinner390dark13checks,320HC6checks:48checks total passed; admin→all3winner previews→nonwinner→admin without reload; exact default48h Home supporting-record/preview scope retained; original editor message verified without saving. All APIs intercepted, zero operational forwarding/writes/unknown contracts/pageerrors; one archive locally simulated only. Preexisting native browser context/two tabs preserved and all own contexts/workers closed. Final generated desktop/mobile card and header proofs inspected once; user uploads not reopened. Harness-only startup/selector/native-sidebar scope correction retained outside repo, not an app fix.
- [x] Concise dated Home-linked team note included only in this unpublished application build. No unrelated IVR/DocGenerator/ClaimsQA/Fleet/rental changes, schema/migrations or new schedules. Mailroom/MailBot remain indefinitely paused/hidden; live verification deferred and8AM processors digest inactive. User explicitly requires review before publishing; save checkpoint only.

## December 3, 2026 — Approved MVP release and Training feasibility
- [x] Owner approved the previewed MVP design. Native Manus Website Publish / Publish latest version executed without changing auto-publish; site updated confirmation received. Approved application checkpoint f0d32692 includes earlier17beb3d3 resource/Home refinements; no new application code edits in this follow-up.
- [x] At22:07:06UTC production /assets/index-C0QI4MhL.js returned HTTP200 and exactly matched local7,348,073bytes, SHA25688c96ba5c785fcf6f38b82dc62ed28dcb482539eb38db54edeb4cc1bb0302f41. Actual authenticated nativeAdmin crowned LorraineTria/GiovanniCabrera/DanielGiano card first, all3winner preview trophy headers, no preview management, exit back to Admin without reload, Florida sourced negligence rule and MarketDirectory rendered. Read-only checks passed; AdminHome restored. Initial acceptance timeouts were real production loading, not app changes; corrected harness assertion timing only. Sanitized production byte/UI evidence outside repo.
- [x] Read-only Training audit confirms3hard-coded modules,2missing material links and1Claude source. Account-only saved complete/undo is SELF-REPORTED, not observed Claude completion. No intermediate progress/quiz/score/attempt integration. Admin names derive from handler/account linking. No live completion rows inspected or changed; migration-file presence alone does not prove applied. No25module import performed.
- [x] Current official Claude docs verifiedDec3 explicitly allow published legacy chat artifact Get embed code / Allowed domains. Never repeat blanket cannot-embed claim. Actual module type/sharing/domain/login support must be checked using a representative module. Embedding or external launch alone does not communicate completion; Claude storage is not ClaimsDesk storage. Export/import controlled source with authenticated defined completion criteria is recommended for reliable progress; source copies do not automatically follow Claude updates. Existing external links retain honest self-report until integration exists.
- [x] Owner says newer Canvas resources look better and wants continued progress. Those refinements are now published, not a new KB migration. Need representative module link/export plus25link catalog before module-specific implementation. Mailroom/MailBot remain indefinitely paused/hidden, live mail verification deferred; no database migration/completion/announcement/calendar/customer/account/payment/routing/schedule mutations initiated here.

## December 3, 2026 — Home refinement, Claims Academy, Intake restoration and urgent LOU/DV (unpublished application)
- [x] Compact Home announcements to 1–2-sentence/240-character previews with accessible collapse/full source. Feature/release highlights and manual feature updates retire after exactly two company business days, respecting confirmed holidays/weekends and Eastern DST; no hidden 30-day recap. Future-only expandable company dates, clearer three-date initial time-off list/no OOO suffix, dated not-live/stale calendar disclosure retained. Dec7 welcomes for Tanasia Brown/Injury Specialist and Monique Scott/Sr PD/Appraisal Specialist rise above MVP from the preceding business day. Existing MVP recognition and active source window preserved.
- [x] Today’s Focus directly below Your tools for each actual viewer: current-assignment overdue callbacks across all history, due within the last business hour of the existing four-hour window, and known missed inbound outside-hours calls in the past24elapsedhours. Exact oldest-first record drills/counts; reporting filters never change personal priorities. Preserve Mon–Fri9–18Eastern callback SLA/no new holiday-exclusion claim. Encouragement changes at6a.m.Eastern daily, including midnight/DST/focus-wake cleanup. Final three intercepted browser cases34grouped checks passed (1440lightAdmin,390darkhandler,320HC); no pageerrors/Fragmentwarnings/API forwarding. Harness-only advancing-clock/scroll settlement corrections did not alter app scroll logic.
- [x] Integrate the supplied36ClaimsAcademy modules in manifest order:19Orientation/10Injury/4PropertyDamage/3FirstParty, own-account saved attempts/slide progress/scores/server>=70%passing/completion time, best-pass retention and native-admin actual-member matrix. Legacy3self-reported controls/history stay separate. No self-report completion for Academy. Reopening/reload starts slide1; finished is not always passed; knowledge checks are not proof of learning/certification. No automatic synchronization of future Claude artifact edits.
- [x] Authenticated exact-allowlist module hosting with scripts-only opaque iframe/CSP, exact currentWindow+nullorigin+protocol/module/schema/run checks, no same-origin privilege, parentDOM/storage/cookies denied. Sequential saves/visible failure+Retry, completion waits for final-slide/server acknowledgement, stale/foreign/wrong-origin messages rejected, preview is view-only with zero writes. Source scripts exercised for all36in backend-only preflight; actual full source pass/fail/flip/quiz/retry/navigation and desktop/mobile suites41grouped checks passed. Parent fixed All modules to clear search/track/status, matching its text; executable filtered-source navigation regression passes.57existing image assets hosted via managed storage; originals outside repo/not re-viewed. Supplied Pulse module lacks2images; explicit placeholders and source-gap note, no invented replacement. Browser proofs blank all source images and do not certify them.
- [x] Reviewed additive training migration0034applied22:37:41UTC: empty training_academy_runs table+2indexes, no legacy completion/backfill/seeds. Empty metadata-only intake_status_audit additiveDDL applied22:44:52UTC, exact typed schema registered in drizzle config. No destructive db:push or unrelated schema changes.
- [x] Restore unified Intake interactive table/mobile cards and full-action detail drawer, keyboardEnter/Space, generous separate full route/back, source/status/callback/SLA fields and exact cohort cards. NativeAdmin retains By handler; personal/preview only own canonical/current assignments and callback attempts on their intakes. Foreign/malformed/unlinked scope fails closed server-side. Existing callback source/SLA/actions/history/capture preserved; callbackAt alone never means Returned. Default open/recent rolling30elapsedday query, Closed all dates, Older retained history. Browser found mobile sticky drawer header obstructing the full-view link; fixed locally with non-scrolling header and separately scrolling detail body. Final3intercepted cases26grouped checks passed, including preview exit freshAdmin scope, actual drawer/full route, retained archive note and simulated callbackAPI/history; zero live writes/pageerrors/unknown API contracts. Only mocked callback attempts were exercised in UI.
- [x] Owner-authorized liveDB historical cleanup applied ONCE at2026-12-03T22:51:56.936Z, batch intake-historical-20261203T223647Z, fixed cutoff2026-11-03T22:36:47Z. Reviewed dryrun593open:574withoutcallback+19withcallback; exact593count fence. Atomic repeatable-read/row-lock/conditional-status+updatedAt changes and593metadata audits+1manifest.2218total preserved;724open→131open,1494closed→2087closed,0old-open remaining. Independent managedSQL verifies593audits/1manifest/0callbacktimestampchanges/0creationtimestampchanges. No deletion, fake callback, note/source/history/contact/assignment alteration. Dry-run replay returns already_applied/changed0, never recloses human-reopened rows. Initial UTC guards aborted before writes; direct connection diagnosed unstable clock-subtraction result despite identical UTC times, so dedicated connection explicitly SET SESSION time_zone='+00:00' then strictly verifies @@session.time_zone, mysql2 timezoneZ; app pool/global zone untouched. All failures roll back; adapter/service30mock tests pass.
- [x] Urgent InsuranceDirect LOU/DV five-digit member-segment blocker fixed via shared exact full-reference validator:2–3letters/4–5memberdigits/two6digit suffixes; preserve reference unchanged. Repair/DV source recognition accepts legitimate MD/five-digit references, conflict checks retained; MD is NOT guessed as a market. Initial9files371regressions passed; later extracted form test receives real helper rather than failing undefined test scope. Actual1440/390browser proof uses fictional MD-12345-111111-222222 and produces104pageBoth packet with all100DV source pages, exact identity/$1250DV preserved and invalid partial claim blocked. No real customer facts/Snapsheet/provider call. Harness mode switch assumption corrected without altering intentional LOU-switch disposal of DV attachments.
- [x] Four concise dated linked team release notes included in the application build (Home,Academy,Intake,urgentLOU/DV); not written as live DB announcements. Deterministic static resource index refreshed for changed source hashes. Final TypeScript/static-index freshness/production build/diff checks passed; build asset index-BEekiQvs.js. Complete final suite result is recorded immediately below when it finishes; earlier broad run uncovered only superseded mocks/source assertions/extracted-helper scope and concurrent release-catalog edit, reconciled without weakening privacy or dropping tests.
- [x] Preserve unrelated IVR/DocGenerator renderers/ClaimsQA/Fleet/rental and operational data, original automatic3PIPoutputs and ProRata pending owner sample. Mailroom/MailBot indefinitely paused/hidden; no live mail verification, no new schedules or8AMprocessors digest activation. SelectedClaude-only policy unchanged/no model success claimed. This application work remains UNPUBLISHED, production f0d32692 at the validation boundary; the expressly authorized593record database closure and two additive tables ARE already applied. Save validated checkpoint before delivery; do not imply the urgent code fix is live.
- [x] FINAL stable release-wide regression at23:01:32UTC:264files passed,4650tests passed/1existing skipped (4651total), with the original ACORD blank integration fixture. Includes strict Intake privacy/CRUD, legacy training/Academy, Home/Focus, urgentLOU/DV, unrelated ClaimsQA/Fleet/rental/document tests; no tests removed/skipped to hide failures. NativeAdmin-versus-personal Ask read assertion now bookmarks all native reads rather than assuming exactly one SELECT; personal/preview filter guards still asserted. Three legacy Intake fixture/source assertions reconciled and57focused tests/typecheck independently pass. Final Home/Academy/Intake browser9cases101grouped checks plus urgentdesktop/mobile form/PDF2cases passed, allAPIintercepted/no live operational forwarding. Generated proofs inspected; originals not reopened. Production stateless Python fresh-probe returned403, so no new production-byte certification is claimed; last actual authenticated f0verification remains22:07:06UTC. No new application publication performed.

## December 3, 2026 — Home bottom-space follow-up and Academy media production

- [x] Contain Home within the viewport with ordinary content scrolling; minimal shell/shrink-chain correction plus a positioned main scroller passed desktop/mobile/theme top/bottom acceptance. The original user-screenshot trigger is not proven; user-uploaded images were not reopened. Detailed December 3 validation follows below.
- [ ] Produce requested Academy screenshots and real screen walkthroughs in priority order, using current authorized sources with customer PII removed and fictional clearly labeled demos for any safe staged workflow. No real inquiry/claim/note/policy/cancellation/customer-message/board writes; no fabricated vendor UI or substituted auth pages as completed assets. Confirm names/roles without invented headshots or bios. Keep source/access limitations beside each asset.
- [x] Latest combined validated application checkpoint saved as37a2a9f0 after264files/4650passed/1existing skipped. New media workflow registered695dfda042f0,12dedicated asset sets with serialized shared-browser capture and separate safe Home-layout agent. Slack OAuth is expired/invalid; supported login attempt requests Manage→Delete/re-add in Manus. MyBrowser remains skipped; no connector/browser/device scope changed. Mailroom/MailBot remain indefinitelypaused/hidden. Latest platform deployment notice received; no new native publish action initiated in this request, exact current production-version check deferred.
### December 3, 2026 — Home actual-app acceptance and Claims Desk four-image set (23:26 UTC)

- [x] Actual local-app headless Chromium acceptance found document overflow despite a viewport-contained shell: absolute `sr-only` announcement text used body as its positioning context. Adding only `relative` to the route main scroller reduced the 1440px case document from1492px to1000px; retained prior `100dvh` fallback/overflow/shrink-chain patch, normal content/sidebar scrolling, skip focus and fixed body-child phone. This is a proven local-fixture mechanism, not proof of the original uploaded screenshot cause. No Home/CSS redesign or other approved feature change.
- [x] Eight actual-app top/bottom geometry checks passed:1440×1000light,1780×567light,390×844darkhandler,320×700high-contrast. Document dimensions equal viewport, shell/main end at viewport, Home painted content reaches the true bottom, and main remains scrollable. Evidence `/home/ubuntu/home-bottom-20261203-browser/browser-acceptance.json`; all four contexts have0unknown APIs/0pageerrors/0Fragmentwarnings/0APIforwarding. Independent `/usr/bin/chromium` launch/close only; no managed/MyBrowser/nativeCDP or existing-tab actions.
- [x] Four actual1440×1000ClaimsDesk Academy PNGs completed in `/home/ubuntu/academy-media-20261203/02-claims-desk`:Home,ReferenceHub,DocGenerator,KlutchPolicyDocs form. Current UI with fictional API fixtures, native sidebar and explicit training/click-path disclosure. Klutch uses its real Open policy documents link and preserves initial garaging-state confirmation gate; no customer facts/attestation/output. All `/api/` intercepted locally, unknown failclosed, external requests blocked. No operational writes, provider calls or user-uploaded image access. Earlier ClaimsDesk login-blocked status superseded; this harness needs no external authentication. Broader Academy media/videos remain incomplete in the checklist above.
- [x] After app acceptance, added concise2026-12-03Home-linked source release note `Home stays within the window`, describing contained background/navigation and ordinary long-content scrolling; no original-cause/deployment claim. Catalogue test covers exact before/after timing; historically dated expectations remain unchanged.
- [x] Final relevant Home/layout/navigation/Focus/phone/catalogue regression:10files/168tests passed. `pnpm check`, exact `node scripts/generate-reference-content-index.mjs --check`, `pnpm build` and `git diff --check` all passed; build index-CqmsvSLS.js, existing chunk-size/dynamic-import warnings only. Logs outside repo in `/home/ubuntu/home-bottom-20261203-browser`. No fresh whole-repository suite claim; previous4650-test checkpoint result remains historical. No publish/checkpoint/commit/database changes; Mailroom/MailBot remain indefinitely suspended under standing lines299–301.


## December 3, 2026 — Academy review, owner presenter, compact Anatomy, editable PIP and Dispatch retirement (unpublished)

- [x] Review all36learner modules through36dedicated reports and one source integrator: all36 get canonical navigation, honest first-answer quiz feedback/accessibility and one-time completion;28modules receive102exact rendered-lesson patches. Preserve original source/image provenance, policy numeric values/nine-jurisdiction scope, opaque sandbox and APIs. Twenty material versions change;16compatible keys retain credit. Prior attempts/history are not deleted or rewritten;20material-version passes require a current run.101owner-verification questions and exact before/after register retained outside repo. Presenter source remains an independent unreviewed snapshot, not silently synchronized.
- [x] Final reviewed-source learner native Chromium acceptance3cases/43grouped checks:1440lightAdmin,390darkhandler,320HCAdmin. Actual current HTML + real CSP, all images blanked, all APIs intercepted; source gates/pass/fail/one-time completion/sequential acknowledgements/retry/preview privacy/foreign-message rejection and one material module checked. Zero liveAPI forwarding/pageerrors/Fragmentwarnings; no original screenshots/images reopened. Earlier151focused tests/source-integrity/typecheck also pass.
- [x] Embed supplied presenter as real /training/presenter with only exact configuredowner in nativeview authorized server-side, including protected HTML/assets/HEAD.48supplied entries (36learner+4trainer+8ClaimsBible); strict source/origin/nonce/schema allowlist, scripts-only opaque frame, no learner progress or new publictrainer URLs/source.57existing managed asset hashes match; source images not viewed. Initial5browsercases/35checks and105focused tests pass; public build has zero private trainer text hits. Parent found5minuteexpiry/focus-refetch would interrupt a presentation; bounded same-grant renewal follow-up is running before final checkpoint. No trainer-only details broadcast in public feed.
- [x] VehicleAnatomy compact500pxmax car+component labels beside guidance on desktop, stackedmobile; all15parts/search/filter/reset/hotspots/keyboard/Escape preserved.16focused tests, type/build/diff pass;4actual-app cases1440/1024/390dark/320HC pass with zerohorizontaloverflow/errors/APIforwarding. Generated desktop proof inspected, no asset replacement or policy changes.
- [x] PIPPreparedby nameANDtitle are editable for workinghandler/admin/preview; confirmed effective defaults only, manual overrides survive model/profile refetch/regeneration/Clear, explicit current-handler reset. Shared sanitized/wrapped attribution reaches automatic3PDFs and optionalexhaustion/internalEOR, edits invalidate stale previews/ZIPs and account transitions clear foreign packet.15files141tests+typecheck and3actual-app cases390darkhandler/320HCAdmin/1440preview pass. Fictional actual paymentletter/log/EOR/ZIP generated; no rates/clinical/coverage/advice/issuedpayment/sharedKlutchMorgan changes. Generated editable mobile proof inspected.
- [x] Retireunused /loss-intake Dispatch+Processors discovery, hooks/polling, both featuretRPC namespaces, HTTP/OAuth/sync/event/publish/QA/Tracker service entrypoints before source/DB work. Keepstoredhistory/schema and unreachable legacy domainregressions; no records deleted. Preserveordinary /intake, IVRcapture/routing/callbacks and fourEasternbusiness-hourSLA/currentHome metrics, sharedSlack/Aircall/RemoteOps and unrelated integrations.29targeted files405tests, ordinaryIntake22, unmockedretirement76, plus actual-app desktop/mobile retiredroute/Hub/ordinaryIntake smoke pass. No closure replay or mail activation.
- [x] Parent additionally paused ONLYexisting owner Heartbeat HiaPKaC6nsQvnsvzB6Trgq, loss-intake-sync /api/scheduled/loss-intake-sync at2026-12-04T00:43Z (Dec3local), pursuant unusedfeature removal. Verified enabled true→false,6jobdefinitions retained andother5scheduledefinitions/enabledstates unchanged. No new callback/deployment needed to stop the already-deployed job; app no-op remains unpublished. Native/end-user schedule inventory not certified. Receipt outside repo; no customer/source/database mutation.
- [x] Publicsource releasecatalogue adds4concisedatedlinked notes forPIP/Anatomy/Academy/Dispatch, corrects oldHubresource list, no privatepresenter note. RemovedDispatch static-index allowlist entry and regeneratedmetadata;19currentHubresources. Initialcombinedsuite269files had4758passed/2supersededHubcountassertionsfailed/1existingskip. UpdatedONLY20→19total and4→3Workspaces with explicitnoDispatch-link assertions; focused4files34pass. Finalstablefullsuite follows afterpresenterrenewal; do not count initialrunasallgreen.
- [x] Refreshedactual4ClaimsDesk screenshots afterfinalresource changes;4screens+8Homegeometry checks pass.5acceptedredactedSnapsheetfinals unchanged;1realblankUberPNG,4genuinefictionalnarratedMP4s(Klutch156.76s,FirstParty238.04s,Injury232.04s,PD237.92s) and3confirmedpeoplecardscomplete. Videoshavecaptions/scripts, allAPIintercepted/noliveactions;Klutchgenuine6pagePDFincludingcancellation. InjuryheadlessPDFiframedarknottypographyproof; externalSnapsheet/CCC/boardsnotrolefootage. Gaps:Pulse2images,Lyftform403,TNCfieldimage,3boards,andTNCinquiry/claimnotevideos. DelayedMyBrowsercheck00:46UTCstillsingle25stimeout—notauthfailure; nofurtherretries/loginrequests. MasterREADME/allowlistZIPexclude403/raw/privatecaptures/authHTML/signedURLs/scripts/logs.
- [x] Presenter renewal and final stable verification complete; final delivery follows the managed unpublished checkpoint save, with exact accepted media counts and explicit blockers. Do not publish automatically.
- [x] No new applicationpublication, schema/migrations/completionseeds/customer delivery/payment/account/routing changes. Mailroom/MailBot remain indefinitelypaused/hidden, live verification deferred;8AMprocessorsdigestinactive/unimplemented; selectedClaude-only/no substitute unchanged. Prior593recordclosure not repeated.

### Final combined acceptance — December 4 01:05 UTC / December 3 local

- [x] Presenter follow-up preserves the same capability/path/nonce/frame/module/slide/fullscreen through rolling five-minute exact-owner/session/origin/native-view reauthorization, immutable two-hour maximum, no expired revival or issue fallback. Presenter-page-only finite UI timeout; no background catalog renewal or server scheduler. Denial/error/preview/account/origin/expiry/unmount remove frame/fullscreen and cancel stale responses/timers. Process-local grant restart/eviction/non-sticky routing and suspended-tab expiry fail closed and require recheck; no production-auth/CDN certification.
- [x] Parent additionally corrected active Present→Fullscreen and repeated Present so neither reopens the hub or resets the current slide; rehearsal still starts presentation. Two new exact regressions bring dedicated presenter focused coverage to30passing tests. Final production-built actual-app/private-hub browser2cases/5grouped checks pass: actual slide2 remains through real fullscreen, repeated Present, three renewals/12simulatedminutes and focus/reconnect; denial and hung-expiry/late-success teardown pass. All images blanked, every request intercepted, zero liveAPI forwarding/learnerwrites/pageerrors/unknown APIs; no screenshots or original images opened.
- [x] FINAL unchanged complete suite:269files passed,4778tests passed/1existing skipped (4779total), original ACORD integration fixture, completed01:05:35UTC. Preceding concurrent-build full run had one existing Intake Space-key focus-return timing failure; unchanged isolated Intake22/22 and unchanged complete rerun pass. No Intake source/test assertions altered, tests removed or skips added. Two initial obsolete Hub counts are the only superseded expectations corrected by parent. Full suite retains inherited read-only Aircall credential check and own temporary database fixtures, not wholly offline.
- [x] Final TypeScript,36module deterministic source integrity,19resource static-index freshness,production build anddiff whitespace pass. Production asset index-DVePZIyY.js; existing chunk warnings only. Public HTML/JS/CSS scan10files finds zero hits for three verified trainer-only source phrases and no copied private hub HTML. Local previewHTTP200. No new production version claim.
- [x] Final allowlisted media/archive/hash checks pass:10PNG/4MP4/3confirmedpeople. Media ZIP52350502bytes; review ZIP197513bytes with36reports/mainreport/exactchanges/101-row editable question register. Already-supplied Pulse URL explicitly answered in CSV and clarified in report; not101provenerrors/whollyunansweredrequests. ZIPs exclude raw/private/auth/signedURLs/sourceHTML/capture scripts/logs/403captures. Existing actual fictional three-PIP-PDF sample ZIP integrity passes. Save managed review checkpoint only; no automatic publication or further external-source retries.

## December 3, 2026 — Explain the complete Whip insurance and rental model in Academy

- [x] Check existing rendered Academy teaching and verified generic sources for Whip/rideshare fleet, MetroCars ownership/self-insurance, historical/current agreements/new risk controls, Drivewhip Terms of Service, retired Assurant, Klutch RRG, COIs and payer/recovery coordination. Latest owner confirms MetroCars owns vehicles and Assurant is retired; no invented retirement date, contract chronology, legal subsidiary hierarchy or coverage conclusions. Interpret spoken WIP/CLIs as Whip/COIs unless source establishes otherwise.
- [x] Improve the existing Orientation coverage lesson as one coherent explanation with a fictional worked example and knowledge checks; keep all36moduleIDs/source originals/35unrelated lesson versions, existing numeric policy values and learner security/progress history intact. New material version only for the expanded lesson in this first phase; the separately approved practical-source phase below then changes28applicable lessons. Owner presenter remains a separate snapshot.
- [x] Add concise dated linked Academy team update, run focused/full/source-integrity/type/build and image-blanked intercepted browser acceptance; final managed unpublished checkpoint is the immediate next action after this ledger save. Report exact historical/source gaps without passing placeholder policy/terms text as verified content. No separate KB migration, account/customer/source/database/policy/schedule/mail changes; Mailroom/MailBot indefinitely paused.

### December 3 — Practical field sources and Klutch walkthrough follow-up

- [x] Review all36rendered lessons for practical source-location/preferred-source/verification teaching, changing only applicable lessons. Member number and mailing address: Drive Plus preferred; ChargeOver secondary. Cross-check the executed member agreement in Drive Plus and proof of insurance; do not infer historical coverage or rental dates from a current profile. Keep conceptual/people lessons free of irrelevant generic instructions.
- [x] Add the targeted source instructions through one sequential controlled integration after the insurance-model lesson is stable, preserving the36IDs/original sources/first-answer scoring/prior history and private presenter separation. Show VIN entry, Decode and YMM verification; decoding alone does not establish rental association, ownership or coverage.
- [x] Produce an updated genuine2–3minute Klutch screen walkthrough with the source directions and VIN entry/decode. Owner permits real Mauricio Hernandez input and anyVIN; fresh03:35UTC MyBrowserOFFLINE and read-only source connection inspection found no reachable DrivePlus/ChargeOver source. Parent disclosed the allowed fictional actual-app fallback; do not invent Mauricio facts or fake vendor UI, and do not claim a real profile capture. No real policy issuance or customer delivery.

### Final model/source release acceptance — December 4, 2026 04:07 UTC / December 3 local

- [x] Seven topic researchers and one model integrator expand existing o-coverage from10to35slides and2to10questions; retain36IDs/order/metadata, original numeric facts and source originals. Two exact model review changes bring the prior review register to29modules/104changes. Full learner text/source register and missing approved instruments are in the external insurance report. No invented legal hierarchy, Assurant retirement/adoption dates or issued-policy/physical-damage/authorization conclusions.
- [x] Thirty-six dedicated practical-source audits and one sequential controlled integrator apply28module additions/34groups/43nativeblocks; seven unrelated modules remain exact and the expanded insurance content is preserved. Final catalogue31material/5compatible,518blocks/330slides/60questions. f-klutch8to9slides explicitly teaches native full17VIN entry/adjacent Decode, verified NHTSA YMM/manual fallback and separate source/coverage checks. DrivePlus preferred/ChargeOver secondary, executed agreement plus proof consistency; claimant/payee/medical inputs retain their own evidence, not member-profile substitution. All original blocks/quizzes/numerics/authority/unselected records and historical attempts remain intact; changed content requires a current-version run. No seeds, DB history rewrites or form/policy logic changes.
- [x] Browser diagnosis separates unchanged450ms translateX entrance from persistent layout. Initial harness incorrectly measured that transient and expected disabled quiz controls; corrected measurement waits for actual animation finish and verifies native data-done by a real second-answer click. Genuine320px/268pxiframe overflow on insurance slide16 fixed ONLY by o-coverage rendering rules: inherited overflow-wrap:anywhere and section-banner min-width:0, no hidden/clipped document overflow. Immutable baseline is NOT rewritten: exact override removal proves old coverage rendered/shell hashes, plus exact content/quizzes/unselected records/version. All other lesson shells remain byte-preserved. Coverage content version1ce1d90139b9550e3bde6c0a5a608167f4e37ee2993ce131f4c90dcf02e5d670 unchanged; final renderedSHA dd218a8148c20c6bf05404cc59518dbf720ec5e6bab2f2a916884efde9460f03.
- [x] FINAL actual-current-source browser3cases/51grouped checks PASS:1440lightnativeAdmin,390darknativehandler,320HCnativeAdmin. All35insurance slides desktop/narrow and all9Klutch slides inall3cases,97settled slide-width measurements with zero document overflow; actual native gates/10question9of10intentionalfirst-wrong score/sequentialsave/one-time completion/current-window/null-origin/CSP/foreign-message rejection/admin-preview no mutations/exit restoration pass. All APIs intercepted, images blanked before fetch; zero APIforwarding/unknown contracts/pageerrors/Fragmentwarnings. Three generated desktop/mobile proofs inspected once; user uploads/private images not reopened. Tables retain native contained horizontal scrolling.
- [x] Updated genuine narrated actual-app Klutch video176.80seconds/2:56.8,H264AAC25fps1440x910, external SRT/VTT and script/provenance, actual6page fictional packet including lease-terminated cancellation. Full publicexample VIN5YJSA1E62NF016329 typed/Decodeclicked; one real officialNHTSAread-onlyGET returned2022TeslaModelS/Error0 then exact factual response replayed to unchanged native handler during recording, explicitly disclosed. No live-provider-during-recording or Mauricio/private-profile claim.45APIrequests locally intercepted/0forwarded/0unknown/pageerrors; no real policy persisted/issued/sent. Generic synthetic narrator; ending clearly labeled localPDF.js review of genuine app export. Original media/review ZIPs not overwritten; clean new package excludes raw captures/research/productionlogs/scripts/auth/signedURLs/sourceHTML.
- [x] Same-build public release note release-academy-model-input-sources-20261203 at2026-12-04T03:57Z links/training, concise source-priority/VIN summary; no private presenter detail or live announcement database post.17release-note tests pass; final focused4files66tests pass, following integrator9files165tests.
- [x] FINAL complete original-ACORD-fixture suite271files/4821passed/1existing skipped (4822total),04:06:39UTC. Final TypeScript,36module deterministic source check,static-reference-index freshness,production build anddiff whitespace PASS04:07:22UTC; localpreviewHTTP200,assetindex-DVePZIyY.js (learner content/release feed served by backend). Existing package/chunk/dynamic-import/sourcemap warnings only. Full suite includes inherited read-onlyAircall credential check and own temporary DBfixtures, not wholly offline. No new skip/test deletion or unrelated assertion weakening.
- [x] Save review checkpoint only; do not automatically publish. No new schema/migrations/customer delivery/payment/account/routing/calendar/source/board/schedule operations, no593closure replay or unrelated IVR/DocGenerator/COI/Klutch/ClaimsQA/Fleet/rental/approved3PIP changes. Mailroom/MailBot stay indefinitely paused/hidden/liveverificationdeferred;8AMprocessorsdigestinactive/unimplemented; exact selectedClaude/no substitute unchanged. Final delivery README clearly separates model-stage counts/hashes from final source/wrapping phase, preserves flagged source conflicts/gaps and labels all fictional media.

## Academy practical corrections and one-lesson read/listen pilot — December 3 local / December 4, 2026 UTC

- [x] Owner rejects prior First Party/Injury/PD Run your desk videos as incorrect, mixed-purpose training. Withdraw all three in the external media README/current manifest; retain historical files/ZIP unchanged, do not redistribute as approved training. Claims Desk tools/document creation, Snapsheet claim handling and Smartsheet boards must be separate walkthroughs. All Document Generator documents are used for claims.
- [x] Quote only reported per-job lane figures for rejected videos: First Party job695dfda042f0_a9 ~556.93credits, Injury a10 ~452.88credits, PD a11 ~409.53credits. These are not a verified account-billing total; billing/credit review belongs at https://help.manus.im. External role-video-withdrawal.md records exact tool quotes.
- [x] Freeze four-lesson insertion-only correction: o-systems/o-driveplus/i-snapsheet/f-klutch,10text leaves; same28modules/34groups/43blocks, all counts and original95sourcefiles/baseline/reviewpatches/fingerprints/anchors/selectedoriginalblocks/quizzes/unselectedbytes/history preserved. Established positive DrivePlus source paths, ClaimsDesk/Snapsheet/Smartsheet distinction, native VIN/Decode and verified manual fallback, address reconciliation with member not owner, Lease terminated only when no longer renting/off if still renting. Exactly four actual content versions changed; other32 unchanged. Focused11files260tests,TypeScript,36sourcecheck,diffcheck passed. Newdated/training note included; no live announcement database write.
- [x] Revised Klutch-only external video169.52sec,1160x668,H264/AAC25fps+selectableEnglishcaptions; direct practical narration without irrelevant name/repeated fake disclaimers/owner-address gate. Genuine chronological raw app actions/native packet download and exact6pagePDF review retained. Source VIN response replay/localPDF.js truth kept in short provenance, not falsely claimed live DrivePlus. Agent full decode exit0; parent ffprobe confirms streams/duration. Clean six-file newZIP /home/ubuntu/Klutch_Walkthrough_Revised_2026-12-03.zip verified bytes/hash/allowlist; no rejectedroleclips/raw/private captures. OldZIPs not replaced.
- [x] User repeatedly confirms MyBrowserreconnected/DrivePlusopen; fresh05:42 and05:46UTCview still25sectransporttimeouts, consoleunsupported, not evidence of sign-in failure. No liveDrivePlusnavigationcaptured/no inventedvendorUI/repeatloginrequest. SeparateactualDrivePlusvideo remains pending.
- [x] Pre-pilot four-lesson browser check caught harness mistake: initial #col.inner_text excludes hidden later slides, causing false Lease terminated phrase failure. Change content-only assertion to text_content; actual native walk remains settled/current-visible. Prior pass evidence: o-systems/o-driveplus/i-snapsheet1440+390 fullnativegates/sequentialsave/idempotency; genuine320HC o-systems slide4 document272vsiframe268 from minimumtoolcardwidth remains unresolved outsidepilot. Do not report allthreecasespassed.
- [ ] Latest user override05:47:55UTC: create ONE read/listen lesson and wait for approval before applying to all. Parent selected f-klutch/KlutchPolicyDocuments. Implement paced Read/Listen pilot only, optional browserreadaloud/no36paidvoiceovers, pausehidden/inactive/explicitresume, keepknowledgechecks/activities/readaccessibility. Other35 must retain existing behavior; no general rollout until explicitownerapproval. No invasive monitoring or proof-of-attention claim.
- [ ] Parent to validate pilot actual browser desktop/mobile/dark/HC, focused/full release checks, save UNPUBLISHED review checkpoint and deliver onepilot preview for approval. Do not auto-publish. Standing Mailroom/MailBot indefinitelyoff/liveverificationdeferred; no unrelatedIVR/DocGenerator/ClaimsQA/Fleet/rental/data/schedule operations or593closure replay.

### One-pilot acceptance — December 4, 2026 06:07 UTC

- [x] Implement/freeze only f-klutch (Creating the Klutch packet),9sections/2nativefirst-answerquestions. Shared delivery helper enables ONLY this ID; allother35authenticatedresponses byteidentical, static36snapshots/catalogue/baseline/presenter unchanged bypilot. Earlierfourlessoncopycorrections preserved. Read/optional browserListen,180words/min+8secfloor/newlyrevealedtext,explicitstart/confirm,noautoadvance,existingquiz/flip/answeractivities,sequentialforwardguard/backtracking/finalconfirmation. Activehostfocus/visibility/viewport/2.5seclease,pauseoffscreen/away,explicitresume,60seccontinuecheckpoint,nosuspendedclockcatchup. ExactparentWindow/origin/modulehostsignals,cleanup/stalecallbackspeech/timers and existingopaquesandbox/CSP/attemptsavequeue preserved. No webcam/microphone/paidAPI/generation/telemetry/schema or proctoring/attentioncertification claim. Voices remain optional/browser-dependent, automated speech mocked, failure/nospeech nevercompletes and offers pacedRead.
- [x] Focused7files85tests/12new pass; actual Chromium3of3cases1440light/390dark/320HC,all9sections/bothintentionallyfirstwronganswers/sequentialsyntheticsave/onefailedknowledgecheck/guard/pause/return/Listenerror/replay/nonpilotoriginal pass. AllAPIsintercepted/originalimagesblanked/zeroforwarding/pageerrors/customerwrites. Generated normaldesktop/mobileproofsinspected once. No broad35rollout. Preexistingo-systemsnarrowtooloverflow staysoutsidepilot; fourlessonprepilotbrowserreportremainspartial,nofalseallcasespass.
- [x] FINAL fulloriginalACORDfixturesuite274files4838passed/1existingskipped,06:06:26UTC. Final TypeScript,36sourcedeterministiccheck,referenceindexfreshness,productionbuild,diffwhitespace pass06:07:13UTC;previewHTTP200. Existingchunk/packagewarnings only; no newskip/assertionweakening. Fullsuite includes inheritedread-onlyAircallcheck/owntemporaryDBfixtures,notwhollyoffline. No furtherappchangesaftervalidation.
- [x] Save UNPUBLISHED reviewcheckpoint; share onepilotpreview/reviewguide and correctedKlutchvideo/captionspackage. Await owner's explicitformatapproval before enablingother35. Noautomaticpublication/liveannouncementwrite, no newcustomer/policy/payment/account/routing/source/board/calendar/schedulewrites or593closure replay. PreserveMailroom/MailBot indefinitelyoff/liveverificationdeferred,processors8AMdigestinactive/unimplemented,exactClaude/no substitute andallunrelatedIVRDocGenCOIClaimsQAFleetrental/approved3PIP/data.

## Academy embedded-preview refusal repair — December 3 local / December 4, 2026 UTC

- [x] User's real Manus preview showed a gray refused-to-connect lesson. Supplied screenshot was not reopened. Genuine isolated Chromium using the actual Express protected response confirms the direct lesson works top-level/under its same-origin app but is blocked with a cross-origin outer preview: CSP frame-ancestors self checks the whole ancestor chain; X-Frame-Options SAMEORIGIN is restrictive too. Not an audio-only error or proven owner authentication failure. Managed sandbox browser shows sign-in, so do not claim live owner-session verification or ask for another DrivePlus login.
- [x] Keep authenticated allowlisted endpoint, private/no-store, nosniff, no-referrer, SAMEORIGIN and direct-response CSP unchanged. Authorized lesson HTML goes through a constructed same-origin protected fetch and scripts-only opaque srcDoc with app-owned CSP/referrer/host-origin meta before resources/scripts. No arbitrary URL/proxy/CORS/wildcard ancestor exemption/allow-same-origin, private presenter change or static lesson rewrite. Exact Window/null-origin protocol and existing attempt queue required. Pilot presence accepts only exact configured app origin and exact parent Window; missing/malformed opaque host fails closed.
- [x] Durable regression scripts/academy-nested-frames uses a separate clean-environment local Express process, synthetic cookie/user only, real route/helper and browser policy. Checked-in runner on fresh ports31441/31442 passes27/27; blocked-before/loads-after Welcome/Klutch, protected401/404/no-store/direct-embedding policy, parent DOM/cookie/storage isolation, strict messages/presence, CSP connections/scripts/frames/forms all pass. Original images blanked before upstream, external requests blocked, no source image/screenshot reads/live auth/DB/progress/provider writes/retained fixture service. No claim of denying a hostile ancestor of the already-authorized application.
- [x] Actual React nested-player browser2/2cases1440light/390dark pass with all operational APIs intercepted and original images blanked: opaque srcDoc/no remote src, protected fetch, actual exact-origin host presence/Read pause, forward gate and nonpilot Welcome unchanged. Desktop traverses all9Klutchsections/both native first-answer questions/one intentional failed synthetic completion through existing sequential save acknowledgements. Zero live APIforwarding, unknown contracts or pageerrors. Generated desktop/mobile proof inspected once; no user upload reopened. Metadata harness initially rejected relocated CSP declaration; fixed external exporter to import production shared constant, not weakened application policy. Browser voices mocked/not certified; no real owner-session/save-to-production claim.
- [x] Client4files123tests pass (41component/51document-security/29protocol/2presence), including fixed catalog route/origin/credentials/no-store/no-redirect, status/MIME/response URL/native identity signatures, abort/late/stale/retry/preview guards and20second bounded attempt/fetch-body failure UI. Repeated valid native ready restarts run/queue rather than unreliable iframe onLoad; no about:blank race. Parent runtime9tests includes exact host metadata in about:srcdoc and failclosed missing/invalid host; direct endpoint8tests/notes20tests/other35delivery-byte equality pass.
- [x] FINAL original ACORDfixture complete suite275files4914passed/1existing skipped, finished06:23:07UTC. Final pnpmcheck, all36deterministic source check, static-reference-index freshness, production build and diffwhitespace pass06:23:50UTC; local previewHTTP200. Existing build/chunk warnings only, no test deletion/new skip/unrelated weakening. Fullsuite retains inherited read-onlyAircall check/own temporary DBfixtures, not whollyoffline. No app edits after finalvalidation; ledger/checkpoint only.
- [x] Save new UNPUBLISHED review checkpoint only. Read/listen stays f-klutch only pending owner approval; no publication/other35format rollout. Shared loading transport correction legitimately applies to36lessons but does not change their native content, learning versions, quizzes or prior history; private presenter unchanged. Concise dated/training team note included, no live announcement write. Preserve Mailroom/MailBot indefinitely off/live verification deferred and unrelated IVR/DocGen/COI/ClaimsQA/Fleet/rental/approved3PIP/data; no schedule/account/customer/policy/payment/source writes or593closure replay.

## Owner-requested Academy read/listen rollback — December 4, 2026 06:27 UTC / December 3 local

- [x] Owner rejected the one-lesson read/listen format: “oh, no, thats bad lol. roll it back.” This supersedes the earlier pilot-approval/rollout pending items; do not offer or implement another format or extend to other lessons without a new request. Restore native Klutch navigation/activities/questions; remove paced Read/Listen panel, speech/timing/confirmation guards, presence monitoring and banner. Remove four pilot-only runtime/presence files and their obsolete feature tests, preserving the selected native source and all unrelated regressions. Replace active delivery test with all36nativebody byte equality and absence of reader/speech/hostpresence runtime; component and release-note regressions assert no pilot UI/advertisement.
- [x] Keep the actual embedded-loading fix: catalog-only authenticated protected fetch, first-in-head restrictive CSP, scripts-only opaque srcDoc/no remote src/no-referrer, exact Window/null-origin protocol, native ready/run lifecycle, retry and existing sequential progress-save queue. No lesson HTML/catalogue version/instruction/baseline changes from321594cb; all earlier four-lesson factual corrections, insurance-model/source guidance, questions and existing learner history retained. Remove the unpublished pilot announcement; retained dated loading-fix note now truthfully describes standard lesson navigation. Private presenter and unrelated app unchanged.
- [x] Updated durable real-Express nested browser regression27/27pass on31451/31452: actual native Welcome7sections/1Q and Klutch9sections/2Q, no reader/data-reader, native Start/Next with no hostpresence and native first-answer gate; before/after nested refusal/loading/auth/CSP/isolation protections intact. Actual React nested browser2/2desktop1440light/mobile390dark,14grouped checks: no pilot banner/controls, desktop full9nativeKlutchsections/firstwrong1of2/singlefailedsyntheticcompletion+sequentialacks, mobile Start1to2, native Welcome loads. Zero live APIforwarding/unknown APIs/pageerrors; images blanked and no screenshots/user images opened. Separate test fixture cleaned up; no live authentication or progress-writing claim.
- [x] FINAL original ACORDfixture complete suite273files4903passed/1existing skipped, followed by pnpmcheck/all36sourceintegrity/reference-indexfreshness/productionbuild/diffcheckPASS06:32:32UTC,previewHTTP200. Two removed testfiles/11obsolete tests belong solely to the rejected pilot; no unrelated test removal or assertion weakening. Fullsuite retains inherited read-onlyAircall/own temporaryDBfixtures, not whollyoffline. Save UNPUBLISHED rollback checkpoint only; no publication, schema/migration/seeds/customer/account/policy/payment/source/schedule changes or593closure replay. Preserve Mailroom/MailBot indefinitelyoff/hidden/liveverificationdeferred,8AMprocessorsdigestinactive/unimplemented,exactClaude/no substitution and IVR/DocGen/COI/ClaimsQA/Fleet/rental/approved3PIP/data.

## December 4, 2026 — Owner spoken review of Welcome and Our Members and the Rental

- [x] Apply the owner's attached spoken corrections directly in Claims Desk, no Claude re-export/ZIP required. Scope only o-welcome and o-members; stop for review before Teams/another module. Retain native lesson format and the prior authenticated protected-fetch/srcDoc loading repair; no rejected Read/Listen/presence/timers restored.
- [x] Welcome retains original 2025 market bars and adds the dated, approximate leadership estimate of just over3,000rentals as ofDecember2026. Space all four existing leadership cards32px in balanced2x2desktop/onecolumnsmall. Names, roles, image URLs and historical bars unchanged; original image pixels not read or certified.
- [x] Members fleet and policy flip grids use3+3desktop,2+2+2medium,onecolumnsmall with20pxgaps; all six flip activities remain mandatory under native gating. Introduce member weekly/up-front/automatic payments; insurance and vehicle Protection Plan are distinct included benefits. Owner explicitly confirms at22:25:52UTC refundable up-front deposit$200–$400, NOT deductible; no pending deposit clarification remains. Service/not-included text and fleet prices unchanged.
- [x] Explain MetroCars fleetownership/namedinsured under Maryland state self-insurance, permissive-use coverage during the member's rental/notemployees, and damagefee-on-return-with-new-damage regardlessfault. Elected forgiveness applies regardlessfault, up to2peryear onlygoodstanding; do not invent a six-month waiting period. Keep existing fee amounts/$15weeklyelection and DrivePlus executed-agreement/election check. Remove irrelevant carrier-assumptions sentence. Matching two-question feedback/options retain correct indexes2/1; scoped Maryland namedinsured question avoids implying all Klutchpolicies have MetroCars as namedinsured.
- [x] New guarded owner-review.json/owner-review.mjs layer applies exact before/after textpaths AFTER unchanged original review/insertion layers. Bind previousversion/pre-correction source/renderedhashes, preserve original bundle/review-patches/instruction-additions/source-guidance-baseline/assets/manifest and raw unselectedrecords. Only two learningversions change fromce7422e8; other34nativeHTML/cataloguerows byteexact, no slide/questioncounts/order changes (Welcome7/1,Members12/2; total330slides60questions,32material4compatible). Prior attempts/scores/history retained, new currentversions need new attempts; no DBmutations. Tests reverse only explicit latercorrections to retain all immutable originalblock/quiz/shell assertions, no unrelated testweakening. One dated concise/training publicrelease note included for eventualdeployment, no liveannouncementwrite.
- [x] Actual nested React Chromium final4/4cases1440light/820light/390dark/320HC(actualiframe1076/732/338/268px),104settledgeometrysamples with zero clippedtextranges/activeviewportoverflow/horizontalpageoverflow. Original narrow Welcome banner clipping onsections2/3/5 fixed ONLY in the two selectedlesson CSS: smallerstackedicon/wrappedheading at520px; no hiddenpageoverflow. Bothnative lessons fully traversed allcases; flipgate, firstanswerlock, sequentialsyntheticacks1through7/12, finalcompletiondedupe/nav/retiredframerejection/opaquesrcDoc/nulloriginDOMstorageisolation/no pilot pass. Desktop Welcomefirstwrong0/1 thenfresh1/1; Members2/2allcases. Zero operationalAPIforwarding/originalimagefetches/pageerrors/unknowncontracts/screenshots/livewrites. All ownedbrowsercontexts/worker closed. Parentdark/HC requested; nativeiframe remainslight/forcedcolorsinactive, no nativecontrast/themecertification. FinalHTMLhashes Welcome31da8e5a9124f51e9f4bb501ad8638d68e3946eb4e25a591c3b74bde8fe31e47/Members30a53ed9d6e31bc4e75349076633045928e3d5740d40005fada20fbfa1e269cc.
- [x] Focused10files215tests passed before final bannerfix; final4files95tests pass afterfix/confirmeddeposit. Initialwhole-suite had only a metadatafixturefailure: newdatedrelease correctly visible atDec8boundary. Move syntheticFriday/Tuesdayexpiryfixture beyondreleasewindow toJan8/12, retaining exactTTL/safehref/inactive/future/no-write/rawrowimmutability assertions. FINALcomplete originalACORDfixturesuite274files4914passed1existing skip, followed by TypeScript/all36sourceintegrity/referenceindexfreshness/productionbuild/diffPASS22:30:56UTC,previewHTTP200. Fullsuite retains inherited readonlyAircall/own temporaryDBfixtures; not whollyoffline. No testsdeleted/newskips.
- [x] Save UNPUBLISHED reviewcheckpoint only, no publication. No newKBmigration/featureformat/sourceimageview/policyissuance/customer/account/payment/calendar/board/schedule operations/593closurereplay. Privatepresenter/unrelatedIVRDocGenCOIKlutchClaimsQAFleetrental/approved3PIP/data preserved. MailroomMailBot remain indefinitelypausedhidden/liveverificationdeferred;8AMprocessorsdigestinactive/unimplemented;exactClaude/no substitution unchanged. Separate actualDrivePlusvideo stayspending, not partofthismodulecorrection.

## December 4, 2026 — Welcome broader fleet and compact leadership follow-up

- [x] Owner points out Welcome page1 incorrectly says late-model Teslas/Toyotas and nothingelse, and approves leadership2x2 but wants smaller pictures. Correct ONLY o-welcome selectedparagraph to “Our fleet includes Teslas, Toyotas and other recently added vehicle types.” Do not invent unprovided new makes/models or change other lessons. Keep current dated3,000estimate/historical2025bars and all preceding corrections.
- [x] Leadership compactcards retain balanced2x2desktop and32pxgap; capgrid520px instead of760, portraits centered160x160CSSpixels with existingoriginalimageURLs, smaller onecolumncardcap244px under560. Allnames/roles/pictures unchanged; nativequiz/loading/CSP/sandbox/protocol/history preserved. Originalbundle/reviewpatches/insertionlayer/baselines/assets unchanged. From4be95b90 onlyWelcomeHTML/currentlearningversion changes, all35otherHTML/cataloguerows byteexact; Welcome7sections1Q unchanged. Priorversions retained as history, no DBwrite. Newconcise dated/training teamnote ships on eventualdeployment only, no liveannouncementwrite.
- [x] Final focused8files181tests pass; TypeScript/all36sourceintegrity/referenceindexfreshness/productionbuild/diffPASS22:44:49UTC,previewHTTP200. This follow-up uses focusedsuite (not newwhole-suite); preceding4be95b90fullsuite274files4914pass1existing skip remains historical.
- [x] One finite actualnestedReact/opaquesrcDoc nativebrowserrun3/3desktop1440light/mobile390dark/320HC. All4portraits160square/centered; desktop4balanced244pxcards/grid520px/two2-cardrows, mobile244pxcards/320actual224pxcards; namesfullyvisible. Visiblepage1corrected/no exclusivity; all7sections/nativeknowledgegate/immutablefirstanswer/sequential1to7syntheticacks/singlecompletion/finalrevisitdedupe pass. Desktopintentionalfirstwrong0of1, mobile1of1;8settledgeometrysamplespercase/no clipping/horizontaloverflow/activeelementoverflow. FinalWelcomeSHA60485886ea6daabd7ae73d517900665f99034abaa30b0b5eb63d41bcb6f94b18. ZeroAPIforwarding/originalimagefetches/views/screenshots/privatewrites/pageerrors; ownChromiumcontexts/workerclosed. Parentthemes only/nativelight remainsunchanged, no nativecontrast or livelearning/persistencecertification.
- [x] Save unpublishedreviewcheckpoint, no publication/no continuedTeamsreview. No unrelatedapp/policy/customer/account/payment/calendar/board/schedule/schema operations/593closure replay. MailroomMailBot indefinitelyoffhidden/liveverificationdeferred;processors8AMdigestinactive/unimplemented;exactClaude/no substitution unchanged. SeparateDrivePlusvideo outside currentrequest.

## December 4, 2026 — Teams and who does what / week-one follow-up

- [x] Owner requests compact leadership/Claims/Operations guide, cross-business Erica titling, Feddy and Maury (corrected from Mallory), approximate organization size and market/customer teams sourced from Slack user groups. Owner confirms First Party Natashia/Jovel/Annie/Lorraine; Intakes Ana/Bennet/Carlito; processors MJ/Daryl; remove both unrelated bodily-injury-call pause and quiz. Native format retained, no Read/Listen replacement.
- [x] After owner sign-ins, Leapsome149displayedprofessionalprofiles captured outside repo (duplicate Edgar means not exact uniquepayrollheadcount). Current titles support Bobby/CEO, Gregory/DirectorOps, Jasmine/HeadClaims, Federico/CFO, Erica/FleetManagement, Arman/FleetService, Mauricio/Technology, Alexis/PeopleOps, Bradley/MarketExpansionSales, Jae’linKamara/Stores, Chris/CustomerSupportBillingRemoteOps, Sara/RemoteOps, Voohadyk/HelpDesk and BillingManagers. No TanasiaHall/Brown or Samantha/SabinaStone merging; owner-announced Dec7Brown/Monique presented as upcoming.
- [x] Native Slack auth remains unavailable despite owner reconnect; do not repeat reconnect requests. Authenticated cloudbrowser DriveWhip TFFUXNU57 Directories→UserGroups read23:23–23:25UTC. Professional settled RV3/GB5/CHI5/ATL4/HelpDesk9/Remote5/SalesAM7/Applications3/MarketManagers4/Tech4 rosters saved outside repo. Corrected initial fast incomplete ATL/HelpDesk/Applications reads with settledmembercards. MauryHrdz explicitlyHeadTechnology; SalesgroupdescriptionAMteam/LouieLeadAMRemote. No DMs/unrelatedprivatecontent/messages copied into lesson, no sends/membershipchanges/notificationsenabled. User-group queryverif returnedNoresults, separateverificationroster notinvented. Five remotesmarkets sharedpool/notexclusiveoneCSAeach; managers separated fromCSAs; exactSlacklabels retained wherefullnamediffers.
- [x] New third ownerreview Teams entry has18exacttextcorrections/oneanchorednativenote/fourclosedtopleveldisclosures/eightclosednestedmarket/customer groups. Original6rowInsideClaims table directly listsallconfirmedFP/Intake/Processors andkeepsD’emily/firstpartytotal-loss andactualassignedexposureownership. Newpause/quizteachmemberstatement→filing→FirstParty→titlinghandoff, answerindex1/count1 preserved. Sevensections/eightflipgates retained; approx150/149profilesdatedDec4/notpayroll, EricaallbusinessesincludingMetroCars/Carplex, FeddyFinance/MauryTechnology. CompactnativeCSSwraps tables/guide/banner without hidingoverflow.
- [x] Guarded nativeadditions validateoriginalindex/block/hash beforeleaves/descendinginsert, selectedASTonly; Welcome/Membersleafonly. FixedTeams-onlysummarykeyboardguardafterbaserenderedvalidation preservesEnter/Space/nativeactivation/noadvancement; noarbitraryJSONJavaScript. Exactownerbaseline reversal/independentf31e827c aggregatehashes preserveother35HTML/cataloguerows/auditrows, originaltwoownerobjects andoriginalbundle/review104changes/instruction28modules34groups43blocks/baselines/assets/privatepresenter. OnlyTeams currentlearningversion changes, priorattempts/scores/historyuntouched/noDBwrites. Total519blocks330slides60Q,33material3compatible.
- [x] Finalfocused11files289testsPASS23:40:29UTC, including40newguardtests, original36runtime/gates/protectedendpoint/authenticatednativebodyequality/player/documentCSP/protocol and21releasenotes; no newwhole-suiteclaim. TypeScript/all36generator--check/referenceindexfreshness/productionbuild/diffPASS23:29:46UTC, finaldiffPASS23:40:29; previewHTTP200, assetindex-Fj5eVVYp.js. Existingchunk/pnpmwarningonly. Oneunitfocusfixturewronglyblurredfirstsummaryinsteadactualactiveelement; correctedtestfocus/assertoutsideguard, noapplicationchange orassertionweakening.
- [x] ActualnestedReact/opaque-srcDoc Teamsbrowser3/3cases1440light390dark320HC pass23:39:41UTC. Eachfull7sections/8flips/1Q,4closedtop/8nestedgroups Enter/Space/readablerosters/no unintendednavigation orprogress,21settledgeometrysamplespercase/63total/zeroclipping/horizontaloverflow, scoreimmutabledesktopintentional0of1/mobile1of1, sequential1…7syntheticacks/onecompletion/finalrevisitdedupe. FinalTeamsHTMLSHA62985fa68255c82eae4946cf0ef0e0ea145f59d951ffa2bf1be97b51c204be76/sourceunchanged. ZeroAPI/sourceimageforwarding/pageerrors/unknowncontracts/screenshots/privatewrites; ownedChromiumcontexts/workerclosed. Parentthemesonly/nativeframeunchanged; noimagepixel/nativecontrast/livepersistencecertification. Preparedbrowseragentwasuser-stoppedbeforeedits; parentfixedconcreteharnesshiddencontent/descendants/nativefliphandling/wrongresidentfixtureexporter/positionlabel/extraearlyreplays beforefinalrun. Initialmetadataattemptstartedorphanfixture; onlythatownPIDkilled. Noapplicationdefectclaimedfromharnessfailures.
- [x] Datedconcise/training teamnote includedfor eventualdeployment, noannouncementDBwrite. SaveUNPUBLISHEDcheckpoint; nopublish/no nextlessonmigration/claimcustomer/policy/payment/account/calendar/board/source/schedulewrites/593closurereplay. PreserveunrelatedIVRDocGenCOIKlutchClaimsQAFleetrental/approved3PIP/data. MailroomMailBot indefinitelyoffhidden/liveverificationdeferred,processors8AMdigestinactive/unimplemented,exactselectedClaude/no substitution.
- [ ] Latestownerpaste/continue adds weekoneDec7–11readiness and3fullvideos: Snapsheet(detail/exposure/financial/note/email/Gmailclaimemailforwarding/templates), DrivePlus(memberagreement/POI/priorrentals/vehiclephotos), Slack(mainclaimsworkflows/VINlast6/dateofloss/vehiclehistory/localmember/billingcontacts). Readonlyagentselected12universal+4PD/5Injurycurrentmodules/~5cataloghours, withguidedtimefor35slidecoverage; plan/gaps outside repo. Existinglessoncontent/oldKlutchclip areNOT3completedvideos; rejectedroleclipsstaywithdrawn. Timingreserve3daysvsPulse2businessdays/TNCtag-authorityconflictnotresolvedornewlycertified. ParentfreshrecordingbrowserSnapsheetshowsLoginEmailNext; DrivePlusshowsPortalGooglelogin. ExistingJasmineGoogleaccountselectionattemptdidnotcompleteDrivePluslogin; Slackworks. Needusersign-ininrecordingbrowser toproceedgenuinevendorwalkthroughs; nofakeUI/narrative-onlysubstitutes orclaimthatvideosarefinished.

## December 4, 2026 — Direct Add user and two confirmed handlers (00:57 UTC December 5)

- [x] Native Settings → User Management adds a closed accessible Add user dialog: name/work email/access role/optional handler profile/team-specialty/three-digit non000 string extension, user+handler defaults, pending disabling/single-submit, error-preserved inputs, success clear/close and allthree directory invalidations. Existing role/link/unlink/remove/email-only pending access retained. Native admin only; nonadmin redirects in effect, no page/layout admin data requests in preview. Genuine preview exits without reload/manual refresh and automatically enables/refetches directories; native linked-admin denial has truthful explanation/no ineffective Exit button. Dark/high-contrast/mobile semantic styles and scrollable dialog.
- [x] Strict normalized pending-only backend contract, native-admin middleware for all existing reads/writes, any impersonation header/admin-handlerProfileId pattern denied. Unique pending email inserted first inside supported default TiDB transaction, atomic profile/link and rollback, identical retry idempotent, conflicting account/pending/email/extension rejected. Generic input cannot fabricate OpenID/password/invitation/Aircall ID. Nullable stored extension and pending display name, stored extension preferred with old fallback; actual first-login name/role/link consumed, legacy null name preserves SSO display name.
- [x] Scoped two-table Drizzle baseline generated, baseline CREATE NEVER APPLIED. Reviewed additive nullable handlers.extension varchar3/pre_authorizations.name varchar128 applied00:41UTC; reviewed nullable handlers_extension_unique applied00:47UTC. Actual engine TiDBv8.5.3; unsupported SERIALIZABLE removed before actual creation, database uniqueness enforces cross-email same-extension concurrency; inactive stored extensions reserved until explicitly cleared. Existing rows/NULL metadata retained, no unrelated migrations.
- [x] Read-only exact Aircall email/name/ID/ext verified00:37UTC. Native caller with real verified owner account created exactly Monique Scott/profile5490001/PD-Appraisal/monique.scott@drivewhip.com/ext043/Aircall2149108 and Tanasia Hall/profile5490002/Injury(PIP,UMBI,BI)/tanasia.hall@drivewhip.com/ext053/Aircall2149109 at00:47:52UTC. Pending150001/150002 roleuser names/exact handler links verified through real DB and native listPreAuths read. No authenticated account/OpenID/password/invitation/customer send created. Current Hall welcome supersedes Brown without merging other/historical identities.
- [x] Add only two verified identities to canonical extension directory, existing exact Aircall sync email→actualprofile map, existing Claims agent-ID scope and static Claims names. Other mappings retained. These are app attribution/contact metadata, not proof of direct call routing; no live Aircall configuration/test call/schedule change. Existing IVR/DocGen/Klutch/COI/ClaimsQA/Fleet/rental/approved3PIP and operational data preserved.
- [x] Final focused12files191tests plus explicit frontendTSX25tests=216tests across13files pass. TypeScript/all36Academy source-generation/reference-index freshness/production build/diff pass; no new whole-suite claim. Actual standalone Chromium seven own-context cases/57checks pass1440light390dark320HC/nativehandler/nonadmin/genuinepreview/native-linkedadmin; allAPIintercepted/zero forwarding/unknowncontracts/pageerrors/livebrowsermutations. Generatedfictionalproofsinspected, sourceimagesblanked; no actualSSO/phone-routing/pixelcontrast certification. Original Teams SHA62985fa68255c82eae4946cf0ef0e0ea145f59d951ffa2bf1be97b51c204be76 and all lesson/history/privatepresenter files unchanged fromfae962b8.
- [x] Concise dated linked /users team note included for eventual deployment, no live announcement write. Save UNPUBLISHED review checkpoint; do not publish automatically. Mailroom/MailBot remain indefinitely paused/hidden, live verification deferred; processors8AM digest inactive/unimplemented; selectedClaude/no silent substitution unchanged. No593closure replay, policy/payment/customer/source/calendar/board changes.
- [ ] Earlier vendor-video work continues outside app repo. User already confirmed signed in to all; no repeat login/reconnect request. Rental History corrects user's Returns recommendation. Six genuine DrivePlus chapters now captured; final06 bounded late-frame ack/discard preserved original timestamps, five actual16.8ms lateframes discarded within45passing offlineguard tests, all source/privacy/nav guards unchanged. Failed takes private/excluded. Real six-chapter narrated304.467s1280×1100H264/AAC assembly with64actualword captions/SRT/VTT/embedded bookmarks/full decode passes; final picture/audio/source audit in progress. Snapsheet and Slack complete videos still pending; three rejected role clips remain withdrawn. Do not call scripts or prior clips the three required complete walkthroughs.


## December 4, 2026 — Tools collection and authoritative DrivePlus documents (03:40 UTC December 5)

- [x] Latest owner requests that watching DrivePlus be an Academy module in a set called Tools; production order is Snapsheet modules → Slack walkthrough → Claims Desk walkthrough → Claims Pulse walkthrough. Relevant member information may be shown, overriding prior assistant-added blanket masks; credentials/unrelated sensitive content remain excluded. No rejected Read/Listen/presence pilot rollout.
- [x] Latest owner expressly confirms Whip-produced documents listed in DrivePlus are correct: never question those documents or ask the member to verify/reconfirm them. Corrected four affected voice-over chapters02/04/05/06; preserve two unaffected narrations and genuine original footage at original speed, no fake frames/looping/new vendor recording claim. Final305.033s1280×1100H264/AAC/6bookmarks/63actualwordtimedSRTVTT cues/full decode and scoped full audiovisual review pass;06Photos speech aligned through5s audiooffset, no footage retiming. Existing masks retained in this revision, not treated as a restriction on future recordings. Original304.467s version superseded for new module integration.
- [x] Corrected finalvideo/captions/transcript uploaded privately to managedstorage; exact SHA/size receipts outside repo. Clean revised ZIP verified exactlyMP4/SRT/VTT/script,9,591,754bytes/SHA6658a0e6d06730d99639aa8cbb5c4cc29e5baba79239aa200876db013ce84412; no rawcaptures/logs/tools/auth/sourceIDs. No large media added to repository.
- [ ] Tools collection/native video progress/authenticated private media delivery and guarded existing-lesson document-authority correction under implementation; not yet validated/checkpointed/published. RealDB read-only03:40 confirms10existingAcademyattempts and nullablevideo_progress columnabsent; reviewed narrowALTER pending final schema confirmation. No learner progress seeded or rewritten.
- [ ] Snapsheet fresh native currenttarget37 redirected/auth/login after genuine ClaimDetails click03:31. Explicitly checked other pre-existingtarget5E, loaded MyQueues rootthenexactexistingqueue-linkedclaimnavigation redirected/auth/login03:35. No silenttabsubstitution/cookiecopy/sourcefixtures/claimorfinancialwrites/capture duringlogin. This is a new actual source interruption, not delegatedfailure or lack of userauthorization. No Snapsheet narration/capture/finishedmodules yet; Slack/ClaimsDesk/Pulsefullwalkthroughs remainpending in owner’s order.
- [x] Mailroom/MailBot remain indefinitelyoff/hidden; no live ingestion/forwardingverification, new schedule/customer message/payment/account/routing/board/calendar mutation or593closure replay. Preserve Settings completedprofiles/extensions, original36nativeIDs/history/privatepresenter and unrelatedIVR/DocGen/Klutch/COI/ClaimsQA/Fleet/rental/PIP/data. Save unpublished review checkpoint only after finalchecks; no automaticpublication.

## December 4, 2026 — Tools integration validated (04:00 UTC December 5)

- [x] Earlier03:40in-progress entry is superseded by this completed state. Tools is a distinct Academy collection: original36lessons/4tracks remain the default, nineorderedvideo slots, correctedDrivePlus is theONLYavailablemodule; fiveSnapsheet thenSlack/ClaimsDesk/ClaimsPulse remain explicitlyunavailable/disabled and excludedfromwatcheddenominator. No scripts/placeholdervideos credited. Nativevideo controls/noautoplay/63Englishcues/sixexactchapters/approvedtranscript, ownrevisioncoverage/resume and95%uniqueactualplayback+end+explicitacknowledgment; seekingdoesnotearncoverage. No rejectedReadListen/presencepilot restoration.
- [x] Guarded owner-document-authority layer follows immutablehistoricalreview/instruction/ownerlayers:12exacttextleaves inONLYo-members/o-coverage/o-systems/o-driveplus/o-notes/i-coverage/i-snapsheet/f-klutch. Eightcurrentlearningversionschanged; other28HTML/catalog/auditrecords byteexacttoaeb89053. All36IDs/order/quizzes/519blocks330slides60Q/originalmanifests/baselines/privatepresenter/historypreserved. Whip-producedDrivePlusdocumentscorrect/authoritative; no affirmative memberdocument/addressreconfirmation or generic listedWhipdocumentaccuracy-conflict advice. Relevantmember/rental/fullVIN/DOL/historicaldate/election/fee/lease/statutory/externalmedicalandcarrierqualificationsretained.
- [x] OneisolatedDrizzleschema-deltageneration confirmedONLYnullablevideo_progressjson. AppliedreviewedALTER03:57:04UTC; nobaselineCREATE/dbpush/projectjournalchange. NativeSQL03:57:26 verifies10priorattempts/10NULLmetadata/json:YES; alloriginalfieldsSHA936aba4fd63bb01c149a53c07c7c4ddcbbe8dc0758aa79d9169be9438dd9b69bidenticalbefore/after. Zero learnerseeds/historyrewrites/realcompletionwrites.
- [x] Authenticatedallowlistedprivatevideo/caption/transcript proxy: server-onlyprivatekeys/exactapprovedMIME/size/hashmanifest, cookies/sameorigin/noqueryselectors/nosignedURLdisclosure/redirect:error/no-store/boundedstream/bodytimeouts; actualvideoRange206+HEAD, fullVTT/script hashvalidation. RealmanagedstorageGETall3exactapprovedhashes/MIME/sizes03:45:45; actualRange206/unsignedHEAD403/appanonymous401. Rangedvideo trustsallowlistedkey/MIME/size, not whole-filehashperrange. NativeadminteamToolsreport usesexistingexactaccountlinkpolicy; previewread-only/unknownneveradminfallback; retiredsave/completion/finally/pendingBackcallbacksidentityfenced/racetested.
- [x] Finalcombinedfocused15files329testsPASS03:59:14UTC; TypeScript/guardedall36generation/referenceindexfreshness/productionbuild/diffPASS03:58:51UTC, assetindex-DWNlF_nD.js. No newwhole-suiteclaim. InitialcombinedtestfailedONLYoldrelease-note241charlength afteraddresscopyupdate; shortenedtoprescribedlimit/replacedexactobsoletephraseassertion/addeddatedToolsnoteTTL/privacytest, unchangedcompletefocusedrerunpasses. No testsdeleted/newskips/securityorbusinessruleweakening. Existingpnpm/chunksizewarningsonly.
- [x] BoundedownChromiumbrowser3/3cases1440lightnativeadmin/390darknativehandler/320HCnativeadmin: original36separate/9Toolsorder/oneavailableeightdisabled, realcorrected305.033sMP4/63cues/sixchapters/transcript/nativecontrols/noautoplay, endseeknoearnedcoverage, ~8secrealplayback/saveoutagepause/retry/back/reopen/resume pass. Fullnative0→end2x152.586100realplaying-to-endedsec; actualplayed[0,305.033333],saved304.843369sec/99.937723%,endaloneNOTwatcheduntilexplicitack; duplicatefixtureackidempotent/reviewretainswatched. RealViewAsMaryJoy→ToolsplaypreviewZEROstart/report/ack/teamquery; exitrestoresadminwithoutreload/lessons0of36. Nativehandlernoadminpresenter/teamqueries; zerohorizontaloverflow. No fakeclocks/syntheticmediaevents/liveDBlearning/APIforwarding/unknown/pageerrors/externalforwarding; allsourceimagesblankedfirst. Oneharness-onlydebug-collectorclassificationcorrection andsinglepassingrecheck; finalsourcehashesstable. Parentinspectedgenerateddesktopwatched/end/mobile/HCproofsonly; screenshotcomponentcapturesareviewport-clippedproofs, notfullpage/pixelcontrastcertification. Originalvendorbrowserpreserved; fixtureusesrealpureserverhelpers/in-memorypersistence, notliveauth/DBcompletioncertification.
- [x] Corrected305.033sDrivePlusMP4 andclean4fileZIPreadyfordelivery; original304.467versionandpublicuploadsremainhistorical/supersededandNOTlinked. No largeassetsinrepo. Oneconcisedated/trainingToolsnote shipswitheventualdeployment; oldmember-address-checknotewordingcorrectedtorecordfields. No liveannouncementDBpost.
- [ ] NextgenuineSnapsheetsourceblockedbyfreshactualnativeLoginredirectinbothpre-existingtabs03:32/03:35; nochannel/session/cookie/claimdata substitution/noSnapsheetcaptureornarrationmoduleyet. ContinueSnapsheetmodulesbeforeSlack,thenDesk,thenPulseafterusableauthorizedsource. A singlefreshnativebrowserlogin/takeoverrequestmaybenecessary; priorauthorizationunchanged.
- [x] SaveUNPUBLISHEDreviewcheckpointonly; NOautomaticpublication ornewliveversionclaim. PreservecompletedSettings/MoniqueScott043/TanasiaHall053/profiles/pendingaccess, unrelatedIVRDocGenKlutchCOIClaimsQAFleetrentalapproved3PIPanddata. MailroomMailBotindefinitelyoffhidden/liveverificationdeferred;8AMprocessorsdigestinactive/unimplemented; exactClaude/nosubstitutionunchanged. No593closurereplay/customer/payment/policy/account/routing/source/board/calendar/schedulechanges otherthanreviewednullableAcademycolumn.
