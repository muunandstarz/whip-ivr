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

Make the company sequence self-explanatory: Add document (upload/drop or write) → Recipients and fields → Review and send. A clear Continue action handles required save/generate work and opens step two; separate competing Save/Generate actions must not obscure the next step. Complete recipient identities/routing before assigning fields within step two, without sending the user back to document preparation. Final field generation and exact rendered-version review remain mandatory before Send. Preserve combined-source ordering and allow the sender to finish adding sources before explicitly continuing; never generate or send merely on render.

Keep company preparation in one concise source box: drag/drop or select local files, write from scratch, or import from Google Drive. Preserve retained-source ordering and actual Drive permissions while removing separate repeated introductory cards. Detailed format/size guidance can live in expandable help; validation/errors remain visible when needed. Company recipient/routing keeps names, emails, role, signing order, Add/remove controls and required validation, with concise instructions instead of repeated explanatory paragraphs.

Offer an optional prompt to suggest signing fields based on the current document. Suggestions must be visibly assigned to intended signers and explicitly accepted, remain editable, preserve manual fields and fresh-version/recipient guards, and never replace final review. Native readable labels can support private local detection; scanned/image-only or ambiguous documents must receive honest manual fallback rather than invented placements or guaranteed correctness. Do not send document text to a new provider or enable notarial/signing actions for detection.

In the company Place fields workspace, keep the signature/text/date and other tools on the right. Keep the purple workspace frame and tools stationary while the document scrolls inside its own viewport. Clicking a tool creates an editable field on the visible page for the selected signer; the user can then drag, resize or remove it without a long drag from the top. Retain page/recipient/geometry validity, stale-state guards, keyboard access and responsive no-overflow behavior. Legacy Claims/Total Loss field editor behavior remains unchanged.

The final company Review PDF must show read-only overlays of the confirmed fields at their actual page/position/size with assigned signer labels. Do not overlay unsaved new placements on an older frozen PDF or imply that an incomplete field step is final. Overlays are display-only: never burn placeholder signatures into source bytes, change printing/downloads, substitute for signing, or relax exact-version rendered-review gates.

## Owner testing and deployment status

The owner needs to run a few manual tests using non-customer sample documents. Check a written draft before generation, an uploaded original and generated/field-finalized preview, and another verified company user's read-only view. Sending tests must use only intended test recipients after normal readiness and exact-review checks; do not dispatch real mail or sign documents during implementation verification.

Use isolated in-memory repositories/rendered fixtures and empty DATABASE_URL/DRIZZLE_DATABASE_URL for automated tests. Do not seed or modify the shared managed database to simulate success, bypass Google sign-in, or fabricate completed signing evidence. The dedicated Google pair is saved for All environments. Platform metadata confirms the owner published the route-specific company/legacy isolation and prior overview/UI correction at17:11:21UTC on December11; the assistant has not verified an actual employee login or successful authenticated overview response. Further corrections remain unpublished without a new explicit publication request.

## Standing boundaries

Mailroom/Mail Bot stay indefinitely off, hidden and unscheduled; Tickets bridge and Maryland eNotary stay off. Preserve Claims, IVR, KB, Total Loss, Document Generator, Academy, FNOL, rental and all unrelated features. The requested company announcement video stays pending genuine company sign-in and workflow readiness.
