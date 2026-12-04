# Claims Academy server assets

These 36 HTML files are from the provided `claims-academy-modules.zip`, not newly authored training. `manifest.source.json` preserves the original ordered manifest; `README.source.md` preserves the original protocol notes. Unsupported extra entries in the shared embedded source dataset are not catalog modules and have no allowlisted endpoint.

## Supplied-source integration and reviewed learner patches

Image paths were replaced with uploaded same-origin `/manus-storage/public/...` paths using `asset-map.json`. All 57 included image originals stay outside the repository under `/home/ubuntu/webdev-static-assets/claims-academy`. The source references two images that were NOT supplied (`pulse-home.png`, `pulse-quality.png` in `o-pulse`). The renderer shows `Image not included in supplied bundle` and retains their captions and callouts. No invented screenshots, embedded image bytes, or local project media.

`source-audit.json` records original, reviewed-source and rendered HTML SHA-256 values, source-parsed slide/quiz totals, and the explicit learning version policy. `review-patches.json` contains exact before/after JSON paths, reasons and repository evidence for the 2026-12-03 learner corrections. The generator rejects changed baselines or stale targets. Counts are derived by parsing the source JSON declarations using the TypeScript parser, structurally mirroring its slide segmentation, and verified against actual happy-dom execution of all 36 native player scripts.

To regenerate after an explicitly approved source/asset update (no asset uploading is done by this script):

```sh
ACADEMY_SOURCE_DIR=/absolute/path/to/original/extracted-bundle \
  node server/trainingAcademy/integrate-source.mjs
```

An optional `ACADEMY_ASSET_MAP` chooses a reviewed mapping. Do not point the generator at already rewritten files. Keep source changes under review because HTML is executable content.

Run the same command with `--check` for a non-writing exact comparison of all generated learner HTML and metadata. Shared shell adaptations repair hosted standalone routes, first-answer retry wording, live quiz feedback, table header scope and duplicate final-slide completion messages. These do not change slide gating, answer scoring or saved learning-version keys. The Snapsheet orientation lightbox also supports keyboard activation, closing and focus restoration. No image originals were reopened for this review.

Material lesson/assessment changes use the SHA-256 of the reviewed source as the new module version (20 modules). Compatible presentation, naming, navigation and accessibility changes retain the original learning version (16 modules); rendered hashes still change and are independently checked. The current summary only counts runs matching the current module version. Consequently old-version runs for materially changed modules remain stored but do not count as a current-version pass, and an in-flight old-version attempt must be restarted. There is no database migration, deletion, completion reset or backfill in this update. Untouched/compatible module completion history remains current. Do not casually hash every rendered shell change into the learning version.

The separate owner-only presenter hub is a supplied snapshot, not generated from these learner patches. Learner fixes are not automatically present in the presenter snapshot. Its files, routes and access controls are managed separately.

### December 4 owner review: Welcome and Members

`owner-review.json` records the owner's spoken corrections to `o-welcome` and `o-members` as exact text paths, with the previous learning version and pre-correction source/rendered fingerprints. `owner-review.mjs` applies this layer **after** the unchanged original review and practical-source insertion layers. It changes only the selected `SINGLE` record, preserves the raw unselected record bytes, and appends selected-lesson-only local CSS for spaced leadership cards and balanced responsive fleet/flip grids. Generation validates all 36 modules before writing any output. The original bundle, `review-patches.json`, `instruction-additions.json`, image mapping and `source-guidance-baseline.json` are not rewritten; tests reverse the explicit later corrections when checking those immutable baselines.

The approximate December 2026 rental count is attributed to leadership, separately from the historical 2025 market bars. Member-payment teaching distinguishes insurance and the vehicle Protection Plan; the owner explicitly confirmed the $200–$400 refundable up-front deposit on December 4. Maryland fleet self-insurance and rental-duration permissive use are scoped to MetroCars; actual agreement/election verification stays intact. Damage fee forgiveness is taught as elected, fault-independent, up to twice yearly, and requiring good standing—not automatically once per six months. Native flip/quiz/first-answer/navigation behavior and the previously repaired protected-fetch/srcDoc loading are unchanged; no Read/Listen runtime is restored. A settled 268px lesson viewport exposed native banner text clipping; only these two lessons stack a smaller banner icon and wrap headings on small screens, without hiding document overflow.

Only these two learning-version rows change from rollback checkpoint `ce7422e8`; the other 34 module HTML files and catalogue rows remain byte-exact. Both materially revised lessons require a current-version attempt, with every previous attempt/score/history retained. The resulting catalogue has 32 material and four compatible versions, 330 slides and 60 questions. This supersedes the earlier stage's version counts above. There is no database mutation, publication or presenter-snapshot update in this owner-review step.

## Hosting and security

`/api/training-academy/modules/:id` authenticates via the existing SDK, looks up only catalog IDs, and reads constant allowlisted filesystem paths. Module assets are outside `client/public`. Docker's existing `COPY . .` retains this directory for runtime. Missing/unknown filenames do not resolve arbitrary paths. Responses are HTML, no-store, no-referrer, nosniff, and frame-ancestors self.

The response enforces opaque CSP `sandbox allow-scripts` **without allow-same-origin**. The frontend iframe must use the same sandbox. This is a deliberate security adaptation to the original README: opaque messages have origin `"null"`, so the parent must use `readSandboxedAcademyMessageEvent`, exact live iframe WindowProxy, source/version/expected module/count checks, and bind accepted events to its active server-issued attempt. Never whitelist `null` independently, never use an unsandboxed iframe, and never combine same-app `allow-scripts allow-same-origin`.

Existing inline scripts, inline generated handlers, and styles require the explicit inline CSP allowance. External scripts/eval, connect, forms, objects, base overrides and child frames are blocked. Original Inter font requests permit only `fonts.googleapis.com` and `fonts.gstatic.com`; images permit self and this project's verified signed-image CDN origin. External `_blank` teaching links/fullscreen/clipboard can be restricted by the sandbox. Parent native-browser verification is required; unit DOM execution is not a real browser CSP test.

Full-bundle text audit found no fetch/XHR/WebSocket/EventSource/beacon/eval/new-Function/parent-DOM access or remote scripts. LocalStorage accesses are already wrapped by the original source; failures in opaque sandbox do not break its runtime. No generic app-storage progress is used for account records.

## Persistence and guarantees

`trainingAcademyRuns` is separate from legacy `trainingCompletions`. Each start creates a fresh server UUID with authenticated user, catalog learning version, exact slide/quiz totals, slide 0 and 24-hour expiry. Reports are 1-based sequential forward progress; duplicates/backwards are idempotent and never lower highest progress. Completion requires final reported slide, exact quiz total and integer 0 <= correct <= total; server computes >=70% (0/0 passes) and stores UTC epoch milliseconds. Transaction row locks serialize updates. Same-score completion replay returns the original time; score changes conflict. All attempts remain; within the current version, summary selects best passing completion, else latest finished score. A failed retry does not erase a previous pass for that version. Restarting native player does not resume answers/slides.

This is a client-reported knowledge check, **not independent proof of learning or certification**. A knowledgeable authenticated caller can submit sequential reports and a score; server validation prevents malformed, cross-account, skipped-slide, stale-version, expired and replay-overwrite writes, but cannot prove activities were read or quiz answers earned.

## Migration

Reviewed additive SQL: `drizzle/0034_training_academy_runs.sql` (one new table, two indexes). Offline generator config is in this directory; its isolated scratch output also includes the unchanged legacy table and must NOT be applied wholesale. The reviewed SQL intentionally excludes that legacy CREATE. No seeding/backfill/legacy ALTER/DELETE is required. Parent handles managed database review/application and journal convention. Never run `db:push` automatically.

## Teams owner follow-up — December 4, 2026

`o-teams` is a third, separate owner-review entry after the Welcome/Members phase above. It updates the First Party, Intakes and Processors rosters and replaces both the unrelated bodily-injury-call pause and quiz with team-responsibility teaching. One native note after the original Inside Claims table contains four closed top-level disclosures, with closed nested market/customer-team rosters. Leadership and Operations titles come from the dated Leapsome directory; contact groups come from the authenticated DriveWhip Slack User Groups view. Erica’s cross-business titling scope and the Claims rosters are owner-confirmed. Approximately 150 people reflects 149 displayed directory profiles, not unique payroll headcount. Remote Ops is a shared five-market pool; no exclusive market CSA assignments or separate verification roster are invented. Slack membership does not grant claim authority or certify availability.

The guarded extension validates original anchor index/content/hash before leaf edits and descending insertion, applies only the selected AST record, and accepts native validated blocks only. Welcome and Members remain leaf-only. A fixed Teams-only keyboard adapter lets native summaries use Enter/Space without the global navigation shortcut consuming them; it is rendering-only and applied after pre-owner rendered validation. Exact baseline reversal removes only these explicit owner additions/corrections/layout and the fixed adapter. Original bundle, review patches, instruction additions, baseline, assets, unselected records and the other 35 lesson outputs/catalogue/audit rows remain preserved from `f31e827c`.

Teams retains seven native sections, eight flip activities, one first-answer-locked question and correct option index 1. Only its current learning version changes in this follow-up; prior attempts/scores/history are untouched, and a new current-version attempt is required. The resulting catalogue has 33 material and three compatible versions, 519 blocks, 330 slides and 60 questions. The private presenter snapshot and protected authenticated-fetch/opaque-srcDoc player are unchanged. The dated linked team note becomes visible only on eventual deployment; this work is an unpublished review checkpoint, not a live Slack announcement or publication.
