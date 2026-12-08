-- Applied via parent-managed SQL at 2026-12-08T01:03:03Z: six additive native signing tables and two indexes only.
-- Generated in isolation with drizzle-kit; no baseline journal changes, seeds, keys, signing or emails.
CREATE TABLE `avowprint_signing_deliveries` (
	`id` varchar(36) NOT NULL,
	`request_id` varchar(36) NOT NULL,
	`recipient_id` varchar(80) NOT NULL,
	`kind` enum('invitation','completion','sender_completion') NOT NULL,
	`status` enum('pending','accepted','failed','uncertain') NOT NULL,
	`attempts` int NOT NULL,
	`message_id` varchar(256),
	`last_attempt_at` bigint,
	CONSTRAINT `avowprint_signing_deliveries_id` PRIMARY KEY(`id`),
	CONSTRAINT `avow_sign_delivery_uq` UNIQUE(`request_id`,`recipient_id`,`kind`)
);
--> statement-breakpoint
CREATE TABLE `avowprint_signing_events` (
	`id` varchar(36) NOT NULL,
	`request_id` varchar(36) NOT NULL,
	`type` varchar(64) NOT NULL,
	`occurred_at` bigint NOT NULL,
	`description` text NOT NULL,
	`recipient_id` varchar(80),
	`ip` varchar(128),
	CONSTRAINT `avowprint_signing_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `avowprint_signing_keys` (
	`id` varchar(36) NOT NULL,
	`encrypted` text NOT NULL,
	`material_sha256` varchar(64) NOT NULL,
	`material_size` int NOT NULL,
	`certificate_pem` text NOT NULL,
	`fingerprint` varchar(128) NOT NULL,
	`trust` enum('self-issued','organization-configured') NOT NULL,
	`created_at` bigint NOT NULL,
	`expires_at` bigint NOT NULL,
	`created_by_user_id` int NOT NULL,
	CONSTRAINT `avowprint_signing_keys_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `avowprint_signing_recipients` (
	`id` varchar(36) NOT NULL,
	`request_id` varchar(36) NOT NULL,
	`recipient_id` varchar(80) NOT NULL,
	`signer` json NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`token_encrypted` text NOT NULL,
	`revoked_at` bigint,
	CONSTRAINT `avowprint_signing_recipients_id` PRIMARY KEY(`id`),
	CONSTRAINT `avow_sign_token_hash_uq` UNIQUE(`token_hash`),
	CONSTRAINT `avow_sign_recipient_uq` UNIQUE(`request_id`,`recipient_id`)
);
--> statement-breakpoint
CREATE TABLE `avowprint_signing_requests` (
	`id` varchar(36) NOT NULL,
	`document_id` varchar(36) NOT NULL,
	`version_id` varchar(36) NOT NULL,
	`owner_user_id` int NOT NULL,
	`snapshot` json NOT NULL,
	`status` enum('active','completing','completed','declined','voided') NOT NULL,
	`key_id` varchar(36) NOT NULL,
	`created_at` bigint NOT NULL,
	`expires_at` bigint NOT NULL,
	`completed_at` bigint,
	`completed` json,
	`audit` json,
	`certificate_fingerprint` varchar(128),
	CONSTRAINT `avowprint_signing_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `avow_sign_request_version_uq` UNIQUE(`document_id`,`version_id`)
);
--> statement-breakpoint
CREATE TABLE `avowprint_signing_submissions` (
	`id` varchar(36) NOT NULL,
	`request_id` varchar(36) NOT NULL,
	`recipient_id` varchar(80) NOT NULL,
	`evidence` json NOT NULL,
	`receipt_sha256` varchar(64) NOT NULL,
	`signed_at` bigint NOT NULL,
	CONSTRAINT `avowprint_signing_submissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `avow_sign_submission_uq` UNIQUE(`request_id`,`recipient_id`)
);
--> statement-breakpoint
CREATE INDEX `avow_sign_event_request_idx` ON `avowprint_signing_events` (`request_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `avow_sign_request_document_idx` ON `avowprint_signing_requests` (`document_id`,`created_at`);