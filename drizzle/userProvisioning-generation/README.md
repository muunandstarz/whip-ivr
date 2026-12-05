# User Management scoped additive generation

This directory isolates only the existing `handlers` and `pre_authorizations` tables because the global migration journal does not contain every historical additive change.

- `0000_lively_screwball.sql` is a generation baseline representing existing tables. **Never apply its CREATE TABLE statements.**
- `0001_brainy_maria_hill.sql` adds nullable `handlers.extension varchar(3)` and `pre_authorizations.name varchar(128)`. Reviewed and applied December 5, 2026, 00:41 UTC.
- `0002_wise_gertrude_yorkes.sql` adds `handlers_extension_unique`. Reviewed and applied December 5, 2026, approximately 00:47 UTC. Multiple NULLs are allowed; stored extensions remain reserved even when a profile is inactive until explicitly cleared.

Generation command: `pnpm exec drizzle-kit generate --config drizzle/userProvisioning.generate.config.ts`.

The generation config has no database URL and is not a migration runner. Apply only explicitly reviewed additive statements through the managed project SQL tool. Never run baseline or unrelated global schema changes as part of user provisioning. TiDB uses supported default transactions plus unique pending-email and stored-extension constraints; no unsupported SERIALIZABLE transaction option.
