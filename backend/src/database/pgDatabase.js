/** Production PostgreSQL adapter using node-postgres (`pg`) with a connection pool. */
import pg from "pg";

const { Pool } = pg;

export function createPgDatabase(connectionString, options = {}) {
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Copy backend/.env.example to backend/.env and set DATABASE_URL to your PostgreSQL connection string.",
    );
  }
  const pool = new Pool({ connectionString, max: options.max ?? 10 });
  pool.on("error", (error) => {
    // Do not crash the process on an idle client error; log it for operators.
    console.error("[db] idle client error:", error.message);
  });

  const wrap = (client) => ({
    query: async (text, params = []) => {
      const result = await client.query(text, params);
      return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
    },
    exec: async (sql) => {
      await client.query(sql);
    },
  });

  return {
    dialect: "postgres",
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(wrap(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          /* ignore rollback failure */
        }
        throw error;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}
