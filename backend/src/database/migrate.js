/** Sequential SQL migration runner with a schema_migrations ledger table. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../migrations/", import.meta.url));

export async function runMigrations(db, { dir = MIGRATIONS_DIR } = {}) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = (await fs.readdir(dir))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const applied = await db.query("SELECT name FROM schema_migrations");
  const appliedNames = new Set(applied.rows.map((row) => row.name));
  const ran = [];

  for (const file of files) {
    if (appliedNames.has(file)) continue;
    const sql = await fs.readFile(path.join(dir, file), "utf8");
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    });
    ran.push(file);
  }

  return { applied: ran, skipped: files.filter((file) => appliedNames.has(file)) };
}
