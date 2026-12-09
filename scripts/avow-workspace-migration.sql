CREATE TABLE IF NOT EXISTS avowprint_workspace_members (
  user_id INT NOT NULL PRIMARY KEY,
  claims_access BOOLEAN NOT NULL DEFAULT FALSE,
  workspace_role ENUM('none','member','admin') NOT NULL DEFAULT 'none',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  profile_name VARCHAR(128) NOT NULL DEFAULT '',
  title VARCHAR(128) NOT NULL DEFAULT '',
  revision INT NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  INDEX avow_workspace_members_role_idx (workspace_role, active)
);
CREATE TABLE IF NOT EXISTS avowprint_workspace_invitations (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(320) NOT NULL,
  name VARCHAR(128) NOT NULL,
  token_hash VARCHAR(64) NOT NULL,
  active_email VARCHAR(320) NULL,
  issuer_user_id INT NOT NULL,
  status ENUM('pending','accepted','revoked','failed','uncertain') NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  accepted_user_id INT NULL,
  accepted_at BIGINT NULL,
  revision INT NOT NULL DEFAULT 1,
  UNIQUE INDEX avow_workspace_invitation_active_email_uq (active_email),
  INDEX avow_workspace_invite_email_idx (email, status),
  INDEX avow_workspace_invite_hash_idx (token_hash)
);
CREATE TABLE IF NOT EXISTS avowprint_workspace_documents (
  document_id VARCHAR(36) NOT NULL PRIMARY KEY,
  owner_user_id INT NOT NULL,
  created_at BIGINT NOT NULL,
  INDEX avow_workspace_docs_owner_idx (owner_user_id, created_at)
);
CREATE TABLE IF NOT EXISTS avowprint_workspace_events (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  actor_user_id INT NOT NULL,
  target_id VARCHAR(128) NOT NULL,
  action VARCHAR(48) NOT NULL,
  description TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  INDEX avow_workspace_events_created_idx (created_at)
);
