/** Production/dev server entry point: PostgreSQL + Express. */
import { loadConfig } from "./config/env.js";
import { createPgDatabase } from "./database/pgDatabase.js";
import { createApp } from "./app.js";

const config = loadConfig();

if (!config.databaseUrl) {
  console.error(
    [
      "DATABASE_URL is not set.",
      "1. Install PostgreSQL and create a database (see backend/README.md).",
      "2. Copy backend/.env.example to backend/.env and set DATABASE_URL.",
      "3. Run: npm run db:setup",
      "4. Start the API: npm start",
    ].join("\n"),
  );
  process.exit(1);
}

let db;
try {
  db = createPgDatabase(config.databaseUrl);
  await db.query("SELECT 1 AS ok");
} catch (error) {
  console.error(`Cannot connect to PostgreSQL: ${error.message}`);
  console.error("Check DATABASE_URL and make sure the PostgreSQL server is running.");
  process.exit(1);
}

const app = createApp({ db, config });
const host = process.env.HOST ?? "127.0.0.1";
const server = app.listen(config.port, host, () => {
  console.log(`Twiggy Genie API listening on http://${host}:${config.port}`);
  console.log("Commerce is simulated: no real payments, kitchens or delivery partners.");
});

async function shutdown(signal) {
  console.log(`${signal} received, shutting down…`);
  server.close(async () => {
    try {
      await db.close();
    } finally {
      process.exit(0);
    }
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
