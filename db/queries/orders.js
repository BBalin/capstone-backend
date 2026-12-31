import db from "#db/client";

/** Turns the user's cart into an order. Returns the new order, or null if the cart is empty */
export async function createOrderFromCart(userId) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    // 1. Lock the user's cart items so nothing changes them mid-checkout
    const { rows: items } = await client.query(
      `
      SELECT cart_items.id
      FROM cart_items
      JOIN cart ON cart_items.cart_id = cart.id
      WHERE cart.user_id = $1
      FOR UPDATE OF cart_items
      `,
      [userId],
    );

    if (items.length === 0) {
      await client.query("ROLLBACK");
      return null;
    }

    // 2. Create the order; Postgres adds up the total
    const {
      rows: [order],
    } = await client.query(
      `
      INSERT INTO orders (user_id, total)
      SELECT $1, SUM(products.price * cart_items.quantity)
      FROM cart_items
      JOIN cart ON cart_items.cart_id = cart.id
      JOIN products ON cart_items.product_id = products.id
      WHERE cart.user_id = $1
      RETURNING *
      `,
      [userId],
    );

    // 3. Copy the cart items into the order, saving today's price
    await client.query(
      `
      INSERT INTO order_items (order_id, product_id, quantity, price)
      SELECT $1, cart_items.product_id, cart_items.quantity, products.price
      FROM cart_items
      JOIN cart ON cart_items.cart_id = cart.id
      JOIN products ON cart_items.product_id = products.id
      WHERE cart.user_id = $2
      `,
      [order.id, userId],
    );

    // 4. Empty the cart
    await client.query(
      `
      DELETE FROM cart_items
      USING cart
      WHERE cart_items.cart_id = cart.id AND cart.user_id = $1
      `,
      [userId],
    );

    await client.query("COMMIT");
    return order;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Gets all of a user's orders, newest first, each with its items */
export async function getOrdersByUserId(userId) {
  const sql = `
    SELECT orders.*,
      json_agg(
        json_build_object(
          'product_id', order_items.product_id,
          'name', products.name,
          'image_url', products.image_url,
          'quantity', order_items.quantity,
          'price', order_items.price
        )
        ORDER BY order_items.id
      ) AS items
    FROM orders
    JOIN order_items ON order_items.order_id = orders.id
    JOIN products ON order_items.product_id = products.id
    WHERE orders.user_id = $1
    GROUP BY orders.id
    ORDER BY orders.created_at DESC
  `;
  const { rows: orders } = await db.query(sql, [userId]);
  return orders;
}
