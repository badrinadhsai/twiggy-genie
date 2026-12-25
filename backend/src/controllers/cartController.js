import * as cartService from "../services/cartService.js";

export async function getCart(req, res) {
  const cart = await cartService.getCart(req.app.locals.db, req.auth.user.id);
  res.json({ cart });
}

export async function addCartItem(req, res) {
  const cart = await cartService.addItem(req.app.locals.db, req.auth.user.id, req.validated.body);
  res.status(201).json({ cart });
}

export async function updateCartItem(req, res) {
  const cart = await cartService.updateItem(
    req.app.locals.db,
    req.auth.user.id,
    req.validated.params.itemId,
    req.validated.body.quantity,
  );
  res.json({ cart });
}

export async function removeCartItem(req, res) {
  const cart = await cartService.removeItem(
    req.app.locals.db,
    req.auth.user.id,
    req.validated.params.itemId,
  );
  res.json({ cart });
}

export async function clearCart(req, res) {
  const cart = await cartService.clearCart(req.app.locals.db, req.auth.user.id);
  res.json({ cart });
}
