CREATE TABLE IF NOT EXISTS avow_google_identities (
  sub VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  user_id INT NOT NULL,
  email VARCHAR(320) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  hd VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_signed_in TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE INDEX avow_google_identities_user_id_uq (user_id),
  INDEX avow_google_identities_email_idx (email)
);

CREATE TABLE IF NOT EXISTS avow_google_states (
  state_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  expires_at BIGINT NOT NULL,
  consumed_at BIGINT NULL,
  INDEX avow_google_states_expiry_idx (expires_at)
);
