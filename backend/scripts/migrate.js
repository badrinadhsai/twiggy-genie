/** Runs pending SQL migrations against DATABASE_URL. */
import { loadConfig } from "../src/config/env.js";
import { createPgDatabase } from "../src/database/pgDatabase.js";
import { runMigrations } from "../src/database/migrate.js";

const config = loadConfig();
if (!config.databaseUrl) {
  console.error("DATABASE_URL is not set. See backend/README.md.");
  process.exit(1);
}
const db = createPgDatabase(config.databaseUrl);
try {
  const result = await runMigrations(db);
  console.log(`Migrations applied: ${result.applied.length ? result.applied.join(", ") : "none (already up to date)"}`);
  if (result.skipped.length) console.log(`Already applied: ${result.skipped.join(", ")}`);
} catch (error) {
  console.error(`Migration failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
