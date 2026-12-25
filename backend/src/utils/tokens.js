/** Opaque bearer tokens. Only the SHA-256 hash is stored in the database. */
import { createHash, randomBytes } from "node:crypto";

export function generateToken() {
  return randomBytes(32).toString("hex");
}

export function hashToken(token) {
  return createHash("sha256").update(String(token ?? "")).digest("hex");
}
