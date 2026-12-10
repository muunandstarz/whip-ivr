-- AvowPrint reusable company templates: reviewed additive DDL only.
-- REVIEW BEFORE APPLYING. Never execute from startup or use broad Drizzle push.
-- No seeds, invitations, profile changes, native document/history writes,
-- PDF rewrites, signing requests, tokens, snapshots, seals or backfill.
-- Existing avowprint_workspace_events stores actor/time CRUD activity.
-- MEDIUMTEXT safely holds up to 30,000 UTF-8 characters (application bound).
-- Management locks CURRENT member metadata before the template row, checks
-- creator / raw workspaceAdmin, then compares and CAS-writes the revision.
-- Using copies a checked revision's title/body; later edits cannot affect it.

CREATE TABLE IF NOT EXISTS avowprint_workspace_templates (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  title VARCHAR(256) NOT NULL,
  body MEDIUMTEXT NOT NULL,
  owner_user_id INT NOT NULL,
  revision INT NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  INDEX avow_workspace_templates_name_idx (name, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
