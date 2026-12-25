import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // All /api calls are proxied to the Express backend (default port 4000).
    proxy: {
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET || "http://127.0.0.1:4000",
        changeOrigin: true,
      },
    },
    // Fee-free local dataset modules may still be imported by unit tests that
    // live inside the frontend root; keep the ../data allowance for them.
    fs: {
      allow: [".", projectRoot],
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.js"],
    css: false,
    restoreMocks: true,
    // Each spec loads the full dataset, so 14 isolated jsdom instances can
    // starve the CPU and trigger false timeout failures. vmThreads reuses one
    // jsdom environment per worker; a 15 s timeout covers slow CI machines.
    pool: "vmThreads",
    maxWorkers: 4,
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
