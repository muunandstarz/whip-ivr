-- REVIEW ONLY: explicit release operation, never application startup.
-- Exactly two additive side tables; no seeds, backfill or customer data writes.
-- Missing rows mean public/default false, revision 0. SQL failures deny access.
-- Existing native documents, revisions, PDFs, requests, invitations, source
-- snapshots, signing events, certificates and seals remain unchanged.
CREATE TABLE IF NOT EXISTS avowprint_workspace_document_privacy (
  document_id VARCHAR(36) NOT NULL PRIMARY KEY,
  owner_user_id INT NOT NULL,
  confidential BOOLEAN NOT NULL DEFAULT FALSE,
  revision INT NOT NULL DEFAULT 1,
  updated_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS avowprint_workspace_privacy_preferences (
  user_id INT NOT NULL PRIMARY KEY,
  confidential_by_default BOOLEAN NOT NULL DEFAULT FALSE,
  revision INT NOT NULL DEFAULT 1,
  updated_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Toggle lock order: native document FOR UPDATE, scope/tombstone current reads,
-- privacy row FOR UPDATE, compare revision, write sidecar and generic company audit.
-- Preference save and company create both lock the creator's users row before
-- reading own preference FOR UPDATE, serializing absent-row first preferences.
-- Only FUTURE company creations inherit true; no existing documents are changed.
-- Development/Preview cannot mutate privacy settings or create inherited-confidential
-- documents while the published old release does not enforce this metadata.
