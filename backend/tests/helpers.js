import request from "supertest";
import { createPgliteDatabase } from "../src/database/pgliteDatabase.js";
import { runMigrations } from "../src/database/migrate.js";
import { importDataset } from "../src/services/datasetImport.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";

let userCounter = 0;

/** Isolated PostgreSQL-compatible test database + Express app. */
export async function createTestContext(configOverrides = {}, appOverrides = {}) {
  const db = await createPgliteDatabase();
  await runMigrations(db);
  const importReport = await importDataset(db);
  const config = loadConfig({
    nodeEnv: "test",
    databaseUrl: "",
    logRequests: false,
    corsOrigins: ["http://localhost:5173"],
    confirmationTtlSeconds: 600,
    ...configOverrides,
  });
  const app = createApp({ db, config, ...appOverrides });
  return {
    app,
    db,
    config,
    importReport,
    async close() {
      await db.close();
    },
  };
}

export function uniqueEmail(prefix = "user") {
  userCounter += 1;
  return `${prefix}.${userCounter}.${Date.now()}@example.com`;
}

export async function signupUser(app, overrides = {}) {
  const body = {
    name: "Test User",
    email: uniqueEmail(),
    password: "password123",
    city: "Pune",
    address: "12 Test Street, Pune 411001",
    diet: "nonveg",
    allergens: [],
    budget: 500,
    ...overrides,
  };
  const response = await request(app).post("/api/auth/signup").send(body);
  return {
    response,
    body,
    token: response.body.token,
    auth: response.body.token ? `Bearer ${response.body.token}` : null,
    user: response.body.user,
    profile: response.body.profile,
  };
}

export async function addToCart(app, auth, dishId, quantity = 1, extra = {}) {
  return request(app)
    .post("/api/cart/items")
    .set("Authorization", auth)
    .send({ dishId, quantity, ...extra });
}

export async function previewOrder(app, auth, body = {}) {
  return request(app).post("/api/orders/preview").set("Authorization", auth).send(body);
}

export async function placeOrder(app, auth, body) {
  return request(app).post("/api/orders").set("Authorization", auth).send(body);
}
