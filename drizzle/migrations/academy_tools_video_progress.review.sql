-- REVIEW/APPLICATION REQUIRED. Generated from the Tools schema delta only.
-- Confirmed by offline drizzle-kit two-snapshot generation (original HEAD schema
-- then current typed schema) in /home/ubuntu/academy-tools-migration-review.
-- Generated delta: ALTER TABLE `training_academy_runs` ADD `video_progress` json;
-- Never executed by the implementation agent. No seeds, updates or history deletion.
-- Existing training_academy_runs attempts remain unchanged (NULL metadata).
-- Apply once after confirming this column is absent; do not run full db:push.
ALTER TABLE `training_academy_runs` ADD COLUMN `video_progress` json NULL;
