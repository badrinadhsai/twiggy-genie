/**
 * Simulated sample orders for the tracking page (illustrative fixtures).
 * Dishes and restaurants reference real records from the competition dataset,
 * but nothing here represents a real order, payment or delivery.
 * Each sample order contains dishes from a single dataset restaurant.
 */
export const DEMO_ORDERS = [
  {
    id: "TG-DEMO-2481",
    restaurantId: "R004",
    items: [
      { dishId: "D0083", qty: 1 },
      { dishId: "D0076", qty: 1 },
    ],
    status: "OUT_FOR_DELIVERY",
    timeline: {
      PLACED: "12:42 PM",
      ACCEPTED: "12:44 PM",
      PREPARING: "12:47 PM",
      OUT_FOR_DELIVERY: "1:08 PM",
    },
    placedAt: "12:42 PM",
    eta: "1:32 PM",
    rider: "Demo delivery partner",
    address: "Flat 402, Lotus Residency, 3rd Cross, HSR Layout, Bengaluru 560102",
    payment: "UPI (simulated)",
  },
  {
    id: "TG-DEMO-2510",
    restaurantId: "R070",
    items: [
      { dishId: "D1727", qty: 1 },
      { dishId: "D1730", qty: 1 },
    ],
    status: "PLACED",
    timeline: {
      PLACED: "1:24 PM",
    },
    placedAt: "1:24 PM",
    eta: "2:00 PM",
    rider: "Assigning a demo partner",
    address: "Flat 402, Lotus Residency, 3rd Cross, HSR Layout, Bengaluru 560102",
    payment: "Card (simulated)",
  },
  {
    id: "TG-DEMO-1930",
    restaurantId: "R001",
    items: [
      { dishId: "D0008", qty: 2 },
      { dishId: "D0005", qty: 2 },
    ],
    status: "DELIVERED",
    timeline: {
      PLACED: "8:12 AM",
      ACCEPTED: "8:13 AM",
      PREPARING: "8:16 AM",
      OUT_FOR_DELIVERY: "8:34 AM",
      DELIVERED: "8:52 AM",
    },
    placedAt: "8:12 AM",
    eta: "8:52 AM",
    deliveredAt: "8:52 AM",
    rider: "Demo delivery partner",
    address: "Flat 402, Lotus Residency, 3rd Cross, HSR Layout, Bengaluru 560102",
    payment: "UPI (simulated)",
  },
];

export const TRACKING_STATES = {
  CANCELLABLE: ["PLACED", "ACCEPTED"],
  FINAL: ["DELIVERED", "CANCELLED"],
};
