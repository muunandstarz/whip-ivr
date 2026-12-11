# AvowPrint company workspace requirements

This dedicated task reuses the existing shared Whip website and database. Company AvowPrint is isolated at avowprint.drivewhip.com and in this task's development-only Preview. Preserve the other workspaces, current remote changes, existing data and immutable document/signing history. Automatic publishing remains off; a saved checkpoint is not a publication.

## Company document visibility

Every document registered to company AvowPrint is viewable by any verified organizational Google user, regardless of sender or lifecycle stage: unfinished written/uploaded draft, generated preview, awaiting signatures, finalization, completed, declined, voided or expired. Shared folders organize documents; they do not restrict company viewing. Documents defaults to Company files with All stages; My files and status/search/folder filters are optional views, not access grants.

Company readers can inspect saved written draft text before PDF generation, retained originals, frozen previews and previous versions, recipient signing status, and available completed PDF/audit evidence. Current saved wording must be labeled separately from immutable generated/sent evidence. Empty drafts must not imply generated content. Unsaved sender-local input is not a persisted document and is not broadcast.

Company-wide viewing does not grant editing, generation, sending, recipient correction/resending, voiding, draft deletion or folder movement for another sender's file. Retain sender-only mutation checks, exact-version review, source integrity and native signing safeguards. Company Google proof and persisted company document scope are required server-side; anonymous, external, Claims-only and client-supplied scope flags cannot grant access. Private legacy Claims drafts and existing native Claims team pending/completed rules remain unchanged.

## Owner testing and deployment status

The owner needs to run a few manual tests using non-customer sample documents. Check a written draft before generation, an uploaded original and generated/field-finalized preview, and another verified company user's read-only view. Sending tests must use only intended test recipients after normal readiness and exact-review checks; do not dispatch real mail or sign documents during implementation verification.

Use isolated in-memory repositories/rendered fixtures and empty DATABASE_URL/DRIZZLE_DATABASE_URL for automated tests. Do not seed or modify the shared managed database to simulate success, bypass Google sign-in, or fabricate completed signing evidence. The dedicated Google pair is saved for All environments; live login remains unverified and requires the saved route-specific company/legacy isolation fix deployed before relying on it. Do not publish without a new explicit publication request.

## Standing boundaries

Mailroom/Mail Bot stay indefinitely off, hidden and unscheduled; Tickets bridge and Maryland eNotary stay off. Preserve Claims, IVR, KB, Total Loss, Document Generator, Academy, FNOL, rental and all unrelated features. The requested company announcement video stays pending genuine company sign-in and workflow readiness.
