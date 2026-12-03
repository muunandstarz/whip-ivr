-- REVIEW REQUIRED: additive Claims Academy run/attempt storage only.
-- Generated OFFLINE with drizzle-kit from drizzle/trainingSchema.ts, then reviewed.
-- The unchanged legacy training_completions CREATE was intentionally excluded.
-- No seed data, existing-table changes, destructive DDL, or live application performed.
CREATE TABLE `training_academy_runs` (
  `attempt_id` varchar(36) NOT NULL,
  `user_id` int NOT NULL,
  `module_id` varchar(80) NOT NULL,
  `version` varchar(64) NOT NULL,
  `slides` int NOT NULL,
  `quiz_total` int NOT NULL,
  `slide` int NOT NULL DEFAULT 0,
  `correct` int,
  `total` int,
  `passed` boolean,
  `started_at` bigint NOT NULL,
  `expires_at` bigint NOT NULL,
  `completed_at` bigint,
  `updated_at` bigint NOT NULL,
  CONSTRAINT `training_academy_runs_attempt_id` PRIMARY KEY (`attempt_id`)
);
--> statement-breakpoint
CREATE INDEX `academy_runs_account_module_version_idx`
  ON `training_academy_runs` (`user_id`, `module_id`, `version`);
--> statement-breakpoint
CREATE INDEX `academy_runs_account_started_idx`
  ON `training_academy_runs` (`user_id`, `started_at`);
