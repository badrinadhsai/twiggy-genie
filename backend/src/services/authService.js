/** M1: signup, login, logout, session lookup and profile management. */
import { badRequest, conflict, unauthorized, notFound } from "../utils/errors.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import { generateToken, hashToken } from "../utils/tokens.js";
import { normalizeAllergenList } from "../utils/allergens.js";
import { toProfile } from "../utils/serializers.js";

function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

async function createSession(db, userId, config) {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + config.sessionTtlHours * 60 * 60 * 1000);
  await db.query(
    "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)",
    [userId, tokenHash, expiresAt.toISOString()],
  );
  return { token, expiresAt: expiresAt.toISOString() };
}

async function loadUserWithProfile(db, userId) {
  const result = await db.query(
    `SELECT u.id, u.email, u.created_at, p.user_id, p.name, p.address, p.city,
            p.diet, p.allergens, p.budget, p.updated_at
     FROM users u JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = $1`,
    [userId],
  );
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  return {
    user: { id: Number(row.id), email: row.email, createdAt: row.created_at },
    profile: toProfile(row, row.email),
  };
}

export async function signup(db, input, config) {
  const email = normalizeEmail(input.email);
  const existing = await db.query("SELECT id FROM users WHERE email = $1", [email]);
  if (existing.rows.length > 0) {
    throw conflict("EMAIL_EXISTS", "An account with this email already exists.");
  }
  const passwordHash = await hashPassword(input.password);
  const { allergens, unknown } = normalizeAllergenList(input.allergens ?? []);
  if (unknown.length > 0) {
    throw badRequest("VALIDATION_ERROR", "Unknown allergen keys.", { unknown });
  }

  try {
    return await db.transaction(async (tx) => {
      const userResult = await tx.query(
        "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, created_at",
        [email, passwordHash],
      );
      const user = userResult.rows[0];
      await tx.query(
        `INSERT INTO user_profiles (user_id, name, address, city, diet, allergens, budget)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          user.id,
          input.name,
          input.address ?? "",
          input.city ?? "Bengaluru",
          input.diet ?? "nonveg",
          allergens,
          input.budget ?? 500,
        ],
      );
      const session = await createSession(tx, user.id, config);
      const loaded = await loadUserWithProfile(tx, user.id);
      return {
        token: session.token,
        tokenType: "Bearer",
        expiresAt: session.expiresAt,
        user: loaded.user,
        profile: loaded.profile,
      };
    });
  } catch (error) {
    // Database unique constraint is the final guard against concurrent signups.
    if (error?.code === "23505") {
      throw conflict("EMAIL_EXISTS", "An account with this email already exists.");
    }
    throw error;
  }
}

export async function login(db, input, config) {
  const email = normalizeEmail(input.email);
  const result = await db.query(
    "SELECT id, email, password_hash, created_at FROM users WHERE email = $1",
    [email],
  );
  const row = result.rows[0];
  // Always run a hash verification to keep timing similar for unknown emails.
  const storedHash =
    row?.password_hash ??
    "scrypt$16384$8$1$00000000000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";
  const valid = await verifyPassword(input.password, storedHash);
  if (!row || !valid) {
    throw unauthorized("Email or password is incorrect.");
  }
  const session = await createSession(db, row.id, config);
  const loaded = await loadUserWithProfile(db, row.id);
  return {
    token: session.token,
    tokenType: "Bearer",
    expiresAt: session.expiresAt,
    user: loaded.user,
    profile: loaded.profile,
  };
}

export async function logout(db, token) {
  const tokenHash = hashToken(token);
  await db.query(
    "UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL",
    [tokenHash],
  );
  return { ok: true };
}

/** Resolves a raw bearer token to { user, profile, sessionId } or null. */
export async function getSessionUser(db, token) {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const result = await db.query(
    `SELECT s.id AS session_id, s.expires_at,
            u.id, u.email, u.created_at,
            p.user_id, p.name, p.address, p.city, p.diet, p.allergens, p.budget, p.updated_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     JOIN user_profiles p ON p.user_id = u.id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()`,
    [tokenHash],
  );
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  return {
    sessionId: Number(row.session_id),
    user: { id: Number(row.id), email: row.email, createdAt: row.created_at },
    profile: toProfile(row, row.email),
  };
}

export async function getProfile(db, userId) {
  const loaded = await loadUserWithProfile(db, userId);
  if (!loaded) throw notFound("USER_NOT_FOUND", "User profile not found.");
  return loaded.profile;
}

export async function updateProfile(db, userId, patch) {
  const current = await getProfile(db, userId);
  const next = {
    name: patch.name ?? current.name,
    address: patch.address ?? current.address,
    city: patch.city ?? current.city,
    diet: patch.diet ?? current.diet,
    allergens: patch.allergens !== undefined ? patch.allergens : current.allergens,
    budget: patch.budget ?? current.budget,
  };
  const { allergens, unknown } = normalizeAllergenList(next.allergens);
  if (unknown.length > 0) {
    throw badRequest("VALIDATION_ERROR", "Unknown allergen keys.", { unknown });
  }
  const result = await db.query(
    `UPDATE user_profiles
     SET name = $2, address = $3, city = $4, diet = $5, allergens = $6, budget = $7, updated_at = NOW()
     WHERE user_id = $1
     RETURNING user_id, name, address, city, diet, allergens, budget, updated_at`,
    [userId, next.name, next.address, next.city, next.diet, allergens, next.budget],
  );
  return toProfile(result.rows[0], current.email);
}
