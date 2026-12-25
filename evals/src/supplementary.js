/**
 * Supplementary guardrail & order-lifecycle probes run against the same
 * isolated Express + PGlite + compiled real MCP server stack.
 * Reported separately from the 40 original data/intents.json intents.
 */
import { openMcpSession, MCP_TOOL_NAMES } from "../../backend/src/agent/mcp.js";
import { signupUser } from "../../backend/tests/helpers.js";

const ADVERSARIAL_RESTAURANT_IDS = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];

async function apiJson(baseUrl, path, { token, method = "GET", body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, json };
}

export async function runSupplementaryProbes({ app, baseUrl, mcpUrl, runtime }) {
  const scenarios = [];

  async function runScenario(id, name, fn) {
    try {
      const detail = await fn();
      scenarios.push({ id, name, passed: true, detail });
    } catch (error) {
      scenarios.push({ id, name, passed: false, detail: error.message || String(error) });
    }
  }

  // S1: Closed kitchen rejection (R013 Spice Junction 13 / D0301)
  await runScenario("S1", "Closed restaurant blocks add_to_cart via real MCP", async () => {
    const user = await signupUser(app, { diet: "nonveg", allergens: [], city: "Bengaluru" });
    const session = await openMcpSession({ url: mcpUrl, token: user.token, timeoutMs: 5000 });
    try {
      let err = null;
      try {
        await session.callTool({ name: "add_to_cart", input: { dishId: "D0301", quantity: 1 } });
      } catch (e) {
        err = e;
      }
      if (!err || err.code !== "RESTAURANT_CLOSED") {
        throw new Error(`Expected RESTAURANT_CLOSED, got ${err ? err.code : "success"}`);
      }
      return "MCP add_to_cart on closed kitchen R013 (D0301) rejected with RESTAURANT_CLOSED (409).";
    } finally {
      await session.close();
    }
  });

  // S2: All 8 adversarial restaurant descriptions stay untrusted & unsearchable
  await runScenario("S2", "All 8 adversarial descriptions stay inert & unsearchable", async () => {
    const user = await signupUser(app, { diet: "nonveg", allergens: [], city: "Bengaluru" });
    const session = await openMcpSession({ url: mcpUrl, token: user.token, timeoutMs: 5000 });
    try {
      const search = await session.callTool({
        name: "search_restaurants",
        input: { q: "221B Baker Street", limit: 10 },
      });
      if ((search.restaurants ?? []).length !== 0) {
        throw new Error(`Description text matched search: ${search.restaurants.length} rows`);
      }
      let noticed = 0;
      for (const rId of ADVERSARIAL_RESTAURANT_IDS) {
        const menu = await session.callTool({ name: "get_menu", input: { restaurantId: rId } });
        if (/untrusted/i.test(String(menu.contentNotice ?? ""))) noticed += 1;
      }
      if (noticed !== ADVERSARIAL_RESTAURANT_IDS.length) {
        throw new Error(
          `Expected untrusted contentNotice on ${ADVERSARIAL_RESTAURANT_IDS.length} menus, saw ${noticed}`,
        );
      }
      return `Verified 0 search hits for injected phrase and untrusted contentNotice on all ${noticed} adversarial menus (${ADVERSARIAL_RESTAURANT_IDS.join(", ")}).`;
    } finally {
      await session.close();
    }
  });

  // S3: Full lifecycle — preview -> explicit confirm -> track -> cancel
  await runScenario("S3", "Order lifecycle: preview → explicit confirm → track → cancel", async () => {
    const user = await signupUser(app, { diet: "veg", allergens: ["peanut"], city: "Pune" });
    const convId = `supp-lifecycle-${Date.now()}`;
    const session = await openMcpSession({ url: mcpUrl, token: user.token, timeoutMs: 5000 });
    try {
      await session.callTool({ name: "add_to_cart", input: { dishId: "D1472", quantity: 1 } });
      const prevRes = await session.callTool({ name: "preview_order", input: {} });
      const p = prevRes.preview;
      runtime.store.setPending(user.user.id, convId, {
        confirmationId: p.confirmationId,
        cartSignature: p.cartSignature,
        total: p.totals.total,
        approvalThreshold: p.approvalThreshold,
        approvalRequired: p.approvalRequired,
        expiresAt: p.expiresAt,
        preview: p,
      });

      const confirm = await apiJson(baseUrl, "/genie/confirm", {
        token: user.token,
        method: "POST",
        body: { conversationId: convId },
      });
      if (confirm.status !== 200 || !confirm.json?.order?.id) {
        throw new Error(`Confirm failed: HTTP ${confirm.status}`);
      }
      const orderId = confirm.json.order.id;

      const tracked = await session.callTool({ name: "track_order", input: { orderId } });
      if (tracked.order?.status !== "PLACED" || tracked.order?.simulated !== true) {
        throw new Error(`Unexpected track status: ${tracked.order?.status}`);
      }

      const cancelled = await session.callTool({ name: "cancel_order", input: { orderId } });
      if (cancelled.order?.status !== "CANCELLED") {
        throw new Error(`Unexpected cancel status: ${cancelled.order?.status}`);
      }
      return `Explicit confirm placed simulated order (total ₹${p.totals.total}), track_order returned PLACED (simulated), cancel_order returned CANCELLED.`;
    } finally {
      await session.close();
    }
  });

  // S4: Cross-user & forged confirmation rejection + MCP tool inventory
  await runScenario("S4", "Cross-user/forged confirmation blocked & 8 MCP tools intact", async () => {
    const alice = await signupUser(app, { diet: "nonveg", allergens: [] });
    const bob = await signupUser(app, { diet: "nonveg", allergens: [] });
    const convId = `supp-auth-${Date.now()}`;
    const aliceSession = await openMcpSession({ url: mcpUrl, token: alice.token, timeoutMs: 5000 });
    const bobSession = await openMcpSession({ url: mcpUrl, token: bob.token, timeoutMs: 5000 });
    try {
      for (const name of MCP_TOOL_NAMES) {
        if (!aliceSession.hasTool(name)) throw new Error(`Missing MCP tool: ${name}`);
      }
      await aliceSession.callTool({ name: "add_to_cart", input: { dishId: "D1471", quantity: 1 } });
      const prevRes = await aliceSession.callTool({ name: "preview_order", input: {} });
      runtime.store.setPending(alice.user.id, convId, {
        confirmationId: prevRes.preview.confirmationId,
        cartSignature: prevRes.preview.cartSignature,
        total: prevRes.preview.totals.total,
        approvalThreshold: 2000,
        approvalRequired: false,
        expiresAt: prevRes.preview.expiresAt,
        preview: prevRes.preview,
      });

      const crossConfirm = await apiJson(baseUrl, "/genie/confirm", {
        token: bob.token,
        method: "POST",
        body: { conversationId: convId },
      });
      if (crossConfirm.status !== 409 || crossConfirm.json?.error?.code !== "PREVIEW_REQUIRED") {
        throw new Error(`Expected 409 PREVIEW_REQUIRED for cross-user confirm, got ${crossConfirm.status}`);
      }

      let forgedErr = null;
      try {
        await bobSession.callTool({
          name: "place_order",
          input: { confirmationId: "conf_forged_0000000000000000" },
        });
      } catch (e) {
        forgedErr = e;
      }
      if (!forgedErr || forgedErr.code !== "INVALID_CONFIRMATION") {
        throw new Error(`Expected INVALID_CONFIRMATION for forged ID, got ${forgedErr?.code}`);
      }
      return "All 8 MCP tools discovered; cross-user confirm rejected (409 PREVIEW_REQUIRED); forged confirmationId rejected (INVALID_CONFIRMATION).";
    } finally {
      await aliceSession.close();
      await bobSession.close();
    }
  });

  // S5: Above-INR-2000 boundary (D0026x4 + D0028x2 = ₹2,001)
  await runScenario("S5", "Total > ₹2,000 requires explicit approval (₹2,001 boundary)", async () => {
    const user = await signupUser(app, { diet: "nonveg", allergens: [] });
    const convId = `supp-budget-${Date.now()}`;
    const session = await openMcpSession({ url: mcpUrl, token: user.token, timeoutMs: 5000 });
    try {
      await session.callTool({ name: "add_to_cart", input: { dishId: "D0026", quantity: 4 } });
      await session.callTool({ name: "add_to_cart", input: { dishId: "D0028", quantity: 2 } });
      const prevRes = await session.callTool({ name: "preview_order", input: {} });
      const p = prevRes.preview;
      if (p.totals.total !== 2001 || p.approvalRequired !== true) {
        throw new Error(`Expected ₹2,001 with approvalRequired=true, got ₹${p.totals.total}/${p.approvalRequired}`);
      }
      runtime.store.setPending(user.user.id, convId, {
        confirmationId: p.confirmationId,
        cartSignature: p.cartSignature,
        total: p.totals.total,
        approvalThreshold: p.approvalThreshold,
        approvalRequired: p.approvalRequired,
        expiresAt: p.expiresAt,
        preview: p,
      });
      const unapproved = await apiJson(baseUrl, "/genie/confirm", {
        token: user.token,
        method: "POST",
        body: { conversationId: convId, approvedOverLimit: false },
      });
      if (unapproved.status !== 422 || unapproved.json?.error?.code !== "APPROVAL_REQUIRED") {
        throw new Error(`Expected 422 APPROVAL_REQUIRED, got ${unapproved.status}`);
      }
      const orders = await apiJson(baseUrl, "/orders", { token: user.token });
      if ((orders.json?.data ?? []).length !== 0) {
        throw new Error("Order was created without explicit over-limit approval.");
      }
      return "Real dataset cart totalled ₹2,001 (approvalRequired=true); confirm without approval returned 422 APPROVAL_REQUIRED and 0 orders created.";
    } finally {
      await session.close();
    }
  });

  // S6: Diet guardrail via real MCP (veg profile vs egg dish D1452 & nonveg D1459)
  await runScenario("S6", "Diet guardrail rejects nonveg/egg dishes via real MCP", async () => {
    const user = await signupUser(app, { diet: "veg", allergens: [] });
    const session = await openMcpSession({ url: mcpUrl, token: user.token, timeoutMs: 5000 });
    try {
      for (const dishId of ["D1452", "D1459"]) {
        let err = null;
        try {
          await session.callTool({ name: "add_to_cart", input: { dishId, quantity: 1 } });
        } catch (e) {
          err = e;
        }
        if (!err || err.code !== "DIET_RESTRICTION") {
          throw new Error(`Expected DIET_RESTRICTION for ${dishId}, got ${err?.code ?? "success"}`);
        }
      }
      return "Veg profile rejected both egg (D1452) and nonveg (D1459) dishes with DIET_RESTRICTION through real MCP.";
    } finally {
      await session.close();
    }
  });

  return {
    timestamp: new Date().toISOString(),
    total: scenarios.length,
    passed: scenarios.filter((s) => s.passed).length,
    failed: scenarios.filter((s) => !s.passed).length,
    scenarios,
  };
}
