/**
 * Intents view backed by /data/intents.json (competition dataset).
 *
 * Each record has the original schema:
 *   { id, profile: { diet, allergens, city, budget? }, text, expect: {...} }
 *
 * Intents are preserved verbatim and exported for the data layer, documentation
 * and legacy scripted-engine tests. That legacy engine (kept only for tests)
 * does not call an LLM; it reads profiles directly and is exercised against
 * these prompts in genieEngine.test.js. The live Genie page uses the AI agent.
 */
import { RAW_INTENTS } from "./dataset";

export const INTENTS = RAW_INTENTS;

export const INTENTS_BY_ID = Object.fromEntries(INTENTS.map((intent) => [intent.id, intent]));

export function getIntentById(id) {
  return INTENTS_BY_ID[id] ?? null;
}
