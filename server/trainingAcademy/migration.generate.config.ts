import { defineConfig } from "drizzle-kit";

/** Offline generation only. No credentials, no journal reuse, and never migrate
 * this scratch directory: it also contains the unchanged legacy table snapshot.
 */
export default defineConfig({
  schema: "./drizzle/trainingSchema.ts",
  out: process.env.ACADEMY_MIGRATION_SCRATCH_DIR || "/tmp/claims-academy-migration-review",
  dialect: "mysql",
});
