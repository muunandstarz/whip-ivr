-- REVIEWED RELEASE OPERATION ONLY. Never application startup.
-- Encrypted temporary sidecars only. No customer seeds/backfill or native changes.
CREATE TABLE IF NOT EXISTS avowprint_upload_quota (
  id INT NOT NULL PRIMARY KEY
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS avowprint_upload_sessions (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  document_id VARCHAR(36) NOT NULL,
  actor_key VARCHAR(96) NOT NULL,
  manifest JSON NOT NULL,
  size INT NOT NULL,
  status VARCHAR(16) NOT NULL,
  expires_at BIGINT NOT NULL,
  committed_revision INT NULL,
  INDEX avow_upload_expiry (expires_at),
  INDEX avow_upload_actor (actor_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS avowprint_upload_chunks (
  session_id VARCHAR(36) NOT NULL,
  chunk_index INT NOT NULL,
  ciphertext MEDIUMTEXT NOT NULL,
  size INT NOT NULL,
  sha256 VARCHAR(64) NOT NULL,
  PRIMARY KEY (session_id, chunk_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
