# Company-wide AvowPrint workspace

Approved scope: December 9, 2026. Jasmine requested a separately accessible company-wide AvowPrint workspace. Every authorized workspace user can see every new workspace file. The owner can appoint workspace administrators; those administrators can invite ordinary members. Provide an invitation-email preview before any real invitations are sent. Teams are not required in this release.

## Workspace and signing

Add `/avowprint/workspace` with a standalone AvowPrint shell and account/profile controls. Reuse the existing native PDF preparation, field editor, preview, send, signing-status, history and completed-copy engine. The separate shell does not mount Claims navigation, softphone, handler-directory, callbacks or Claims onboarding. Keep the current Claims AvowPrint and embedded Total Loss paths intact. External recipients continue using their private email links without employee accounts.

New workspace files are company-wide from creation, including drafts, originals, previews, signing status and completed copies. Make this visibility explicit beside New document and upload controls. All active members can read files and status; their sender controls edits, sending, recipient correction, voiding, reminders and never-sent draft deletion. Completed files remain immutable. No private/no-team sharing toggle or teams are needed for this approved simplified build.

Existing Claims and Total Loss records retain their current Claims-only sharing and ownership rules. They do not become company-wide by joining the workspace. Scope is stored in a separate document registry and never changed after creation. Every request inherits its originating document's permanent scope, so no signing snapshot, PDF, audit or encryption key is rewritten.

## Profiles, administrators and invitations

Keep the existing Manus SSO identity and session. Store an AvowPrint display profile separately from Claims handler data. The company owner can appoint or demote workspace administrators. Administrators can invite members and revoke ordinary member access. Only the owner can grant administrator status, change another administrator's role/access, or override owner protection. No workspace administrator receives the global Claims admin role.

Invitations use separate, hashed, expiring, single-use employee access tokens, intended work email, issuer, role, acceptance state and delivery tracking. Acceptance requires a signed-in identity with the matching provider-returned email and independent mailbox verification via the invitation token; no client-supplied email grants access. An invitation creates no Claims entitlement or handler. Administrators can preview the exact branded HTML email with the official Whip and AvowPrint assets. Preview is inert and never reserves or sends an invitation. Actual invitation dispatch uses the already-authorized shared send-only transport with explicit delivery status and no blind retries after uncertain acceptance.

## Application access and rollout

Add an application-access/member registry that independently stores legacy Claims admission and workspace membership. Explicitly capture existing Claims users at rollout; preserve current approved Claims preauthorizations for future hires. Unknown/new SSO identities get no Claims access by default. Check app access at every tRPC operation and raw HTTP business endpoint. Keep narrow neutral authentication, external-signer, provider-webhook, rental-shop and verified scheduled-callback exceptions; never exempt an entire namespace merely because one method is public.

New workspace documents are registered atomically with native creation. Direct-ID reads, original/preview downloads, signing history, completed PDF/audit retrieval and list queries enforce the same scope. Membership removal denies future workspace access and reminders authorized by the removed member, while preserving the signed evidence and external recipients' frozen links. No operational Mailroom changes are permitted.

Use additive tables and a reviewed, repeatable one-time migration. Development and production share the database. Do not run broad Drizzle push, alter signing evidence, re-encrypt assets, delete accounts/packets, or perform customer sends/signatures during development. Synthetic tests use an empty DATABASE_URL. Initial rollout grants workspace administration only to the existing project owner; other people are invited through the finished UI.

## Project structure

- `shared/avowWorkspace.ts`: bounded profile/invitation/member inputs and workspace contracts.
- `drizzle/avowWorkspaceSchema.ts`: access/member registry, employee invitations, company document scope and append-only administration events.
- `server/avowWorkspaceAccess.ts`: common app and resource authorization, company file registration and read projections.
- `server/avowWorkspaceService.ts` and `server/routers/avowWorkspace.ts`: profile, member administration, invitation preview/dispatch/acceptance and company library.
- `server/_core` and raw HTTP security: per-app admission, controlled OAuth landing and neutral/public exception policies.
- Existing `server/avowprint*` services/APIs: native signing stays authoritative; integrate permanent scope and read-versus-write checks.
- `client/src/pages/AvowWorkspace.tsx`: standalone shell, company library, account/profile and members/invitations.
- Existing AvowPrint components: shared native editor/status/copies, with company read-only viewing and no Claims links for workspace-only members.

## Design

Reuse the approved AvowPrint branding, official Whip logo, existing type system, white and pale-blue surfaces, navy text and restrained orange actions. Use a compact top bar, a clear Company files/My files switch, concise status filters and a separate Members area for administrators. Keep the shared-file visibility notice visible without a large warning block. Provide responsive, keyboard-accessible forms, confirmation dialogs and a contained invitation-email preview. Do not add decorative illustrations or recreate existing walkthrough videos.
