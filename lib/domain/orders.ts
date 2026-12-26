import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/types";
import { carts, confirmations, orderItems, orders, restaurants } from "../db/schema";
import { LABEL_NOTE } from "./catalog";
import { cartTotal, cartView, orderProblems, readCart, RECONFIRM_ABOVE, type CartState } from "./cart";
import { lockCustomer, type Customer } from "./customer";
import { AppError } from "./errors";
import { idInput, isUuid } from "./input";
import { cancelWindowSeconds, stageSeconds, statusAt, type OrderStatus } from "./lifecycle";
import { hashToken } from "./secrets";

export const CONFIRMATION_SECONDS = 10 * 60;

export const placeOrderInput = z.strictObject({ confirmation_id: idInput("the one preview_order returned") });
export const trackOrderInput = z.strictObject({ order_id: idInput("the one place_order returned").optional() });
export const cancelOrderInput = z.strictObject({ order_id: idInput("the one place_order returned") });

const PREVIEW_HINT = "Call preview_order again, show the user the new summary and get their approval.";

/** Two halves so the error can say whether the items changed or only their prices. */
function cartHash(state: CartState) {
  const items = state.lines.map((l) => [l.dish.id, l.qty]);
  const prices = state.lines.map((l) => [l.dish.id, l.dish.price]);
  return `${hashToken(JSON.stringify([state.restaurant?.id, items]))}.${hashToken(JSON.stringify(prices))}`;
}

async function lockedCart(tx: Db, userId: string, options?: { lock: boolean }) {
  const state = await readCart(tx, userId, options);
  if (!state.restaurant) {
    throw new AppError("empty_cart", "The cart is empty.",
      "Add dishes with add_to_cart. If you just placed an order, call track_order instead of ordering again.");
  }
  return { ...state, restaurant: state.restaurant };
}

async function newConfirmation(
  tx: Db, user: Customer, state: CartState, { total, isReconfirm }: { total: number; isReconfirm: boolean },
) {
  const [row] = await tx.insert(confirmations).values({
    userId: user.id,
    cartHash: cartHash(state),
    total,
    overBudgetBy: user.budget === null ? 0 : Math.max(0, total - user.budget),
    address: user.address,
    lat: user.lat!,
    lng: user.lng!,
    expiresAt: sql`clock_timestamp() + make_interval(secs => ${CONFIRMATION_SECONDS})`,
    isReconfirm,
  }).returning({ id: confirmations.id, expiresAt: confirmations.expiresAt, overBudgetBy: confirmations.overBudgetBy });
  return row!;
}

export async function previewOrder(db: Db, userId: string) {
  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Db;
    const user = await lockCustomer(tx, userId);
    const state = await lockedCart(tx, userId);
    const [problem] = orderProblems(user, state.restaurant, state.lines);
    if (problem) throw problem;

    const total = cartTotal(state.lines);
    const confirmation = await newConfirmation(tx, user, state, { total, isReconfirm: false });
    const view = cartView(user, state);
    const overBy = confirmation.overBudgetBy;
    return {
      confirmation_id: confirmation.id,
      expires_at: confirmation.expiresAt.toISOString(),
      restaurant: view.restaurant!,
      items: view.items.map(({ blocked, ...item }) => item),
      total,
      address: user.address,
      eta_minutes: view.eta_minutes!,
      budget: user.budget,
      over_budget: overBy > 0,
      over_budget_by: overBy,
      requires_reconfirmation: total > RECONFIRM_ABOVE,
      next_step: overBy > 0
        ? `OVER BUDGET: the total ₹${total} is ₹${overBy} above the user's budget of ₹${user.budget}. Tell the user that exact difference (₹${overBy}) and get their explicit approval before calling place_order. Do not call place_order without it.`
        : "Show this summary and call place_order only after the user says yes.",
      note: LABEL_NOTE,
    };
  });
}

/**
 * The confirmation is consumed and the order created in one transaction. The user lock makes
 * concurrent calls queue, so the second one sees the first one's result.
 */
export async function placeOrder(db: Db, userId: string, confirmationId: string) {
  const unknownId = () => new AppError("confirmation_not_found", "No such confirmation for this user.",
    "Use the confirmation_id returned by preview_order. " + PREVIEW_HINT);
  if (!isUuid(confirmationId)) throw unknownId();

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Db;
    const user = await lockCustomer(tx, userId);
    const mine = and(eq(confirmations.id, confirmationId), eq(confirmations.userId, userId));
    const [found] = await tx.select({
      row: confirmations,
      expired: sql<boolean>`${confirmations.expiresAt} <= clock_timestamp()`,
    }).from(confirmations).where(mine).for("update");
    if (!found) throw unknownId();
    const { row: confirmation, expired } = found;

    if (confirmation.usedAt) {
      const [order] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.confirmationId, confirmationId));
      throw new AppError("confirmation_used", "This confirmation_id was already used or replaced.",
        order
          ? `The order exists: call track_order with order_id ${order.id}. Do not order again.`
          : "Call track_order to check for an existing order before previewing again.",
        order ? { order_id: order.id } : undefined);
    }
    if (expired) throw new AppError("confirmation_expired", "This confirmation_id has expired.", PREVIEW_HINT);
    if (user.address !== confirmation.address || user.lat !== confirmation.lat || user.lng !== confirmation.lng) {
      throw new AppError("address_changed", "The delivery address changed after the preview.", PREVIEW_HINT);
    }

    // Diet, allergens, city, open status and price are all rechecked on locked rows.
    const state = await lockedCart(tx, userId, { lock: true });
    const [problem] = orderProblems(user, state.restaurant, state.lines);
    if (problem) throw problem;
    const [itemsNow, pricesNow] = cartHash(state).split(".");
    const [itemsThen, pricesThen] = confirmation.cartHash.split(".");
    if (itemsNow !== itemsThen) throw new AppError("cart_changed", "The cart changed after the preview.", PREVIEW_HINT);
    const total = cartTotal(state.lines);
    if (pricesNow !== pricesThen || total !== confirmation.total) {
      throw new AppError("price_changed", `Prices changed after the preview. The total is now ₹${total}.`, PREVIEW_HINT, { total });
    }

    // Returned rather than thrown: throwing would roll back the new confirmation.
    if (total > RECONFIRM_ABOVE && !confirmation.isReconfirm) {
      await tx.update(confirmations).set({ usedAt: sql`clock_timestamp()` }).where(eq(confirmations.id, confirmationId));
      const next = await newConfirmation(tx, user, state, { total, isReconfirm: true });
      return {
        status: "needs_reconfirmation" as const,
        confirmation_id: next.id,
        expires_at: next.expiresAt.toISOString(),
        total,
        over_budget_by: next.overBudgetBy,
        next_step: `No order was placed. ₹${total} is above ₹${RECONFIRM_ABOVE}: ask the user to confirm this amount again${next.overBudgetBy > 0 ? `, telling them it is ₹${next.overBudgetBy} over their budget` : ""}, then call place_order with this new confirmation_id.`,
      };
    }

    const view = cartView(user, state);
    const [order] = await tx.insert(orders).values({
      userId,
      restaurantId: state.restaurant.id,
      confirmationId,
      total,
      address: confirmation.address,
      lat: confirmation.lat,
      lng: confirmation.lng,
      etaMinutes: view.eta_minutes!,
      placedAt: sql`clock_timestamp()`,
    }).returning();
    const items = state.lines.map((l) => ({
      orderId: order!.id, dishId: l.dish.id, name: l.dish.name, unitPrice: l.dish.price, qty: l.qty,
    }));
    await tx.insert(orderItems).values(items);
    await tx.delete(carts).where(eq(carts.id, state.cartId!)); // its items cascade
    // Consumes this confirmation, and any other preview of this cart so it cannot be ordered twice.
    await tx.update(confirmations).set({ usedAt: sql`clock_timestamp()` })
      .where(and(eq(confirmations.userId, userId), isNull(confirmations.usedAt)));

    return { status: "placed" as const, order: orderView(order!, state.restaurant.name, items, 0) };
  });
}

function orderView(
  order: typeof orders.$inferSelect,
  restaurantName: string,
  items: (typeof orderItems.$inferSelect)[],
  elapsedSeconds: number,
) {
  const stage = statusAt(elapsedSeconds, stageSeconds());
  const status: OrderStatus = order.cancelledAt ? "CANCELLED" : stage.status;
  return {
    order_id: order.id,
    status,
    restaurant_id: order.restaurantId,
    restaurant_name: restaurantName,
    items: items.map((i) => ({ dish_id: i.dishId, name: i.name, unit_price: i.unitPrice, quantity: i.qty })),
    total: order.total,
    address: order.address,
    eta_minutes: order.etaMinutes,
    placed_at: order.placedAt.toISOString(),
    cancelled_at: order.cancelledAt?.toISOString() ?? null,
    cancellable: status === "PLACED" || status === "ACCEPTED",
    next_status_in_seconds: order.cancelledAt ? null : stage.nextInSeconds,
  };
}

/** Without an id, the user's latest order. */
export async function trackOrder(db: Db, userId: string, orderId?: string) {
  const missing = () => new AppError("order_not_found", "No such order for this user.",
    "Call track_order without order_id for the latest order, or place one first.");
  if (orderId !== undefined && !isUuid(orderId)) throw missing();

  const wanted = db.select({ id: orders.id }).from(orders)
    .where(and(eq(orders.userId, userId), orderId === undefined ? undefined : eq(orders.id, orderId)))
    .orderBy(desc(orders.placedAt)).limit(1);
  const rows = await db.select({
    order: orders,
    item: orderItems,
    restaurantName: restaurants.name,
    elapsed: sql<number>`extract(epoch from clock_timestamp() - ${orders.placedAt})::float8`,
  }).from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(inArray(orders.id, wanted))
    .orderBy(asc(orderItems.dishId));
  const [found] = rows;
  if (!found) throw missing();
  return orderView(found.order, found.restaurantName, rows.map((r) => r.item), found.elapsed);
}

export async function cancelOrder(db: Db, userId: string, orderId: string) {
  if (isUuid(orderId)) {
    // One conditional update, so two cancels or a cancel at the stage boundary cannot both pass.
    const window = cancelWindowSeconds(stageSeconds());
    const done = await db.update(orders).set({ cancelledAt: sql`clock_timestamp()` })
      .where(and(
        eq(orders.id, orderId), eq(orders.userId, userId), isNull(orders.cancelledAt),
        sql`${orders.placedAt} > clock_timestamp() - make_interval(secs => ${window})`,
      )).returning({ id: orders.id });
    if (done.length > 0) return trackOrder(db, userId, orderId);
  }
  const order = await trackOrder(db, userId, orderId); // throws order_not_found
  if (order.status === "CANCELLED") {
    throw new AppError("already_cancelled", "This order is already cancelled.", "Nothing more to do. Tell the user.");
  }
  throw new AppError("cannot_cancel", `The order is ${order.status}. It can only be cancelled while PLACED or ACCEPTED.`,
    "Tell the user it can no longer be cancelled, and use track_order for progress.", { status: order.status });
}
