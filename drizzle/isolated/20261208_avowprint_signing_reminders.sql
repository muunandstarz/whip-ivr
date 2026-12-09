-- Additive reminder metadata only. Review/apply separately; never alters signing evidence.
-- Not automatically applied by application runtime or tests; apply after schema review.
CREATE TABLE IF NOT EXISTS `avowprint_signing_reminders` (
  `id` varchar(36) NOT NULL,
  `request_id` varchar(36) NOT NULL,
  `recipient_id` varchar(80) NOT NULL,
  `schedule_cron_task_uid` varchar(65) DEFAULT NULL,
  `status` enum('scheduled','paused','completed','cancelled') NOT NULL,
  `next_at` bigint DEFAULT NULL,
  `repeat_days` int NOT NULL,
  `revision` int NOT NULL,
  `updated_at` bigint NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `avow_sign_reminder_recipient_uq` (`request_id`,`recipient_id`),
  UNIQUE KEY `avow_sign_reminder_task_uq` (`schedule_cron_task_uid`)
);
