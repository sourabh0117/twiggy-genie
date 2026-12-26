import { eq } from "drizzle-orm";
import { expect } from "vitest";
import dishData from "../../data/dishes.json";
import restaurantData from "../../data/restaurants.json";
import { getDb } from "../../lib/db";
import { dishes, orders, rateLimits, restaurants, users } from "../../lib/db/schema";
import { createEvalUser, userIdForApiToken } from "../../lib/domain/auth";
import { addToCart } from "../../lib/domain/cart";
import type { ErrorCode } from "../../lib/domain/errors";

export const db = getDb();

/** The raw dataset, so expectations do not come from the code under test. */
export const DISHES = dishData;
export const RESTAURANTS = restaurantData;
export type RawDish = (typeof dishData)[number];

export const clean = async () => {
  await db.delete(users);
  await db.delete(rateLimits);
};

export interface Profile {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number | null;
}

export async function newUser(over: Profile = {}) {
  const token = await createEvalUser(db, { diet: "nonveg", allergens: [], city: "Pune", ...over });
  return { token, userId: (await userIdForApiToken(db, token))! };
}

export const openIn = (city: string) => RESTAURANTS.filter((r) => r.city === city && r.is_open);
export const menuOf = (restaurantId: string) => DISHES.filter((d) => d.restaurant_id === restaurantId);

/** A dish at an open restaurant in the city that matches. */
export function findDish(city: string, match: (d: RawDish) => boolean = () => true, skipRestaurant?: string): RawDish {
  const ids = new Set(openIn(city).map((r) => r.id).filter((id) => id !== skipRestaurant));
  const found = DISHES.find((d) => ids.has(d.restaurant_id) && match(d));
  if (!found) throw new Error(`no dish in ${city} matches`);
  return found;
}

/** A user with a priced cart: one restaurant, prices forced so totals are exact. */
export async function cartWith(prices: number[], profile: Profile = {}) {
  const user = await newUser(profile);
  const restaurant = openIn(profile.city ?? "Pune")[0]!;
  const picked = menuOf(restaurant.id).slice(0, prices.length);
  for (const [i, dish] of picked.entries()) {
    await setDish(dish.id, { price: prices[i]! });
    await addToCart(db, user.userId, { dish_id: dish.id, quantity: 1, mode: "add" });
  }
  return { ...user, restaurant, dishes: picked };
}

// Catalogue edits are undone after each test. The next run's seed also overwrites them.
const undo: (() => Promise<unknown>)[] = [];

export async function setDish(id: string, patch: Partial<typeof dishes.$inferInsert>) {
  const [before] = await db.select().from(dishes).where(eq(dishes.id, id));
  undo.push(() => db.update(dishes).set(before!).where(eq(dishes.id, id)));
  await db.update(dishes).set(patch).where(eq(dishes.id, id));
}

export async function setOpen(restaurantId: string, isOpen: boolean) {
  const [before] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  undo.push(() => db.update(restaurants).set({ isOpen: before!.isOpen }).where(eq(restaurants.id, restaurantId)));
  await db.update(restaurants).set({ isOpen }).where(eq(restaurants.id, restaurantId));
}

export async function setRestaurantCity(restaurantId: string, city: string) {
  const [before] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  undo.push(() => db.update(restaurants).set({ city: before!.city }).where(eq(restaurants.id, restaurantId)));
  await db.update(restaurants).set({ city }).where(eq(restaurants.id, restaurantId));
}

export async function restoreCatalogue() {
  while (undo.length > 0) await undo.pop()!();
}

export const orderCount = async (userId: string) =>
  (await db.select().from(orders).where(eq(orders.userId, userId))).length;

export async function rejects(promise: Promise<unknown>, code: ErrorCode) {
  await expect(promise).rejects.toMatchObject({ code, hint: expect.stringMatching(/\S/) });
}
