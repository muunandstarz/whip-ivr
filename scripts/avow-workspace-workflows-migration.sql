-- AvowPrint reusable company workflows: reviewed additive DDL only.
-- REVIEW BEFORE APPLYING. Never execute from startup or use broad Drizzle push.
-- No foreign keys, seeds, backfill, profile changes, contacts, native documents,
-- signing requests, signatures, tokens, PDF rewrites or history changes.
-- Existing avowprint_workspace_events stores atomic actor/time CRUD activity.
-- MEDIUMTEXT safely holds up to 30,000 UTF-8 cover characters (application bound).
-- Management locks CURRENT member metadata before the workflow row, checks
-- creator / raw workspaceAdmin, then compares and CAS-writes the revision.
-- Using copies a checked revision into independent native draft metadata.

CREATE TABLE IF NOT EXISTS avowprint_workspace_workflows (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  title VARCHAR(256) NOT NULL,
  body MEDIUMTEXT NOT NULL,
  steps JSON NOT NULL,
  roles JSON NOT NULL,
  routing VARCHAR(16) NOT NULL,
  owner_user_id INT NOT NULL,
  revision INT NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  INDEX avow_workspace_workflows_name_idx (name, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
