-- AvowPrint shared flat folders: additive only, no seeds or document backfill.
-- REVIEW BEFORE APPLYING. Do not execute from startup or use broad Drizzle push.
-- Existing avowprint_workspace_events records folder activity independently of
-- native signing history. No changes to native PDFs, snapshots, revisions,
-- signing requests/events, certificates, seals, scope or sender ownership.
-- Absence of an assignment means Unfiled. document_id is uniquely assigned.
-- No cascading foreign keys: removing a folder can never delete native files.

CREATE TABLE IF NOT EXISTS avowprint_workspace_folders (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  owner_user_id INT NOT NULL,
  revision INT NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  INDEX avow_workspace_folders_name_idx (name, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS avowprint_workspace_file_folders (
  document_id VARCHAR(36) NOT NULL PRIMARY KEY,
  folder_id VARCHAR(36) NOT NULL,
  updated_by_user_id INT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  INDEX avow_workspace_file_folders_folder_idx (folder_id, document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Operational serialization contract (all in the same native SQL transaction):
-- move: native avowprint_documents row FOR UPDATE, current tombstone/scope reads,
--       discover assignment, source/target folder rows FOR UPDATE sorted by ID,
--       current assignment FOR UPDATE, compare expectedFolderId, mutate sidecar.
-- rename/remove: current administrator metadata, folder row FOR UPDATE, revision.
-- remove: first consistent live-company occupancy read AFTER folder lock;
--         reject nonempty, otherwise clean stale/tombstoned sidecars then folder.
-- create-with-folder: native document + permanent scope insertion, target folder
--                    FOR UPDATE, assignment insertion; any error rolls back ALL.
-- All paths preserve native document bytes/history. Do not add alternate direct
-- assignment writers that bypass the native-document/folder lock ordering.
