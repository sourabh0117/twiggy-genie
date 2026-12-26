import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/types";
import { cartItems, carts, dishes, restaurants } from "../db/schema";
import { LABEL_NOTE, restaurantColumns } from "./catalog";
import { getCustomer, lockCustomer, type Customer } from "./customer";
import { AppError } from "./errors";
import { etaMinutes, travelMinutes } from "./eta";
import { idInput, isDishId } from "./input";
import { checkDish } from "./safety";

export const MAX_QUANTITY = 50;
export const RECONFIRM_ABOVE = 2000;

export const addToCartInput = z.strictObject({
  dish_id: idInput("D0001"),
  quantity: z.number().int().min(0).max(MAX_QUANTITY).default(1),
  mode: z.enum(["add", "set"]).default("add"),
});
export type AddToCartInput = z.infer<typeof addToCartInput>;

const REMOVE_HINT = 'call add_to_cart with that dish_id, mode "set" and quantity 0';

/**
 * The cart with current dish and restaurant rows, in one query. `lock` holds those catalogue rows until
 * the transaction ends, so a closure or price change cannot slip in between a check and the order.
 */
export async function readCart(db: Db, userId: string, { lock = false } = {}) {
  const query = db.select({ cartId: carts.id, qty: cartItems.qty, dish: dishes, restaurant: restaurantColumns })
    .from(carts)
    .innerJoin(cartItems, eq(cartItems.cartId, carts.id))
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, carts.restaurantId))
    .where(eq(carts.userId, userId))
    .orderBy(asc(cartItems.dishId));
  const rows = await (lock ? query.for("share", { of: [dishes, restaurants] }) : query);
  return {
    cartId: rows[0]?.cartId,
    restaurant: rows[0]?.restaurant ?? null,
    lines: rows.map((r) => ({ dish: r.dish, qty: r.qty })),
  };
}

export type CartState = Awaited<ReturnType<typeof readCart>>;
type Restaurant = NonNullable<CartState["restaurant"]>;

export const cartTotal = (lines: CartState["lines"]) => lines.reduce((sum, l) => sum + l.dish.price * l.qty, 0);

function deliveryProblem(user: Customer, restaurant: Restaurant): AppError | null {
  if (user.lat === null || user.lng === null) {
    return new AppError("wrong_city", `Twiggy does not deliver in "${user.city}".`, "Tell the user. Ordering is not possible from this city.");
  }
  if (restaurant.city !== user.city) {
    return new AppError("wrong_city", `${restaurant.name} is in ${restaurant.city}; the user is in ${user.city}.`,
      "Use search_restaurants, which only returns restaurants in the user's city.");
  }
  return null;
}

/** Everything that stops these lines being ordered right now, in the order an agent should fix it. */
export function orderProblems(user: Customer, restaurant: Restaurant, lines: CartState["lines"]): AppError[] {
  const problems: AppError[] = [];
  const delivery = deliveryProblem(user, restaurant);
  if (delivery) problems.push(delivery);
  if (!restaurant.isOpen) {
    problems.push(new AppError("restaurant_closed", `${restaurant.name} is closed and cannot take orders.`,
      `Suggest an open restaurant. To empty the cart, ${REMOVE_HINT} for each dish.`, { restaurant_id: restaurant.id }));
  }
  const unsafe = lines.map((l) => ({ dish_id: l.dish.id, name: l.dish.name, blocks: checkDish(user, l.dish) }))
    .filter((l) => l.blocks.length > 0);
  if (unsafe.length > 0) {
    const list = unsafe.map((u) => `${u.dish_id} ${u.name}: ${u.blocks.map((b) => b.reason).join("; ")}`).join(". ");
    problems.push(new AppError("unsafe_dish", `Not safe for this user. ${list}.`,
      `Do not order it. Offer a safe dish from get_menu; to remove it, ${REMOVE_HINT}.`,
      { dish_ids: unsafe.map((u) => u.dish_id) }));
  }
  return problems;
}

/** A cart the user can build but never order, because nothing delivers there. */
const deliveryWarning = (problem: AppError) =>
  `NOT DELIVERABLE: ${problem.message} This cart cannot be previewed or ordered. Tell the user, and offer dishes from search_restaurants instead.`;

export function cartView(user: Customer, state: CartState) {
  const { restaurant, lines } = state;
  const total = cartTotal(lines);
  const problems = restaurant ? orderProblems(user, restaurant, lines) : [];
  const travel = restaurant && user.lat !== null && user.lng !== null && restaurant.city === user.city
    ? travelMinutes({ lat: restaurant.lat, lng: restaurant.lng }, { lat: user.lat, lng: user.lng })
    : null;
  const undeliverable = problems.find((p) => p.code === "wrong_city");
  return {
    warning: undeliverable ? deliveryWarning(undeliverable) : null,
    restaurant: restaurant
      ? { restaurant_id: restaurant.id, name: restaurant.name, is_open: restaurant.isOpen }
      : null,
    items: lines.map((l) => ({
      dish_id: l.dish.id,
      name: l.dish.name,
      unit_price: l.dish.price,
      quantity: l.qty,
      line_total: l.dish.price * l.qty,
      blocked: checkDish(user, l.dish).map((b) => b.reason),
    })),
    total,
    budget: user.budget,
    over_budget: user.budget !== null && total > user.budget,
    over_budget_by: user.budget === null ? 0 : Math.max(0, total - user.budget),
    needs_reconfirmation_above: RECONFIRM_ABOVE,
    eta_minutes: travel === null ? null : etaMinutes(lines.map((l) => l.dish.prepMinutes), travel),
    can_checkout: lines.length > 0 && problems.length === 0,
    problems: problems.map((p) => ({ code: p.code, message: p.message, hint: p.hint })),
    note: LABEL_NOTE,
  };
}

export async function viewCart(db: Db, userId: string) {
  const [user, state] = await Promise.all([getCustomer(db, userId), readCart(db, userId)]);
  return cartView(user, state);
}

export async function addToCart(db: Db, userId: string, input: AddToCartInput) {
  const { dish_id, quantity, mode } = addToCartInput.parse(input);
  if (mode === "add" && quantity === 0) {
    throw new AppError("invalid_input", "Quantity 0 adds nothing.", 'Use quantity 1 or more, or mode "set" with 0 to remove.');
  }

  const unknownDish = () => new AppError("dish_not_found", "No dish has that dish_id.", "Use a dish_id from search_restaurants or get_menu.");
  if (!isDishId(dish_id)) throw unknownDish();

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Db;
    const user = await lockCustomer(tx, userId);
    const [found] = await tx.select({ dish: dishes, restaurant: restaurantColumns }).from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(dishes.id, dish_id));
    if (!found) throw unknownDish();
    const { dish, restaurant } = found;

    // The cart and everything in it, or one row without a dish for an empty cart.
    const rows = await tx.select({ cartId: carts.id, restaurantId: carts.restaurantId, qty: cartItems.qty, dish: dishes })
      .from(carts)
      .leftJoin(cartItems, eq(cartItems.cartId, carts.id))
      .leftJoin(dishes, eq(dishes.id, cartItems.dishId))
      .where(eq(carts.userId, userId))
      .orderBy(asc(cartItems.dishId));
    const cart = rows[0];
    const lines = rows.flatMap((r) => (r.dish ? [{ dish: r.dish, qty: r.qty! }] : []));
    const current = lines.find((l) => l.dish.id === dish.id)?.qty ?? 0;

    // Removing is always allowed: a user must be able to take out a dish that has become unsafe.
    if (quantity === 0) {
      if (cart && current > 0) {
        await tx.delete(cartItems).where(and(eq(cartItems.cartId, cart.cartId), eq(cartItems.dishId, dish.id)));
        if (lines.length === 1) await tx.update(carts).set({ restaurantId: null }).where(eq(carts.id, cart.cartId));
      }
      return cartView(user, await readCart(tx, userId));
    }

    // Another city is allowed into the cart (with a warning in the result); preview and place refuse it.
    const [problem] = orderProblems(user, restaurant, [{ dish, qty: quantity }]).filter((p) => p.code !== "wrong_city");
    if (problem) throw problem;

    if (lines.length > 0 && cart!.restaurantId !== dish.restaurantId) {
      const held = lines.map((l) => l.dish.id);
      throw new AppError("cart_has_other_restaurant",
        `The cart has dishes from restaurant ${cart!.restaurantId}; ${dish.id} is from ${dish.restaurantId}. One restaurant per cart.`,
        `Ask the user before changing restaurants. If they agree, ${REMOVE_HINT} for each of: ${held.join(", ")}.`,
        { cart_restaurant_id: cart!.restaurantId, dish_ids: held });
    }

    const next = mode === "add" ? current + quantity : quantity;
    if (next > MAX_QUANTITY) {
      throw new AppError("quantity_limit", `That makes ${next} of ${dish.name}; the limit is ${MAX_QUANTITY} per dish.`,
        `Use mode "set" with ${MAX_QUANTITY} or less, and tell the user.`);
    }

    let cartId = cart?.cartId;
    if (cartId === undefined) {
      const [created] = await tx.insert(carts).values({ userId, restaurantId: dish.restaurantId }).returning({ id: carts.id });
      cartId = created!.id;
    } else if (cart!.restaurantId !== dish.restaurantId) {
      await tx.update(carts).set({ restaurantId: dish.restaurantId }).where(eq(carts.id, cartId));
    }
    await tx.insert(cartItems).values({ cartId, dishId: dish.id, qty: next })
      .onConflictDoUpdate({ target: [cartItems.cartId, cartItems.dishId], set: { qty: next } });

    const after = [...lines.filter((l) => l.dish.id !== dish.id), { dish, qty: next }]
      .sort((a, b) => a.dish.id.localeCompare(b.dish.id));
    return cartView(user, { cartId, restaurant, lines: after });
  });
}
