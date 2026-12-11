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

## Owner testing and deployment status

The owner needs to run a few manual tests using non-customer sample documents. Check a written draft before generation, an uploaded original and generated/field-finalized preview, and another verified company user's read-only view. Sending tests must use only intended test recipients after normal readiness and exact-review checks; do not dispatch real mail or sign documents during implementation verification.

Use isolated in-memory repositories/rendered fixtures and empty DATABASE_URL/DRIZZLE_DATABASE_URL for automated tests. Do not seed or modify the shared managed database to simulate success, bypass Google sign-in, or fabricate completed signing evidence. The dedicated Google pair is saved for All environments. Platform metadata confirms the owner published the route-specific company/legacy isolation and prior overview/UI correction at17:11:21UTC on December11; the assistant has not verified an actual employee login or successful authenticated overview response. Further corrections remain unpublished without a new explicit publication request.

## Standing boundaries

Mailroom/Mail Bot stay indefinitely off, hidden and unscheduled; Tickets bridge and Maryland eNotary stay off. Preserve Claims, IVR, KB, Total Loss, Document Generator, Academy, FNOL, rental and all unrelated features. The requested company announcement video stays pending genuine company sign-in and workflow readiness.
