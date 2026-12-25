import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "../backend/node_modules/vitest/dist/config.js";

const evalsDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    root: evalsDir,
    environment: "node",
    include: ["tests/**/*.test.js"],
    pool: "forks",
    maxWorkers: 1,
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
