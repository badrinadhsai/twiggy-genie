import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { currentLocation, renderApp, seedSession, SESSION_KEY } from "./renderApp";
import { createMockUser } from "./mockBackend";
import { TOKEN_KEY } from "../services/api";

async function waitForProfileLink(name) {
  return screen.findByRole("link", { name: new RegExp(`Open profile for ${name}`) });
}

async function waitForProfileForm() {
  await screen.findByRole("heading", { level: 1, name: "Make Genie yours." });
  return screen.findByLabelText("Full name");
}

describe("login page (API-backed M1 auth)", () => {
  it("renders the real sign-in form, toggles password visibility and validates input", async () => {
    const user = userEvent.setup();
    renderApp("/login");

    const email = screen.getByLabelText("Email");
    const password = screen.getByLabelText("Password");
    expect(email).toHaveValue("");
    expect(password).toHaveValue("");
    expect(password).toHaveAttribute("type", "password");
    expect(screen.queryByText(/Demo authentication only/)).not.toBeInTheDocument();
    expect(screen.getByText(/Your password is protected before it is stored/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/signup");

    expect(screen.getByRole("button", { name: "Show password" })).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    const hide = screen.getByRole("button", { name: "Hide password" });
    expect(hide).toHaveAttribute("aria-pressed", "true");
    await user.click(hide);
    expect(password).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter your email address to continue.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(currentLocation()).toBe("/login");

    await user.type(email, "not-an-email");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("That doesn't look like an email address.")).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it("shows a clear error for wrong credentials, then signs in with the real password", async () => {
    const user = userEvent.setup();
    const account = createMockUser({ name: "Meera Iyer", email: "meera@example.com", password: "correct-horse-9" });
    renderApp("/login");

    await user.type(screen.getByLabelText("Email"), account.user.email);
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
    expect(currentLocation()).toBe("/login");
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();

    await user.clear(screen.getByLabelText("Password"));
    await user.type(screen.getByLabelText("Password"), "correct-horse-9");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(currentLocation()).toBe("/profile"));
    expect((await screen.findAllByText("Signed in")).length).toBeGreaterThan(0);
    const token = localStorage.getItem(TOKEN_KEY);
    expect(token).toBeTruthy();
    expect(SESSION_KEY).toBe(TOKEN_KEY);
    expect(JSON.stringify(localStorage)).not.toContain("correct-horse-9");

    const me = await fetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } });
    const body = await me.json();
    expect(me.status).toBe(200);
    expect(body.user.email).toBe("meera@example.com");
    expect(body.profile.name).toBe("Meera Iyer");
  });

  it("recognises an existing session from the bearer token", async () => {
    seedSession({ name: "Meera Iyer", email: "meera@example.com" });
    renderApp("/login");

    expect(await screen.findByText(/You're already signed in as/)).toBeInTheDocument();
    expect(screen.getByText("Meera Iyer")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open profile" })).toHaveAttribute("href", "/profile");
  });
});

describe("signup page (API-backed M1 auth)", () => {
  it("validates fields, creates a real account and stores only the session token", async () => {
    const user = userEvent.setup();
    renderApp("/signup");

    const name = screen.getByLabelText("Full name");
    const email = screen.getByLabelText("Email");
    const password = screen.getByLabelText("Password");
    const city = screen.getByLabelText("City");

    await user.type(name, "A");
    await user.type(email, "not-an-email");
    await user.type(password, "short");
    await user.clear(city);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByText("Tell us what to call you (at least 2 characters).")).toBeInTheDocument();
    expect(screen.getByText("That doesn't look like an email address.")).toBeInTheDocument();
    expect(screen.getByText("Use at least 8 characters for your password.")).toBeInTheDocument();
    expect(screen.getByText("Which city are you ordering in?")).toBeInTheDocument();
    expect(currentLocation()).toBe("/signup");

    await user.clear(name);
    await user.type(name, "Meera Iyer");
    await user.clear(email);
    await user.type(email, "meera.new@example.com");
    await user.clear(password);
    await user.type(password, "strong-pass-123");
    await user.type(city, "Mumbai");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(currentLocation()).toBe("/profile"));
    expect(await screen.findByText("Account created")).toBeInTheDocument();
    await waitForProfileLink("Meera Iyer");

    const token = localStorage.getItem(TOKEN_KEY);
    expect(token).toBeTruthy();
    expect(JSON.stringify(localStorage)).not.toContain("strong-pass-123");
    expect(sessionStorage.length).toBe(0);

    const me = await fetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } });
    const body = await me.json();
    expect(body.user.email).toBe("meera.new@example.com");
    expect(body.profile).toMatchObject({ name: "Meera Iyer", city: "Mumbai", diet: "nonveg" });
  });

  it("shows a field error when the email is already registered", async () => {
    const user = userEvent.setup();
    const existing = createMockUser({ name: "Existing User", email: "taken@example.com" });
    renderApp("/signup");

    await user.type(screen.getByLabelText("Full name"), "New Person");
    await user.type(screen.getByLabelText("Email"), existing.user.email);
    await user.type(screen.getByLabelText("Password"), "another-pass-1");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("An account with this email already exists.")).toBeInTheDocument();
    expect(currentLocation()).toBe("/signup");
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});

describe("profile page (API-backed M1 profile)", () => {
  it("asks guests to sign in before showing the profile editor", async () => {
    renderApp("/profile");
    expect(
      await screen.findByText(/Sign in or create an account to save your delivery address, diet, allergens, and budget/),
    ).toBeInTheDocument();
    const main = screen.getByRole("main");
    expect(within(main).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    expect(within(main).getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/signup");
    expect(screen.queryByLabelText("Full name")).not.toBeInTheDocument();
  });

  it("loads the profile from the API and saves edits with PUT /api/profile", async () => {
    const user = userEvent.setup();
    const session = seedSession({
      name: "Aarav Sharma",
      email: "aarav@example.com",
      city: "Bengaluru",
      address: "Flat 402, Lotus Residency, Bengaluru 560102",
      diet: "nonveg",
      allergens: ["peanut"],
      budget: 500,
    });
    renderApp("/profile");
    const nameInput = await waitForProfileForm();
    await waitForProfileLink("Aarav Sharma");

    const emailInput = screen.getByLabelText("Email");
    expect(emailInput).toHaveValue("aarav@example.com");
    expect(emailInput).toHaveAttribute("readonly");
    expect(screen.getByText("All changes saved to your account")).toBeInTheDocument();

    await user.clear(nameInput);
    await user.type(nameInput, "Aarav Sharma Jr");
    const city = screen.getByLabelText("City");
    await user.clear(city);
    await user.type(city, "Pune");
    const address = screen.getByLabelText("Delivery address");
    await user.clear(address);
    await user.type(address, "12 New Street, Pune 411001");
    const budget = screen.getByLabelText("Usual budget per order (₹)");
    await user.clear(budget);
    await user.type(budget, "800");

    await user.click(screen.getByRole("radio", { name: /Jain/ }));
    // Peanut is selected from the API profile; remove it and add soy.
    const peanut = screen.getByRole("button", { name: "Peanut" });
    expect(peanut).toHaveAttribute("aria-pressed", "true");
    await user.click(peanut);
    await user.click(screen.getByRole("button", { name: "Soy" }));

    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save profile" }));

    expect(await screen.findByText("Profile saved")).toBeInTheDocument();
    expect(await screen.findByText("All changes saved to your account")).toBeInTheDocument();

    const me = await fetch("/api/auth/me", { headers: { Authorization: `Bearer ${session.token}` } });
    const body = await me.json();
    expect(body.profile).toMatchObject({
      name: "Aarav Sharma Jr",
      city: "Pune",
      address: "12 New Street, Pune 411001",
      diet: "jain",
      budget: 800,
      allergens: ["soy"],
    });
  });

  it("blocks invalid values with field-level messages and sends nothing", async () => {
    const user = userEvent.setup();
    seedSession({ name: "Aarav Sharma" });
    renderApp("/profile");
    const nameInput = await waitForProfileForm();
    await waitForProfileLink("Aarav Sharma");

    await user.clear(nameInput);
    const address = screen.getByLabelText("Delivery address");
    await user.clear(address);
    const budget = screen.getByLabelText("Usual budget per order (₹)");
    await user.clear(budget);
    await user.type(budget, "50");
    await user.click(screen.getByRole("button", { name: "Save profile" }));

    expect(screen.getByText("Tell Genie what to call you (at least 2 characters).")).toBeInTheDocument();
    expect(screen.getByText("Add a delivery address (at least 8 characters).")).toBeInTheDocument();
    expect(screen.getByText("Enter a budget between ₹100 and ₹5,000.")).toBeInTheDocument();
    expect(screen.queryByText("Profile saved")).not.toBeInTheDocument();
  });

  it("signs out by revoking the server session and clearing the browser token", async () => {
    const user = userEvent.setup();
    const session = seedSession({ name: "Aarav Sharma" });
    renderApp("/profile");
    await waitForProfileForm();
    await waitForProfileLink("Aarav Sharma");
    const oldToken = localStorage.getItem(TOKEN_KEY);

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(currentLocation()).toBe("/"));
    expect(await screen.findByText("Signed out")).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();

    const me = await fetch("/api/auth/me", { headers: { Authorization: `Bearer ${oldToken}` } });
    expect(me.status).toBe(401);
    expect(session.token).toBe(oldToken);
    const nav = screen.getByRole("navigation", { name: "Primary" });
    expect(within(nav).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });
});
