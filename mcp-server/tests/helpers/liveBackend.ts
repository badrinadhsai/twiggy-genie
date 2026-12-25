/**
 * Helpers for live integration tests: start real instances of the existing
 * backend (Express + PostgreSQL) on ephemeral localhost ports, sign up real
 * users through HTTP, and run the MCP server against those backends.
 *
 * No database schema, migrations or dataset files are modified. Rows created
 * by tests are ordinary signup/cart/order rows produced through the public
 * API, with unique test email addresses.
 */
import { execFile, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { McpConfig } from "../../src/config/env.js";
import { HttpCommerceApi } from "../../src/services/commerceClient.js";
import { startTestMcpServer, type TestMcpServer } from "./mcpTestApp.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_DIR = path.resolve(HERE, "../../../backend");

export interface RunningBackend {
  url: string;
  port: number;
  logs(): string;
  stop(): Promise<void>;
}

export async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function waitForBackend(url: string, child: ChildProcessWithoutNullStreams, getLogs: () => string) {
  const deadline = Date.now() + 30_000;
  let exited = false;
  let exitCode: number | null = null;
  child.once("exit", (code) => {
    exited = true;
    exitCode = code;
  });
  while (Date.now() < deadline) {
    if (exited) {
      throw new Error(`Backend process exited early (code ${exitCode}).\n${getLogs()}`);
    }
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) {
        const body = (await response.json()) as { status?: string; database?: string };
        if (body.status === "ok" && body.database === "ok") return;
      }
    } catch {
      // not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for backend at ${url}.\n${getLogs()}`);
}

/**
 * Spawns the repository's existing backend (`backend/src/server.js`) against
 * the real PostgreSQL database configured in backend/.env, with an optional
 * environment override (for example a short confirmation/session TTL).
 */
export async function startBackend(envOverrides: Record<string, string> = {}): Promise<RunningBackend> {
  const port = await getFreePort();
  const child = spawn(process.execPath, ["src/server.js"], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      LOG_REQUESTS: "false",
      ...envOverrides,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let logs = "";
  const append = (chunk: Buffer) => {
    logs += chunk.toString("utf8");
    if (logs.length > 20_000) logs = logs.slice(-20_000);
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);

  const url = `http://127.0.0.1:${port}`;
  try {
    await waitForBackend(url, child, () => logs);
  } catch (error) {
    child.kill("SIGKILL");
    throw error;
  }

  return {
    url,
    port,
    logs: () => logs,
    async stop() {
      if (child.exitCode !== null || child.killed) return;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // already gone
          }
          resolve();
        }, 3_000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
        try {
          child.kill("SIGTERM");
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });
    },
  };
}

export interface SignedUpUser {
  token: string;
  expiresAt: string;
  user: { id: number; email: string };
  profile: {
    userId: number;
    name: string;
    email: string;
    city: string;
    address: string;
    diet: string;
    allergens: string[];
    budget: number;
  };
}

export interface SignupOptions {
  name?: string;
  email?: string;
  password?: string;
  city?: string;
  address?: string;
  diet?: "veg" | "nonveg" | "jain";
  allergens?: string[];
  budget?: number;
}

let userSequence = 0;

export function uniqueEmail(prefix = "mcp.it"): string {
  userSequence += 1;
  return `${prefix}.${Date.now()}.${process.pid}.${userSequence}.${randomBytes(3).toString("hex")}@example.com`;
}

/** Creates a real user through POST /api/auth/signup and returns its bearer token. */
export async function signup(backendUrl: string, options: SignupOptions = {}): Promise<SignedUpUser> {
  const response = await fetch(`${backendUrl}/api/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: options.name ?? "MCP Integration User",
      email: options.email ?? uniqueEmail(),
      password: options.password ?? "password123",
      city: options.city ?? "Pune",
      address: options.address ?? "1 Integration Test Road",
      diet: options.diet ?? "nonveg",
      allergens: options.allergens ?? [],
      budget: options.budget ?? 500,
    }),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Signup failed (${response.status}): ${text}`);
  }
  return JSON.parse(text) as SignedUpUser;
}

/**
 * Test-only helper: runs one parameterised SQL statement through the backend's
 * own database adapter. Used to expire rows created by a test with the
 * database clock, so expiry checks stay deterministic even when the local
 * machine clock differs from the database server clock.
 */
async function runBackendSql(sql: string, params: unknown[]): Promise<void> {
  const script = `
    import { loadConfig } from "./src/config/env.js";
    import { createPgDatabase } from "./src/database/pgDatabase.js";
    const db = createPgDatabase(loadConfig().databaseUrl, { max: 1 });
    try {
      await db.query(process.env.TEST_SQL, JSON.parse(process.env.TEST_SQL_PARAMS));
    } finally {
      await db.close();
    }
  `;
  await promisify(execFile)(process.execPath, ["--input-type=module", "-e", script], {
    cwd: BACKEND_DIR,
    env: { ...process.env, TEST_SQL: sql, TEST_SQL_PARAMS: JSON.stringify(params) },
  });
}

/** Marks the test user's session row as expired (database clock, test row only). */
export async function expireSessionRow(token: string): Promise<void> {
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await runBackendSql(
    "UPDATE sessions SET expires_at = NOW() - INTERVAL '1 second' WHERE token_hash = $1",
    [tokenHash],
  );
}

/** Marks one test confirmation row as expired (database clock, test row only). */
export async function expireConfirmationRow(confirmationId: string): Promise<void> {
  await runBackendSql(
    "UPDATE order_confirmations SET expires_at = NOW() - INTERVAL '1 second' WHERE confirmation_id = $1",
    [confirmationId],
  );
}

export async function logout(backendUrl: string, token: string): Promise<void> {
  const response = await fetch(`${backendUrl}/api/auth/logout`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: "{}",
  });
  if (!response.ok) throw new Error(`Logout failed (${response.status}): ${await response.text()}`);
}

/** Calls an existing backend endpoint with a bearer token (used for test setup/assertions). */
export async function backendJson<T = any>(
  backendUrl: string,
  method: string,
  pathName: string,
  token: string,
  body?: unknown,
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${backendUrl}${pathName}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body !== undefined || method !== "GET" ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed as T };
}

/** Starts an MCP HTTP app wired to a live backend through the real HTTP Commerce client. */
export async function startLiveMcp(
  backendUrl: string,
  configOverrides: Partial<McpConfig> = {},
): Promise<TestMcpServer> {
  const api = new HttpCommerceApi(backendUrl, 10_000);
  return startTestMcpServer(api, {
    logRequests: false,
    ...configOverrides,
  });
}
