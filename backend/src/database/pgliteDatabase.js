/**
 * Test/dev adapter backed by PGlite (PostgreSQL compiled to WebAssembly).
 * It speaks the same SQL dialect and the same adapter interface as the real
 * PostgreSQL adapter, so tests exercise the real migrations and queries without
 * needing a local PostgreSQL server. It is NOT used by the production server.
 */
export async function createPgliteDatabase(options = {}) {
  const { PGlite } = await import("@electric-sql/pglite");
  const pglite = new PGlite(options.dataDir);

  const wrap = {
    query: async (text, params = []) => {
      const result = await pglite.query(text, params);
      return {
        rows: result.rows,
        rowCount: result.affectedRows ?? result.rows?.length ?? 0,
      };
    },
    exec: async (sql) => {
      await pglite.exec(sql);
    },
  };

  let lock = Promise.resolve();

  return {
    dialect: "pglite",
    ...wrap,
    async transaction(fn) {
      // PGlite is a single connection: serialize transactions so concurrent
      // requests cannot interleave BEGIN/COMMIT blocks.
      const run = lock.then(async () => {
        await pglite.exec("BEGIN");
        try {
          const result = await fn(wrap);
          await pglite.exec("COMMIT");
          return result;
        } catch (error) {
          try {
            await pglite.exec("ROLLBACK");
          } catch {
            /* ignore rollback failure */
          }
          throw error;
        }
      });
      lock = run.catch(() => {});
      return run;
    },
    async close() {
      await pglite.close();
    },
  };
}
