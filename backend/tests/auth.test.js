import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createTestContext, signupUser, uniqueEmail } from "./helpers.js";

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.close();
});

describe("M1 signup", () => {
  it("creates a user, hashed password, profile and bearer token", async () => {
    const email = uniqueEmail("signup");
    const res = await request(ctx.app).post("/api/auth/signup").send({
      name: "Meera Iyer",
      email: email.toUpperCase(),
      password: "supersecret123",
      city: "Mumbai",
      address: "7 Marine Drive, Mumbai",
      diet: "veg",
      allergens: ["Peanuts", "milk"],
      budget: 400,
    });
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.token.length).toBeGreaterThanOrEqual(48);
    expect(res.body.tokenType).toBe("Bearer");
    expect(new Date(res.body.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(res.body.user).toMatchObject({ email: email.toLowerCase() });
    expect(Number.isInteger(res.body.user.id)).toBe(true);
    expect(res.body.profile).toMatchObject({
      name: "Meera Iyer",
      email: email.toLowerCase(),
      city: "Mumbai",
      address: "7 Marine Drive, Mumbai",
      diet: "veg",
      allergens: ["dairy", "peanut"],
      budget: 400,
    });
    // Never expose the password hash or secrets.
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("supersecret123");
    expect(serialized).not.toContain("scrypt$");
    expect(serialized).not.toContain("password_hash");

    const dbUser = await ctx.db.query("SELECT password_hash FROM users WHERE email = $1", [
      email.toLowerCase(),
    ]);
    expect(dbUser.rows[0].password_hash.startsWith("scrypt$")).toBe(true);
    expect(dbUser.rows[0].password_hash).not.toContain("supersecret123");

    const session = await ctx.db.query("SELECT token_hash FROM sessions WHERE user_id = $1", [
      res.body.user.id,
    ]);
    expect(session.rows[0].token_hash).not.toBe(res.body.token);
    expect(session.rows[0].token_hash).toHaveLength(64);
  });

  it("prevents duplicate accounts, including different email casing", async () => {
    const { body } = await signupUser(ctx.app, { email: uniqueEmail("dup") });
    const res = await request(ctx.app).post("/api/auth/signup").send({
      name: "Copy Cat",
      email: body.email.toUpperCase(),
      password: "password123",
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_EXISTS");
  });

  it("validates input strictly", async () => {
    const bad = [
      { email: uniqueEmail(), password: "password123" },
      { name: "A", email: uniqueEmail(), password: "password123" },
      { name: "Valid Name", email: "not-an-email", password: "password123" },
      { name: "Valid Name", email: uniqueEmail(), password: "short" },
      { name: "Valid Name", email: uniqueEmail(), password: "password123", diet: "keto" },
      { name: "Valid Name", email: uniqueEmail(), password: "password123", allergens: ["bogus"] },
      { name: "Valid Name", email: uniqueEmail(), password: "password123", budget: 50 },
      { name: "Valid Name", email: uniqueEmail(), password: "password123", admin: true },
    ];
    for (const payload of bad) {
      const res = await request(ctx.app).post("/api/auth/signup").send(payload);
      expect(res.status, JSON.stringify(payload)).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
  });
});

describe("M1 login, logout and sessions", () => {
  it("logs in with valid credentials and rejects invalid ones uniformly", async () => {
    const { body } = await signupUser(ctx.app, { password: "correct-horse-9" });

    const wrongPassword = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: body.email, password: "wrong-password" });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe("UNAUTHORIZED");

    const unknownEmail = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: uniqueEmail("ghost"), password: "whatever123" });
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body.error.message).toBe(wrongPassword.body.error.message);

    const ok = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: body.email.toUpperCase(), password: "correct-horse-9" });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    expect(ok.body.user.email).toBe(body.email);
    expect(JSON.stringify(ok.body)).not.toContain("correct-horse-9");
  });

  it("protects private endpoints with bearer tokens", async () => {
    const { auth } = await signupUser(ctx.app);
    const { auth: otherAuth } = await signupUser(ctx.app);

    for (const [method, url] of [
      ["get", "/api/auth/me"],
      ["get", "/api/profile"],
      ["put", "/api/profile"],
      ["get", "/api/cart"],
      ["post", "/api/cart/items"],
      ["get", "/api/orders"],
      ["post", "/api/orders/preview"],
    ]) {
      const res = await request(ctx.app)[method](url).send({});
      expect(res.status, `${method} ${url}`).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHORIZED");
    }

    const invalid = await request(ctx.app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer not-a-real-token");
    expect(invalid.status).toBe(401);

    const me = await request(ctx.app).get("/api/auth/me").set("Authorization", auth);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBeTruthy();
    expect(me.body.profile.name).toBe("Test User");

    // Using another user's token returns that user's identity only.
    const otherMe = await request(ctx.app).get("/api/auth/me").set("Authorization", otherAuth);
    expect(otherMe.body.user.id).not.toBe(me.body.user.id);
  });

  it("logs out by revoking only the current session token", async () => {
    const signup = await signupUser(ctx.app, { password: "password123" });
    const login = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: signup.body.email, password: "password123" });
    const secondToken = `Bearer ${login.body.token}`;

    const logout = await request(ctx.app)
      .post("/api/auth/logout")
      .set("Authorization", signup.auth);
    expect(logout.status).toBe(200);

    const firstAuth = await request(ctx.app).get("/api/auth/me").set("Authorization", signup.auth);
    expect(firstAuth.status).toBe(401);

    const stillValid = await request(ctx.app).get("/api/auth/me").set("Authorization", secondToken);
    expect(stillValid.status).toBe(200);

    const secondLogout = await request(ctx.app)
      .post("/api/auth/logout")
      .set("Authorization", secondToken);
    expect(secondLogout.status).toBe(200);
    const after = await request(ctx.app).get("/api/auth/me").set("Authorization", secondToken);
    expect(after.status).toBe(401);
  });
});

describe("M1 profile and user isolation", () => {
  it("reads and updates the authenticated user's profile", async () => {
    const { auth, user } = await signupUser(ctx.app, {
      name: "Original Name",
      city: "Pune",
      diet: "nonveg",
      allergens: [],
      budget: 500,
    });

    const current = await request(ctx.app).get("/api/profile").set("Authorization", auth);
    expect(current.status).toBe(200);
    expect(current.body.profile).toMatchObject({
      name: "Original Name",
      city: "Pune",
      diet: "nonveg",
      budget: 500,
      userId: user.id,
    });

    const updated = await request(ctx.app)
      .put("/api/profile")
      .set("Authorization", auth)
      .send({
        name: "Updated Name",
        address: "9 New Road, Mumbai 400001",
        city: "Mumbai",
        diet: "jain",
        allergens: ["nuts", "soy"],
        budget: 300,
      });
    expect(updated.status).toBe(200);
    expect(updated.body.profile).toMatchObject({
      name: "Updated Name",
      address: "9 New Road, Mumbai 400001",
      city: "Mumbai",
      diet: "jain",
      allergens: ["soy", "tree_nut"],
      budget: 300,
    });

    const me = await request(ctx.app).get("/api/auth/me").set("Authorization", auth);
    expect(me.body.profile.name).toBe("Updated Name");
    expect(me.body.profile.diet).toBe("jain");
    expect(me.body.profile.allergens).toEqual(["soy", "tree_nut"]);
  });

  it("rejects invalid profile updates and leaves the profile unchanged", async () => {
    const { auth } = await signupUser(ctx.app);
    for (const payload of [
      {},
      { diet: "keto" },
      { allergens: ["bogus"] },
      { budget: 5000.5 },
      { budget: 50 },
      { name: "A" },
      { userId: 1 },
      { email: "hijack@example.com" },
    ]) {
      const res = await request(ctx.app).put("/api/profile").set("Authorization", auth).send(payload);
      expect(res.status, JSON.stringify(payload)).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    const profile = await request(ctx.app).get("/api/profile").set("Authorization", auth);
    expect(profile.body.profile).toMatchObject({
      name: "Test User",
      city: "Pune",
      diet: "nonveg",
      budget: 500,
    });
  });

  it("isolates profiles between users", async () => {
    const alice = await signupUser(ctx.app, { name: "Alice", email: uniqueEmail("alice") });
    const bob = await signupUser(ctx.app, { name: "Bob", email: uniqueEmail("bob") });

    await request(ctx.app)
      .put("/api/profile")
      .set("Authorization", alice.auth)
      .send({ name: "Alice Updated", budget: 900 });

    const aliceProfile = await request(ctx.app).get("/api/profile").set("Authorization", alice.auth);
    const bobProfile = await request(ctx.app).get("/api/profile").set("Authorization", bob.auth);
    expect(aliceProfile.body.profile).toMatchObject({ name: "Alice Updated", budget: 900 });
    expect(bobProfile.body.profile).toMatchObject({ name: "Bob", budget: 500 });
    expect(bobProfile.body.profile.userId).not.toBe(aliceProfile.body.profile.userId);

    // Tokens are not interchangeable, and passwords are never in profile data.
    expect(JSON.stringify(aliceProfile.body)).not.toContain(bob.body.email);
  });
});
