import express from "express";
import requireUser from "#middleware/requireUser";
import { createOrderFromCart, getOrdersByUserId } from "#db/queries/orders";

const router = express.Router();
export default router;

router.use(requireUser);

router.get("/", async (req, res) => {
  const orders = await getOrdersByUserId(req.user.id);
  res.send(orders);
});

router.post("/", async (req, res) => {
  const order = await createOrderFromCart(req.user.id);
  if (!order) return res.status(400).send("Your cart is empty.");
  res.status(201).send(order);
});
