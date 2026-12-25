/**
 * Repeatable database setup:
 *   1. Creates the target database if it does not exist (connects to "postgres").
 *   2. Runs all migrations.
 *   3. Imports the original competition dataset.
 *
 * Requires PostgreSQL to be installed and running. Never modifies data/*.
 */
import pg from "pg";
import { loadConfig } from "../src/config/env.js";
import { createPgDatabase } from "../src/database/pgDatabase.js";
import { runMigrations } from "../src/database/migrate.js";
import { importDataset } from "../src/services/datasetImport.js";

const config = loadConfig();
if (!config.databaseUrl) {
  console.error("DATABASE_URL is not set. Copy backend/.env.example to backend/.env first.");
  process.exit(1);
}

function quoteIdentifier(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

async function ensureDatabase() {
  const url = new URL(config.databaseUrl);
  const dbName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!dbName) throw new Error("DATABASE_URL must include a database name.");
  const adminUrl = new URL(config.databaseUrl);
  adminUrl.pathname = "/postgres";
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const existing = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (existing.rows.length === 0) {
      await client.query(`CREATE DATABASE ${quoteIdentifier(dbName)}`);
      console.log(`Created database ${dbName}.`);
    } else {
      console.log(`Database ${dbName} already exists.`);
    }
  } finally {
    await client.end();
  }
}

try {
  await ensureDatabase();
  const db = createPgDatabase(config.databaseUrl);
  try {
    const migrations = await runMigrations(db);
    console.log(`Migrations applied: ${migrations.applied.length ? migrations.applied.join(", ") : "none"}`);
    const report = await importDataset(db);
    console.log(
      `Imported restaurants: ${report.restaurants.imported} (inserted ${report.restaurants.inserted}, updated ${report.restaurants.updated}, rejected ${report.restaurants.rejected.length})`,
    );
    console.log(
      `Imported dishes: ${report.dishes.imported} (inserted ${report.dishes.inserted}, updated ${report.dishes.updated}, rejected ${report.dishes.rejected.length})`,
    );
    if (report.restaurants.rejected.length || report.dishes.rejected.length || report.verification.orphanDishes > 0) {
      console.error("Dataset verification failed. Inspect the report with: npm run db:import");
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
} catch (error) {
  console.error(`Database setup failed: ${error.message}`);
  console.error("Make sure PostgreSQL is installed and running, and DATABASE_URL is correct.");
  process.exitCode = 1;
}
