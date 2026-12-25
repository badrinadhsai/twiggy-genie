import * as orderService from "../services/orderService.js";

export async function previewOrder(req, res) {
  const result = await orderService.previewOrder(
    req.app.locals.db,
    req.auth.user.id,
    req.validated.body,
    req.app.locals.config,
  );
  res.json(result);
}

export async function placeOrder(req, res) {
  const order = await orderService.placeOrder(
    req.app.locals.db,
    req.auth.user.id,
    req.validated.body,
    req.app.locals.config,
  );
  res.status(201).json({ order });
}

export async function listOrders(req, res) {
  const orders = await orderService.listOrders(req.app.locals.db, req.auth.user.id);
  res.json({ data: orders });
}

export async function getOrder(req, res) {
  const order = await orderService.getOrder(req.app.locals.db, req.auth.user.id, req.validated.params.id);
  res.json({ order });
}

export async function cancelOrder(req, res) {
  const order = await orderService.cancelOrder(req.app.locals.db, req.auth.user.id, req.validated.params.id);
  res.json({ order });
}

export async function simulateOrder(req, res) {
  const order = await orderService.simulateOrder(req.app.locals.db, req.auth.user.id, req.validated.params.id);
  res.json({ order });
}
