/**
 * "Your usual": the same dishes in the same quantities from the same restaurant, taken from the user's
 * own orders. The one ordered most often wins, and the latest of those on a tie. Cancelled orders do
 * not count. Prices are today's.
 */
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/types";
import { dishes, orderItems, orders, restaurants } from "../db/schema";
import { restaurantColumns } from "./catalog";

export async function usualOrder(db: Db, userId: string) {
  const rows = await db.select({ id: orders.id, restaurantId: orders.restaurantId, dishId: orderItems.dishId, qty: orderItems.qty })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(and(eq(orders.userId, userId), isNull(orders.cancelledAt)))
    .orderBy(desc(orders.placedAt));

  const past = new Map<string, { restaurantId: string; lines: [string, number][] }>();
  for (const r of rows) {
    const order = past.get(r.id) ?? { restaurantId: r.restaurantId, lines: [] };
    order.lines.push([r.dishId, r.qty]);
    past.set(r.id, order);
  }
  // Latest first, so the first of an equal count is the most recent.
  const seen = new Map<string, { restaurantId: string; lines: [string, number][]; times: number }>();
  for (const order of past.values()) {
    order.lines.sort(([a], [b]) => a.localeCompare(b));
    const key = JSON.stringify([order.restaurantId, order.lines]);
    const same = seen.get(key);
    if (same) same.times++;
    else seen.set(key, { ...order, times: 1 });
  }
  const best = [...seen.values()].reduce<(typeof seen extends Map<string, infer V> ? V : never) | null>(
    (top, o) => (top === null || o.times > top.times ? o : top), null);
  if (!best) return null;

  const [found, [restaurant]] = await Promise.all([
    db.select().from(dishes).where(inArray(dishes.id, best.lines.map(([id]) => id))),
    db.select(restaurantColumns).from(restaurants).where(eq(restaurants.id, best.restaurantId)),
  ]);
  const lines = best.lines.flatMap(([id, qty]) => {
    const dish = found.find((d) => d.id === id);
    return dish ? [{ dish, qty }] : [];
  });
  return { restaurant: restaurant!, lines, total: lines.reduce((sum, l) => sum + l.dish.price * l.qty, 0) };
}
