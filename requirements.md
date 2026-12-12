# AvowPrint company workspace requirements

This dedicated task reuses the existing shared Whip website and database. Company AvowPrint is isolated at avowprint.drivewhip.com and in this task's development-only Preview. Preserve the other workspaces, current remote changes, existing data and immutable document/signing history. Automatic publishing remains off; a saved checkpoint is not a publication.

## Company document visibility

Every document registered to company AvowPrint is viewable by any verified organizational Google user, regardless of sender or lifecycle stage: unfinished written/uploaded draft, generated preview, awaiting signatures, finalization, completed, declined, voided or expired. Shared folders organize documents; they do not restrict company viewing. Documents defaults to Company files with All stages; My files and status/search/folder filters are optional views, not access grants.

Company readers can inspect saved written draft text before PDF generation, retained originals, frozen previews and previous versions, recipient signing status, and available completed PDF/audit evidence. Current saved wording must be labeled separately from immutable generated/sent evidence. Empty drafts must not imply generated content. Unsaved sender-local input is not a persisted document and is not broadcast.

Company-wide viewing does not grant editing, generation, sending, recipient correction/resending, voiding, draft deletion or folder movement for another sender's file. Retain sender-only mutation checks, exact-version review, source integrity and native signing safeguards. Company Google proof and persisted company document scope are required server-side; anonymous, external, Claims-only and client-supplied scope flags cannot grant access. Private legacy Claims drafts and existing native Claims team pending/completed rules remain unchanged.

## Automatic completion copies — every AvowPrint variant

Company AvowPrint, native Claims standalone AvowPrint and Claims Total Loss all automatically email the requesting sender the retained final signed PDF after signing completes. The sender does not add themselves as a signer or copy recipient and cannot opt out by omitting a recipient row. Resolve the authenticated requesting user's account email server-side and freeze it with the request; do not use a browser-provided address, another document owner's email or the shared From mailbox. Existing Google sign-in/account identity remains unchanged; a missing valid account email must be visible before a new send and must not cause silent omission of the completion copy.

Show the automatic destination separately from the shared email sender. Signers, explicit copy recipients and the requester receive the same retained sealed PDF, subject to the existing 20 MB attachment limit. Preserve immutable signed evidence, attachment verification and delivery logs. Accepted and uncertain deliveries are not blindly retried; explicit retries of definitive failures must not reseal, alter signatures, redirect the frozen sender destination or duplicate already accepted copies. Existing request replay and retry permissions remain unchanged.

## Company first-entry reliability and presentation

The overview must use transaction syntax supported by the actual managed database, preserve consistent company-wide counts/recent documents and show genuine values rather than fabricated zeros. Having no documents or no sent documents is a normal state, not an error; saved drafts count as company documents too. Query failures must not expose SQL, parameters or infrastructure details in the company home. Keep any genuine overview failure compact and visible with a retry, not a giant banner or fake empty statistics. Preserve verified company admission and all document/security boundaries.

New document and Write from scratch create an unfiled sender-owned draft independently of optional overview counts, initial folder reads or background refresh. Open a server-confirmed draft immediately without waiting for those reads. Preserve single-flight/duplicate-click protection and explicit recovery after an uncertain creation response; no automatic mutation retry or bypass of server authorization. Existing-document field, source, exact-version review and signing gates remain unchanged.

The company workspace uses the full viewport width with its sidebar flush left; retain deliberate internal content padding and responsive phone navigation. The browser tab uses only the existing official stylized A on an opaque white square, not the full wordmark. Company server HTML and client metadata must agree and leave legacy Claims branding unchanged.

## Company page and upload responsiveness

Company Home and sign-in must not eagerly download unvisited document-editor/PDF tooling. Keep route components stable and preserve the current draft while deferred code loads. Drag-and-drop uploads should show immediate truthful processing feedback, avoid redundant client work and unnecessary post-confirmation waits, and remain protected against duplicate or ambiguous mutations. Preserve every original byte, validation, selected-source order, immutable versions, sender authorization and final review gates; do not trade integrity for speed. Measure safe public delivery and isolated synthetic behavior without customer uploads. Current hosting permits idle sleep; any residency/cost change or publication remains separate and is not authorized by this performance correction.

Company Documents search must retain the full typed query, focus and cursor while file requests load or refresh. A background read must not clear text, disable normal search typing, remount the search control or reset user filters. Preserve company proof, all-company/all-stage scope and folder/sender mutation safeguards; loading/search feedback must remain truthful.

Make the company sequence self-explanatory: Add document (upload/drop or write) → Recipients and fields → Review and send. A clear Continue action handles required save/generate work and opens step two; separate competing Save/Generate actions must not obscure the next step. Complete recipient identities/routing before assigning fields within step two, without sending the user back to document preparation. Final field generation and exact rendered-version review remain mandatory before Send. Preserve combined-source ordering and allow the sender to finish adding sources before explicitly continuing; never generate or send merely on render.

Keep company preparation in one concise source box: drag/drop or select local files, write from scratch, or import from Google Drive. Preserve retained-source ordering and actual Drive permissions while removing separate repeated introductory cards. Detailed format/size guidance can live in expandable help; validation/errors remain visible when needed. Company recipient/routing keeps names, emails, role, signing order, Add/remove controls and required validation, with concise instructions instead of repeated explanatory paragraphs.

Offer an optional prompt to suggest signing fields based on the current document. Suggestions must be visibly assigned to intended signers and explicitly accepted, remain editable, preserve manual fields and fresh-version/recipient guards, and never replace final review. Native readable labels can support private local detection; scanned/image-only or ambiguous documents must receive honest manual fallback rather than invented placements or guaranteed correctness. Do not send document text to a new provider or enable notarial/signing actions for detection.

V3 field analysis is now authorized for implementation. Use the exact supplied Practice affirmation as the first acceptance fixture: Printed name, Signature, Date and optional Initials must all be identified and bound to their actual drawn blank lines, not approximate positions inferred solely from the captions. Detect selectable labels and locally parsed PDF drawing geometry above, below or beside them; support cropped/scaled pages and split label text conservatively. Respect explicit optional wording so Initials (optional) remains non-required. Reject filled areas, arbitrary legal prose, decorative rules and ambiguous associations rather than inventing correct-looking placements. Preserve full-packet coverage, originals, signer approval and exact final review.

Manual tools remain available and analysis stays opt-in. Clearly distinguish line-aligned candidates from approximate text-only hints and show required/optional status before Apply suggested fields or Add manually. Operator/text failures or scan limits must be reported honestly, without silently implying every page/area was inspected successfully. No new external AI/OCR provider or background document processing is authorized. Verify the actual sample through the real frontend, then a combined multi-page packet and adverse/unsupported layouts; simpler synthetic success alone is not accuracy evidence.

Analyze document scans the full current combined packet, not just the visible page. On finding candidates, explicitly ask whether to apply them and present Apply suggested fields or Add manually; keep signer selection visible where needed. No-match and analysis-error outcomes must explain the limitation and still offer manual placement. Support common short signing-area labels where reliable, not only literal underscore blanks, without treating arbitrary legal prose or filled values as empty signing targets. Never silently apply or claim exhaustive detection.

In the company Place fields workspace, keep the signature/text/date and other tools on the right. Keep the purple workspace frame and tools stationary while the document scrolls inside its own viewport. Clicking a tool creates an editable field on the visible page for the selected signer; the user can then drag, resize or remove it without a long drag from the top. Retain page/recipient/geometry validity, stale-state guards, keyboard access and responsive no-overflow behavior. Legacy Claims/Total Loss field editor behavior remains unchanged.

Display every page of the combined company packet in a single continuous scroll area in source order, with page labels and fields on their actual pages. Next must not be required to discover later documents/pages. Reuse one loaded PDF, bound/lazy-render canvases as needed, and keep click placement, drag/resize, inspection and suggestions bound to the correct visible page. Preserve 250-page/200-field limits and all original/generated/signed evidence.

The final company Review PDF must show read-only overlays of the confirmed fields at their actual page/position/size with assigned signer labels. Do not overlay unsaved new placements on an older frozen PDF or imply that an incomplete field step is final. Overlays are display-only: never burn placeholder signatures into source bytes, change printing/downloads, substitute for signing, or relax exact-version rendered-review gates.

## Owner testing and deployment status

The owner needs to run a few manual tests using non-customer sample documents. Check a written draft before generation, an uploaded original and generated/field-finalized preview, and another verified company user's read-only view. Sending tests must use only intended test recipients after normal readiness and exact-review checks; do not dispatch real mail or sign documents during implementation verification.

Use isolated in-memory repositories/rendered fixtures and empty DATABASE_URL/DRIZZLE_DATABASE_URL/TEST_DATABASE_URL for automated tests. Do not seed or modify the shared managed database to simulate success, bypass Google sign-in, or fabricate completed signing evidence. The dedicated Google pair is saved for All environments. Latest read-only platform metadata confirms the owner published the search/manual-first update at19:27:27.773865838UTC on December11; the assistant has not verified an actual employee login or successful authenticated overview response. Current V3 corrections remain unpublished without a new explicit publication request.

## Standing boundaries

Mailroom/Mail Bot stay indefinitely off, hidden and unscheduled; Tickets bridge and Maryland eNotary stay off. Preserve Claims, IVR, KB, Total Loss, Document Generator, Academy, FNOL, rental and all unrelated features. The owner now requests immediate company walkthrough production with genuine isolated demo UI, superseding the earlier video timing deferral.

## Signer setup and reusable signature/initials

Typed signatures must use a genuine legible cursive appearance, consistently in creation, saved previews, document overlays and newly completed PDFs. Bundle the licensed font locally; do not send signer text to a font provider. Preserve full typed values, authoritative invitation identity, signature metadata, supported-character checks and frozen-field fit. Hand-drawn signatures and retained completed evidence must remain unchanged.

If the current signer has assigned initials fields, the top setup must offer signature creation and “Create your initials here as well” in one dialog, followed by one explicit named-signer affirmation of the unchanged electronic-record disclosure and intent. Do not request initials for another recipient or force optional initials. Initials remain bounded plain text. Initials-only and signature-only documents must remain usable without inventing a required extra mark.

Certification alone must not populate the PDF or submit it. Offer explicit application to the appropriate assigned fields and individual reuse, while preserving other recipients, unrelated values and server-supplied name/date. Template changes and invitation, source, identity, consent, expiry or signing-state changes must retire stale certification and application handlers. Keep all marks in the current invitation's memory only; final submission stays separate and explicit.

## Company member invitations

Clear the single member-invitation name/email and stale preview after confirmed email acceptance, even if the subsequent invitations refresh fails. Do not label acceptance as inbox delivery. Failed or uncertain attempts must retain useful entries and remain protected against blind repeat sends.

Allow pasting many company emails in one bulk entry instead of requiring a separate form for every employee. Normalize and deduplicate addresses, validate the existing allowed company domains, make invalid/excluded addresses visible and bound input/batch size. A preview/review and explicit send action must precede delivery; each employee receives their own existing private invitation, never a shared token or visible group recipient list. Show progress and individual outcomes, clear confirmed accepted entries, retain unresolved entries, and preserve sender readiness, company authorization, member-role permissions, duplicate prevention and uncertain-delivery safeguards. No automatic retry or unattended mailing is authorized. Implementation tests must not send real emails or write company/customer data.

## Company overview card navigation

Each complete Home summary card must be clickable and keyboard-accessible, opening Company files with the exact category represented by its count: all documents, drafts including unsent previews/newer versions, awaiting signatures including finalization, completed current versions, or attention items including declined, voided and expired requests. Zero counts should lead to an honest empty filtered list; unavailable/loading values must not become fake counts. Reset incompatible personal/folder/search/status filters so the card does not hide its own matching items. Preserve company proof, all-stage visibility, sender-only changes and the dashboard's canonical current-version/latest-request/expiry semantics.

The owner also now requests producing the company-wide walkthrough immediately. Use genuine UI recordings and a non-customer practice upload with actual field matching; label demonstration content, keep private/customer data out, and do not send real invitations or sign documents for the recording. Creating the video is not permission to publish the website or activate any suspended feature.

## Company field-to-review transition

After valid recipients and assigned fields are set, Continue to review must be available and must save the latest recipients, routing and fields, generate the exact immutable preview and open Step 3. A disabled transition must give an immediate, concise and actionable reason beside the button rather than leaving the sender to guess. Do not bypass genuine recipient/source/page/geometry, lock, uncertain-save or exact-version review safeguards, and do not auto-send. Cover manual and suggested-field flows with persistent regressions and isolated non-customer frontend verification.

## Claims Desk startup presentation

When opening Claims Desk on its own hostname or this Claims Preview, its independent fresh account and Claims admission checks must show Claims Desk branding—not a temporary AvowPrint workspace or logo. Preserve simultaneous checks, fresh-after-mount and cached-grant/error fences; private Claims providers and content still wait for verified admission. A confirmed AvowPrint-only employee retains the explicit company-workspace choice and official AvowPrint branding. Company-host routing, public signing, rental paths and all permissions remain unchanged. This startup repair is saved for Preview review only; it does not authorize publication.

## Signature field readability and recovery

Company field placement, resizing, analysis suggestions and review readiness must agree with the native signing engine minimum of 150 by 15.5 PDF points, measured against the actual target page. Catch undersized boxes before final review/send and identify the affected field/page. Provide explicit in-place enlargement or repositioning without discarding recipients, source or pending placements; do not silently resize stored/sent fields, lower readability safeguards or alter frozen evidence. A server size rejection must offer Adjust signature fields rather than forcing Reload saved file. Any correction still requires generation and review of the new exact PDF before an explicit Send.

## Shared AvowPrint improvements — company, standalone and Total Loss

Owner directs major company AvowPrint improvements to carry into standalone and Total Loss when applicable and beneficial. Preserve every Total Loss-specific document, option, ownership/representative role, routing/signing order and specialist workflow; shared improvements must not replace these with generic company behavior. Company membership, all-company visibility and overview controls remain company-scoped, not a change to Claims draft privacy. Apply signature sizing/preflight/recovery consistently across the three variants and check prior shared improvements for parity.
