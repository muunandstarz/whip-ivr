-- MANUAL additive migration. Review/apply through managed SQL before APPLY cleanup.
-- No existing table can durably hold intake batch/status audit metadata: editable
-- intake notes are not an audit, and rental/mail/QA audits belong to other domains.
-- intake_id=0 is the batch manifest; positive IDs are per-source-intake events.
-- No caller, transcript, message, phone, or notes content is stored here.
CREATE TABLE IF NOT EXISTS `intake_status_audit` (
  `batch_id` varchar(96) NOT NULL,
  `intake_id` int NOT NULL,
  `cutoff_at` datetime(3) NOT NULL,
  `expected_count` int NOT NULL,
  `actor_user_id` int NOT NULL,
  `actor_role` varchar(16) NOT NULL,
  `applied_at` datetime(3) NOT NULL,
  `before_status` varchar(16) NULL,
  `after_status` varchar(16) NOT NULL,
  `reason` varchar(255) NOT NULL,
  `before_created_at` datetime(3) NULL,
  `before_updated_at` datetime(3) NULL,
  `before_callback_at` datetime(3) NULL,
  PRIMARY KEY (`batch_id`, `intake_id`),
  KEY `intake_status_audit_intake_idx` (`intake_id`, `applied_at`)
);
