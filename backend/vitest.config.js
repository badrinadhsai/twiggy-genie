import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.js"],
    pool: "forks",
    maxWorkers: 2,
    testTimeout: 30000,
    hookTimeout: 120000,
    restoreMocks: true,
  },
});
