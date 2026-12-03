import { archiveHistoricalIntakes } from "../server/intakeArchive";
import { createIntakeArchiveStore } from "../server/intakeArchiveStore";

async function main() {
  // No dotenv import: credentials must come from the authorized execution
  // environment. Do not print environment variables, customer content, or SQL.
  const args = process.argv.slice(2);
  if (
    args.some(arg => !["--dry-run", "--apply"].includes(arg)) ||
    (args.includes("--apply") && args.includes("--dry-run"))
  )
    throw new Error("Use --dry-run (default) OR --apply");
  const apply = args.includes("--apply");
  const env = process.env;
  for (const key of [
    "INTAKE_ARCHIVE_BATCH_ID",
    "INTAKE_ARCHIVE_CUTOFF",
    "INTAKE_ARCHIVE_EXPECTED_COUNT",
    "INTAKE_ARCHIVE_ACTOR_USER_ID",
  ])
    if (!env[key])
      throw new Error(`Missing required environment variable ${key}`);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(
      env.INTAKE_ARCHIVE_CUTOFF!
    )
  )
    throw new Error(
      "INTAKE_ARCHIVE_CUTOFF must be an exact UTC ISO timestamp ending Z"
    );
  if (
    !/^\d+$/.test(env.INTAKE_ARCHIVE_EXPECTED_COUNT!) ||
    !/^[1-9]\d*$/.test(env.INTAKE_ARCHIVE_ACTOR_USER_ID!)
  )
    throw new Error("Expected count and actor must be canonical integers");
  if (
    apply &&
    env.INTAKE_ARCHIVE_CONFIRM !== "CLOSE_OLD_OPEN_INTAKES_WITHOUT_CALLBACK"
  )
    throw new Error(
      "Apply requires explicit INTAKE_ARCHIVE_CONFIRM=CLOSE_OLD_OPEN_INTAKES_WITHOUT_CALLBACK"
    );
  const store = await createIntakeArchiveStore();
  const result = await archiveHistoricalIntakes(store, {
    batchId: env.INTAKE_ARCHIVE_BATCH_ID!,
    cutoff: new Date(env.INTAKE_ARCHIVE_CUTOFF!),
    expectedCount: Number(env.INTAKE_ARCHIVE_EXPECTED_COUNT),
    actorUserId: Number(env.INTAKE_ARCHIVE_ACTOR_USER_ID),
    apply,
  });
  console.log(JSON.stringify(result, null, 2));
}
main()
  .then(() => process.exit(0))
  .catch(error => {
    // Never log a driver object or full SQL (which may contain credentials).
    console.error(
      `Intake archive aborted: ${error instanceof Error ? error.message.split("\n")[0] : "Unknown error"}`
    );
    process.exit(1);
  });
