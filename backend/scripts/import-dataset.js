/** Imports the original competition dataset (data/*.json) into PostgreSQL. */
import { loadConfig } from "../src/config/env.js";
import { createPgDatabase } from "../src/database/pgDatabase.js";
import { runMigrations } from "../src/database/migrate.js";
import { importDataset } from "../src/services/datasetImport.js";

const config = loadConfig();
if (!config.databaseUrl) {
  console.error("DATABASE_URL is not set. See backend/README.md.");
  process.exit(1);
}
const db = createPgDatabase(config.databaseUrl);
try {
  await runMigrations(db);
  const report = await importDataset(db);
  console.log(JSON.stringify(report, null, 2));
  if (report.restaurants.rejected.length || report.dishes.rejected.length) {
    console.error("Some dataset records were rejected; see the report above.");
    process.exitCode = 1;
  }
  if (report.verification.orphanDishes > 0) {
    console.error("Foreign-key verification failed: orphan dishes exist.");
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`Dataset import failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
