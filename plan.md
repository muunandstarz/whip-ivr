# Company-wide AvowPrint workspace

Latest approved scope: December 9, 2026, 20:26 MST. Jasmine wants the company workspace open to everyone signing in with a verified Google organizational account at `drivewhip.com` or `drivewhip.page`. An employee invitation or administrator approval must not be required. Add folders that application users can create and use to organize company files. This supersedes invitation-controlled workspace admission; it does not make the site anonymous or grant Claims access.

## Workspace and signing

Keep `/avowprint/workspace` as a separately accessible AvowPrint shell with account/profile controls. Reuse the existing native PDF preparation, field editor, preview, send, signing status, history and completed-copy engine. Do not mount Claims navigation, softphone, callbacks, onboarding or handler administration in the company workspace. Preserve standalone Claims AvowPrint and embedded Total Loss. External recipients continue using their private email links without employee accounts.

Every company workspace file remains visible to every signed-in company user, including drafts, originals, previews, signing status and completed copies. The sender controls document edits, sending, recipient corrections, voiding, reminders and eligible never-sent draft deletion. Completed PDFs, audit history, certification, digital seals and completion attachments remain immutable. An open company workspace does not let another user sign or change a sender's document.

Existing Claims and Total Loss records retain their current Claims-only scope and ownership rules. Joining the company workspace never moves them into it. Persisted document scope remains permanent and determines every request's access. Do not rewrite signing snapshots, PDFs, audit data or encryption keys.

## Google entry and profiles

Continue requiring direct Google SSO for the two exact company domains. Preserve browser-bound encrypted OAuth intent, PKCE, nonce, signed Google ID validation, stable subject binding and separate company sessions. A valid company Google identity now grants company admission without an invitation or member-row prerequisite, including preexisting nonmembers. The account must still pass all Google organizational checks. Anonymous, personal Gmail, wrong-domain and Manus-only identities remain excluded. Google proof never grants Claims or handler access, including a linked owner account.

Keep safe first-account linking to independently proven existing Manus identities. Keep company display profiles separate from Claims profiles. On an explicit profile save, create a missing profile/member metadata row without changing Claims entitlement or silently restoring an old administrative role. Bootstrap should remain read-only and use one current metadata read. Existing owner and active appointed workspace-admin metadata can retain administrative functions, but neither invitations nor historical member-active flags can bar a valid company Google user from ordinary workspace entry. Make the open-entry policy clear in the introduction, access errors and administrative UI so a historical invitation or revoke control does not imply it controls admission.

## Shared folders

Folders organize company workspace files; they do not restrict access or create private/team libraries. Any authorized company Google user can create a named shared folder. Provide All files, Unfiled and individual-folder views together with existing Company files/My files, search and status filters. Use one-level folders for this release; no nested hierarchy or automatic keyword routing is requested.

The file's sender can choose a folder for a new file, move an existing file into another folder or return it to Unfiled. Folder moves are available for sent and completed files but change only separate organizational metadata. They must not change document revision, wording, signed PDF bytes, signing snapshots, requests, audit/certificate/seal or delivery status. Other company users can see the folder/file but cannot relocate another sender's file.

The folder creator or an existing workspace administrator can rename a folder or remove an empty folder. Removing a nonempty folder must fail with clear guidance; it never deletes files or signing history. Use revision/concurrency checks for rename/removal and an expected current-folder check for file moves. Acquire the native document lock before scope/owner/deletion checks, then folder locks in deterministic order, so a move cannot attach an already-deleted draft or a folder that was concurrently removed. Retain a separate append-only folder/move activity record with the actor and timestamp.

Use new additive folder and file-folder sidecar tables, with unique document assignment. Existing company files start Unfiled by absence of an assignment; no mass backfill, moving records or folder seeds. Match actual persisted company scope before mutations. Folder deletion, assignment and listing must preserve authenticated company/Claims isolation and sender-only native resource rules.

## Interface and structure

Keep the approved official AvowPrint and Whip branding, white/pale-blue surfaces, bright introduction, compact masthead, clear Files/Profile navigation and the existing responsive library. Remove invitation-required copy. Add a compact folder rail/selector with New folder and creator/admin management; keep it usable on phones. Show a folder selector on sender-owned file rows and use the selected library folder for New document. Use accessible dialogs, clear pending/error states, no optimistic silent move on an uncertain result, and refresh canonical folder/file data after successful changes.

`server/avowWorkspaceAccess.ts` remains the effective company/Claims boundary. `server/avowWorkspaceService.ts` owns bootstrap, profile and library integration. A separate `server/avowWorkspaceFolders.ts` owns folder operations and sidecar assignment, with contracts in `shared/avowWorkspaceFolders.ts` and schema in `drizzle/avowWorkspaceFolderSchema.ts`. The existing router exposes bounded authenticated folder APIs. Client folder navigation and assignment controls integrate into the current company library, not a new KB page.

## Persistence and rollout

Development and production share the managed MySQL-compatible database. Use a reviewed explicit additive migration for only the two folder sidecars and one template table; never run broad Drizzle push. Keep schema preparation out of server startup and close migration connections. Synthetic tests use `DATABASE_URL=''`; no real company identities, invitations, emails, files, signatures or schedules are created for testing. Publish only after affected checks and review; verify the actual public revision and access projection before calling the release live. Include a dated company-page-linked team update.

Preserve unrelated IVR, Document Generator, Claims QA, Fleet, PIP, Academy and rental features/data. Mailroom/Mail Bot remain indefinitely disabled, hidden and unscheduled under ledger299–301. Do not start another KB migration page, reopen old owner screenshots, repeat the Amina test cleanup or alter Gmail permissions/rental sender authorization.

## Maryland eNotary

Jasmine selected BOTH in-person electronic and remote online notarization for company, standalone and Total Loss. She will confirm the notary's Maryland remote authorization. The current commission details, applicable electronic-record notification, lawful technology/provider setup and controlled notary process remain prerequisites. Notarization stays off. Do not generate/apply a legal stamp or signature, activate recordings/journals or change completed sealed PDF bytes. A future notarization must precede the final digital seal or produce a separately retained new notarized version with its own history.

## December 9, 2026, 20:37 MST — Documents from scratch and templates

Jasmine additionally requires creating new documents from scratch and reusable templates, alongside the shared folders. Add a simple native title-and-body document composer with paragraph formatting, saved draft text, editable wording before sending and a real static PDF preview. Reuse the same Place fields, recipients, exact-preview review, native send and immutable completed-document pipeline. The composer must also work in standalone AvowPrint; Total Loss keeps its existing forms. A composed document and uploaded PDF are alternative standalone sources, never silently mixed.

Persist optional composition text in the existing draft JSON without schema defaults or changes to legacy drafts. Render bounded text safely with native PDF fonts, line wrapping, pagination and explicit overflow/unsupported-character errors. No client HTML execution, AI drafting, external provider or legal template content is requested. Native source revisions and fresh-preview checks apply to every text edit; existing sent snapshots and completed bytes remain unchanged.

Add shared company templates with a name, document title and body. Any admitted company Google user may create and use them; all can view them. Only the creator or an active workspace administrator may update or remove one, using revision checks. Using a template copies its current content into a new sender-owned company draft, optionally in the selected folder, without recipients, signatures, tokens, Claims files or old request history. Later template edits never affect existing documents. Store templates in one reviewed additive table; no sample/customer seeds. Expose Templates beside Files/Profile and integrate accessible create/use/edit controls. Keep the folder and document ownership boundaries unchanged.
