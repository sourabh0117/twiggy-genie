import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/types";
import { cartItems, carts, dishes, restaurants } from "../db/schema";
import { LABEL_NOTE, restaurantColumns } from "./catalog";
import { getCustomer, lockCustomer, type Customer } from "./customer";
import { AppError } from "./errors";
import { etaMinutes, travelMinutes } from "./eta";
import { checkDish } from "./safety";

export const MAX_QUANTITY = 50;
export const RECONFIRM_ABOVE = 2000;

export const addToCartInput = z.strictObject({
  dish_id: z.string().trim().min(1).max(20),
  quantity: z.number().int().min(0).max(MAX_QUANTITY).default(1),
  mode: z.enum(["add", "set"]).default("add"),
});
export type AddToCartInput = z.infer<typeof addToCartInput>;

const REMOVE_HINT = 'call add_to_cart with that dish_id, mode "set" and quantity 0';

/**
 * The cart with current dish and restaurant rows. `lock` holds those catalogue rows until the
 * transaction ends, so a closure or price change cannot slip in between a check and the order.
 */
export async function readCart(db: Db, userId: string, { lock = false } = {}) {
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId));
  const items = cart
    ? await db.select().from(cartItems).where(eq(cartItems.cartId, cart.id)).orderBy(asc(cartItems.dishId))
    : [];
  if (!cart?.restaurantId || items.length === 0) return { cartId: cart?.id, restaurant: null, lines: [] };

  const restaurantQuery = db.select(restaurantColumns).from(restaurants).where(eq(restaurants.id, cart.restaurantId));
  const [restaurant] = await (lock ? restaurantQuery.for("share") : restaurantQuery);
  const dishQuery = db.select().from(dishes).where(inArray(dishes.id, items.map((i) => i.dishId))).orderBy(asc(dishes.id));
  const rows = await (lock ? dishQuery.for("share") : dishQuery);
  const lines = items.map((i) => ({ dish: rows.find((d) => d.id === i.dishId)!, qty: i.qty }));
  return { cartId: cart.id, restaurant: restaurant!, lines };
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
  const user = await getCustomer(db, userId);
  return cartView(user, await readCart(db, userId));
}

export async function addToCart(db: Db, userId: string, input: AddToCartInput) {
  const { dish_id, quantity, mode } = addToCartInput.parse(input);
  if (mode === "add" && quantity === 0) {
    throw new AppError("invalid_input", "Quantity 0 adds nothing.", 'Use quantity 1 or more, or mode "set" with 0 to remove.');
  }

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Db;
    const user = await lockCustomer(tx, userId);
    const [dish] = await tx.select().from(dishes).where(eq(dishes.id, dish_id));
    if (!dish) throw new AppError("dish_not_found", `No dish "${dish_id}".`, "Use a dish_id from search_restaurants or get_menu.");

    await tx.insert(carts).values({ userId }).onConflictDoNothing({ target: carts.userId });
    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId));
    const items = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart!.id));
    const current = items.find((i) => i.dishId === dish.id)?.qty ?? 0;
    const here = and(eq(cartItems.cartId, cart!.id), eq(cartItems.dishId, dish.id));

    // Removing is always allowed: a user must be able to take out a dish that has become unsafe.
    if (quantity === 0) {
      await tx.delete(cartItems).where(here);
      if (items.every((i) => i.dishId === dish.id)) {
        await tx.update(carts).set({ restaurantId: null }).where(eq(carts.id, cart!.id));
      }
      return cartView(user, await readCart(tx, userId));
    }

    const [restaurant] = await tx.select(restaurantColumns).from(restaurants)
      .where(eq(restaurants.id, dish.restaurantId));
    // Another city is allowed into the cart (with a warning in the result); preview and place refuse it.
    const [problem] = orderProblems(user, restaurant!, [{ dish, qty: quantity }]).filter((p) => p.code !== "wrong_city");
    if (problem) throw problem;

    if (items.length > 0 && cart!.restaurantId !== dish.restaurantId) {
      const held = items.map((i) => i.dishId).sort();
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
    await tx.insert(cartItems).values({ cartId: cart!.id, dishId: dish.id, qty: next })
      .onConflictDoUpdate({ target: [cartItems.cartId, cartItems.dishId], set: { qty: next } });
    await tx.update(carts).set({ restaurantId: dish.restaurantId }).where(eq(carts.id, cart!.id));
    return cartView(user, await readCart(tx, userId));
  });
}
