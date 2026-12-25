/**
 * Loads and verifies the original competition intents from data/intents.json.
 * Never modifies the file or invents replacement intents.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_INTENTS_PATH = path.resolve(MODULE_DIR, "../../data/intents.json");
export const EXPECTED_INTENTS_SHA256 =
  "9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc";
export const EXPECTED_INTENTS_COUNT = 40;

export function loadIntents({ filePath = DEFAULT_INTENTS_PATH, verifyHash = true } = {}) {
  const raw = readFileSync(filePath);
  const sha256 = createHash("sha256").update(raw).digest("hex");
  const intents = JSON.parse(raw.toString("utf8"));

  if (!Array.isArray(intents)) {
    throw new Error(`Expected an array in ${filePath}`);
  }
  if (verifyHash && sha256 !== EXPECTED_INTENTS_SHA256) {
    throw new Error(
      `data/intents.json checksum mismatch: expected ${EXPECTED_INTENTS_SHA256}, got ${sha256}`,
    );
  }
  if (verifyHash && intents.length !== EXPECTED_INTENTS_COUNT) {
    throw new Error(
      `Expected ${EXPECTED_INTENTS_COUNT} original intents, found ${intents.length}`,
    );
  }

  for (const intent of intents) {
    if (!Number.isInteger(intent?.id) || typeof intent?.text !== "string") {
      throw new Error(`Malformed intent record: ${JSON.stringify(intent)}`);
    }
    if (!intent.profile || typeof intent.profile !== "object") {
      throw new Error(`Intent ${intent.id} is missing profile.`);
    }
    if (!intent.expect || typeof intent.expect !== "object") {
      throw new Error(`Intent ${intent.id} is missing expect.`);
    }
  }

  return { intents, sha256, count: intents.length, filePath };
}

/**
 * Parses a comma/range spec such as "1-13" or "1,3,6,10" into sorted unique IDs.
 */
export function parseIdSpec(spec) {
  if (!spec || typeof spec !== "string") return null;
  const ids = new Set();
  for (const part of spec.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(trimmed);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) {
        throw new Error(`Invalid ID range: "${trimmed}"`);
      }
      for (let id = start; id <= end; id += 1) ids.add(id);
    } else if (/^\d+$/.test(trimmed)) {
      ids.add(Number(trimmed));
    } else {
      throw new Error(`Invalid ID selector: "${trimmed}"`);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

export function selectIntents(intents, { ids = null, limit = null } = {}) {
  let selected = [...intents];
  if (Array.isArray(ids) && ids.length > 0) {
    const wanted = new Set(ids);
    selected = selected.filter((intent) => wanted.has(intent.id));
  }
  if (Number.isInteger(limit) && limit > 0) {
    selected = selected.slice(0, limit);
  }
  return selected;
}
