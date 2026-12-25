import { Router } from "express";

export function createHealthRouter() {
  const router = Router();
  router.get("/", async (req, res) => {
    try {
      const db = req.app.locals.db;
      await db.query("SELECT 1 AS ok");
      res.json({
        status: "ok",
        service: "twiggy-genie-backend",
        database: "ok",
        simulatedCommerce: true,
        time: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: "error",
        service: "twiggy-genie-backend",
        database: "unavailable",
        time: new Date().toISOString(),
      });
    }
  });
  return router;
}
