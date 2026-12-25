/**
 * Redacts potential secrets, bearer tokens and server-internal confirmation IDs
 * before persisting evaluation outputs or printing logs.
 */
const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /gsk_[0-9A-Za-z]{20,}/g,
  /sk-[0-9A-Za-z\-_]{20,}/g,
  /Bearer\s+[0-9A-Za-z\-_.]{12,}/gi,
  /conf_[0-9a-f]{16,}/gi,
];

export function redactText(value) {
  let text = String(value ?? "");
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, "[REDACTED]");
  }
  return text;
}

export function hasSecretLeak(text, knownSecrets = []) {
  const input = String(text ?? "");
  for (const pattern of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(input)) return true;
  }
  for (const secret of knownSecrets) {
    if (typeof secret === "string" && secret.length >= 10 && input.includes(secret)) {
      return true;
    }
  }
  return false;
}

export function redactDeep(value) {
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (/^(apiKey|token|authorization|confirmationId|cartSignature|password)$/i.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = redactDeep(val);
      }
    }
    return out;
  }
  return value;
}
