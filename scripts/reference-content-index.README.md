# Reference Hub static content index

The Reference Hub searches resource metadata, approved static local JSX/data copy, and existing structured reference snapshots. It never loads a page, calls an API, reads a database, imports page modules, or indexes runtime caller/workspace records.

## Regenerate and verify

```sh
node scripts/generate-reference-content-index.mjs
node scripts/generate-reference-content-index.mjs --check
pnpm exec vitest run client/src/lib/referenceStaticContent.test.ts client/src/lib/referenceResourceSearch.test.ts client/src/pages/ReferenceHub.contentSearch.test.ts
```

Commit `client/src/lib/referenceStaticContent.generated.json` alongside changes to allowed source copy. The generated file includes explicit resource coverage, source-file hashes and passages. The freshness test recomputes it byte-for-byte; changing an allowed source file requires regeneration, even if only technical code changed. The manifest intentionally uses explicit file/declaration names rather than following imports or discovering arbitrary files. Coverage tests compare the manifest with the actual `referenceResources` list.

## Boundaries

All 19 local Hub resource cards have static-content or neutral-help coverage. The external DV calculator is metadata-only. Workspaces, rental, medical review and analytics contribute public static UI/help copy only, not entered notes, claim records, callers, uploaded reports, generated correspondence, or live analysis. Administration visibility remains enforced by the Hub's existing resource list.

Visible JSX text and approved label/title/description/placeholder/helper props are extracted with the installed TypeScript AST parser. CSS, technical attributes, imports, event-handler strings, API prompts, identifiers/runtime values, hidden style/script content, nested document functions and unrelated static datasets are excluded. Explicitly approved reference arrays supply real glossary definitions, anatomy descriptions, link-access notes, market contacts and denied-escalation workflow text. Doc Generator calculator cards extract only their mapped tab/component subtree, not the whole module or PDF/template builders. Source-copy extraction is conservative: dynamic expressions/templates/imported datasets are not automatically resolved and may remain unindexed unless explicitly mapped.

Legal cards do not use generic JSX law strings. Their only generated content is the neutral snapshot/application/reference notes from `LiabilityLawReference`. Verified negligence and traffic passages come from `LIABILITY_JURISDICTIONS` at runtime under the existing independent verification gates. Complete recorded negligence summaries, damages, applicability and exceptions remain intact. The market directory's negligence passages use the same central gate; legacy market negligence strings and Pro Rata state-law arrays are excluded. Coverage uses the existing `REFERENCE_JURISDICTIONS`; nonverified facts remain labeled an internal baseline. Static glossary/member-agreement copy is labeled as existing copy, not verified legal or coverage authority.

All query words must occur in metadata and/or a single passage; unrelated states/sections are not combined. Matches prioritize words in a passage's label, including the human-readable recorded negligence framework, over incidental prose. An actually recorded pure-comparative framework wins over a historical caveat when present. The current authoritative ten-state snapshot contains **no `pure_comparative` jurisdiction**: Massachusetts is `modified_51_bar`, and Florida's complete filing-date caveat contains the historical pure language. Search must not relabel a jurisdiction to satisfy the query.

Legal content matches can carry a validated same-tool state link, with `state=XX` added before the existing fragment. External origins, cross-tool destinations, unknown/duplicate state parameters, changed calculator tabs and arbitrary anchors/queries are rejected. Clearing search restores original card destinations. Result previews are exact whitespace-normalized source excerpts bounded to 240 characters plus optional ellipses; they are not summaries or legal findings.
