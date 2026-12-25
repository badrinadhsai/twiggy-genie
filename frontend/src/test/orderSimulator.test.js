import { describe, expect, it } from "vitest";
import {
  advanceOrder,
  canCancelOrder,
  cancelOrder,
  cloneOrder,
  cloneOrders,
  nextStage,
} from "../services/orderSimulator";
import { DEMO_ORDERS, TRACKING_STATES } from "../data/orders";

describe("order lifecycle rules", () => {
  it("advances PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED", () => {
    expect(nextStage("PLACED")).toBe("ACCEPTED");
    expect(nextStage("ACCEPTED")).toBe("PREPARING");
    expect(nextStage("PREPARING")).toBe("OUT_FOR_DELIVERY");
    expect(nextStage("OUT_FOR_DELIVERY")).toBe("DELIVERED");
    expect(nextStage("DELIVERED")).toBeNull();
    expect(nextStage("CANCELLED")).toBeNull();
    expect(nextStage("UNKNOWN")).toBeNull();
  });

  it("allows cancellation only while PLACED or ACCEPTED", () => {
    expect(canCancelOrder("PLACED")).toBe(true);
    expect(canCancelOrder("ACCEPTED")).toBe(true);
    expect(canCancelOrder("PREPARING")).toBe(false);
    expect(canCancelOrder("OUT_FOR_DELIVERY")).toBe(false);
    expect(canCancelOrder("DELIVERED")).toBe(false);
    expect(canCancelOrder("CANCELLED")).toBe(false);
    expect(TRACKING_STATES.CANCELLABLE).toEqual(["PLACED", "ACCEPTED"]);
  });
});

describe("advanceOrder", () => {
  it("returns a new order and stamps the timeline entry", () => {
    const placed = cloneOrder(DEMO_ORDERS[1]);
    const accepted = advanceOrder(placed, "2:05 PM");
    expect(accepted).not.toBe(placed);
    expect(accepted.status).toBe("ACCEPTED");
    expect(accepted.timeline.ACCEPTED).toBe("2:05 PM");
    expect(placed.status).toBe("PLACED");
    expect(placed.timeline.ACCEPTED).toBeUndefined();
  });

  it("assigns a demo rider when an order goes out for delivery", () => {
    let order = cloneOrder(DEMO_ORDERS[1]); // PLACED, rider "Assigning a demo partner"
    order = advanceOrder(order, "t1");
    order = advanceOrder(order, "t2");
    order = advanceOrder(order, "t3"); // OUT_FOR_DELIVERY
    expect(order.status).toBe("OUT_FOR_DELIVERY");
    expect(order.rider).toBe("Demo delivery partner");
  });

  it("marks deliveredAt and eta when the order reaches DELIVERED", () => {
    const out = cloneOrder(DEMO_ORDERS[0]); // OUT_FOR_DELIVERY
    const delivered = advanceOrder(out, "1:40 PM");
    expect(delivered.status).toBe("DELIVERED");
    expect(delivered.deliveredAt).toBe("1:40 PM");
    expect(delivered.eta).toBe("1:40 PM");
    expect(delivered.timeline.DELIVERED).toBe("1:40 PM");
  });

  it("leaves final or cancelled orders untouched", () => {
    const delivered = cloneOrder(DEMO_ORDERS[2]);
    expect(advanceOrder(delivered, "later")).toBe(delivered);
    const cancelled = cancelOrder(cloneOrder(DEMO_ORDERS[1]), "2:00 PM");
    expect(advanceOrder(cancelled, "later")).toBe(cancelled);
  });
});

describe("cancelOrder", () => {
  it("cancels PLACED and ACCEPTED orders", () => {
    const placed = cloneOrder(DEMO_ORDERS[1]);
    const cancelled = cancelOrder(placed, "2:01 PM");
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.cancelledAt).toBe("2:01 PM");
    expect(cancelled.timeline.CANCELLED).toBe("2:01 PM");
    expect(placed.status).toBe("PLACED");

    const accepted = advanceOrder(cloneOrder(DEMO_ORDERS[1]), "2:00 PM");
    expect(cancelOrder(accepted, "2:02 PM").status).toBe("CANCELLED");
  });

  it("refuses to cancel once cooking has started or later", () => {
    for (const id of ["TG-DEMO-2481", "TG-DEMO-1930"]) {
      const order = cloneOrder(DEMO_ORDERS.find((entry) => entry.id === id));
      expect(cancelOrder(order, "now")).toBe(order);
    }
  });
});

describe("cloning", () => {
  it("produces independent copies so the simulation never mutates fixtures", () => {
    const copies = cloneOrders(DEMO_ORDERS);
    expect(copies).toEqual(DEMO_ORDERS);
    expect(copies[0]).not.toBe(DEMO_ORDERS[0]);
    expect(copies[0].items).not.toBe(DEMO_ORDERS[0].items);
    expect(copies[0].items[0]).not.toBe(DEMO_ORDERS[0].items[0]);
    expect(copies[0].timeline).not.toBe(DEMO_ORDERS[0].timeline);

    copies[0].items[0].qty = 99;
    copies[0].timeline.PLACED = "changed";
    copies[0].status = "CANCELLED";
    expect(DEMO_ORDERS[0].items[0].qty).toBe(1);
    expect(DEMO_ORDERS[0].timeline.PLACED).toBe("12:42 PM");
    expect(DEMO_ORDERS[0].status).toBe("OUT_FOR_DELIVERY");
  });
});

describe("sample orders fixture", () => {
  it("covers out-for-delivery, placed and delivered states", () => {
    expect(DEMO_ORDERS.map((order) => order.status)).toEqual([
      "OUT_FOR_DELIVERY",
      "PLACED",
      "DELIVERED",
    ]);
    expect(new Set(DEMO_ORDERS.map((order) => order.id)).size).toBe(3);
    for (const order of DEMO_ORDERS) {
      expect(order.address.toLowerCase()).toContain("hsr layout");
      expect(order.payment.toLowerCase()).toContain("simulated");
    }
  });
});
