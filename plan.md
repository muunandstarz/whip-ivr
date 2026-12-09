# Company-wide AvowPrint workspace

Approved scope: December 9, 2026. Jasmine requested a separately accessible company-wide AvowPrint workspace. Every authorized workspace user can see every new workspace file. The owner can appoint workspace administrators; those administrators can invite ordinary members. Provide an invitation-email preview before any real invitations are sent. Teams are not required in this release.

## Workspace and signing

Add `/avowprint/workspace` with a standalone AvowPrint shell and account/profile controls. Reuse the existing native PDF preparation, field editor, preview, send, signing-status, history and completed-copy engine. The separate shell does not mount Claims navigation, softphone, handler-directory, callbacks or Claims onboarding. Keep the current Claims AvowPrint and embedded Total Loss paths intact. External recipients continue using their private email links without employee accounts.

New workspace files are company-wide from creation, including drafts, originals, previews, signing status and completed copies. Make this visibility explicit beside New document and upload controls. All active members can read files and status; their sender controls edits, sending, recipient correction, voiding, reminders and never-sent draft deletion. Completed files remain immutable. No private/no-team sharing toggle or teams are needed for this approved simplified build.

Existing Claims and Total Loss records retain their current Claims-only sharing and ownership rules. They do not become company-wide by joining the workspace. Scope is stored in a separate document registry and never changed after creation. Every request inherits its originating document's permanent scope, so no signing snapshot, PDF, audit or encryption key is rewritten.

## Profiles, administrators and invitations

The December 9 Google request supersedes the original Manus-only workspace login assumption. Require direct Google sign-in for company entry and invitation acceptance. Accept Google-verified organizational accounts only at the confirmed domains `drivewhip.com` and `drivewhip.page`. Keep existing Manus authentication for Claims and private email-link authentication for external signers. Preserve the owner and existing member user IDs through a persistent verified Google subject binding. Sign-in alone never grants workspace membership, Claims admission or a handler profile. Store an AvowPrint display profile separately from Claims handler data. The company owner can appoint or demote workspace administrators. Administrators can invite members and revoke ordinary member access. Only the owner can grant administrator status, change another administrator's role/access, or override owner protection. No workspace administrator receives the global Claims admin role.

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

The public introduction uses a bright stationery-inspired layout with white, sky-blue, lavender and mint accents, actual AvowPrint and Whip marks and a prominent Google action. A native document/signature composition adds personality without fake live files or metrics. Keep mobile text and touch targets readable and respect reduced motion. State the two allowed domains and invitation requirement plainly. Replace only the logged-out company entry, not the approved authenticated workspace or Claims landing page.

## Google authentication and faster entry

Use server-side Google authorization-code exchange with browser-bound state, nonce and PKCE. Verify the signed ID token's issuer, audience, expiry, nonce, verified email and hosted organization. Isolate company sessions from the platform-owned Manus cookie and enforce Google proof alongside active membership at company entry, acceptance and resource APIs. Reuse a suitable configured client only after inspecting its callback contract, without changing Gmail permissions or rental sender credentials. Add only narrowly scoped identity storage, without reclassifying existing accounts or signing records.

Address the owner's slow refresh report by replacing serial identity-then-access page queries with one fresh workspace bootstrap. Avoid repeating Claims preauthorization, handler auto-linking and sign-in timestamp writes on every company read. Move invitation-sender readiness off the critical library-entry path where possible. Keep actual resource permission checks current; do not cache admission in browser storage or render private files before authorization. Show one loading state rather than successive opening/checking-access screens.

## Maryland eNotary

The company notary is commissioned in Maryland; remote-online authorization is unconfirmed. Explain electronic in-person and remote-online processes using official Maryland sources. One common notarization capability must serve standalone, company and Total Loss products, using the notary's own explicit action, identity/presence checks, notarial certificate and journal. A remote process must meet Maryland's technology authorization requirements. Do not enable legal notarization, manufacture a commission, autoapply a stamp, or edit an already-completed sealed PDF before the commission details and lawful process are established. Notarization must precede the final digital seal or create a separately retained notarized version with its own history.
