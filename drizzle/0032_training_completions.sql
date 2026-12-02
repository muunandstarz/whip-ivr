-- REVIEW REQUIRED: additive training storage only; do not apply until approved.
-- Generated from drizzle/trainingSchema.ts in an isolated directory, then reviewed.
-- No completion state is seeded and no existing table or record is modified.
CREATE TABLE `training_completions` (
  `user_id` int NOT NULL,
  `module_id` varchar(80) NOT NULL,
  `complete` boolean NOT NULL DEFAULT false,
  `completed_at` bigint,
  `updated_at` bigint NOT NULL,
  CONSTRAINT `training_completions_user_id_module_id_pk` PRIMARY KEY (`user_id`, `module_id`)
);
