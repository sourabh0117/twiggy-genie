/**
 * A few dishes that suit the time of day where the user is. No dish is labelled by meal, so the names
 * for each meal are our own choice, listed here. Only dishes that are open, within budget and safe for
 * the user's diet and allergies are offered.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/types";
import { dishes, restaurants } from "../db/schema";
import { dishView, LABEL_NOTE, restaurantColumns, travelFor } from "./catalog";
import type { Customer } from "./customer";
import { checkDish } from "./safety";

export const MEALS = {
  breakfast: ["idli sambar", "masala dosa", "mysore masala dosa", "medu vada", "rava upma", "aloo paratha"],
  lunch: ["veg thali", "dal makhani", "jeera rice", "lemon rice", "chole bhature", "veg dum biryani", "paneer biryani", "egg biryani", "hyderabadi chicken biryani", "mutton biryani"],
  "evening snack": ["vada pav", "pani puri", "bhel puri", "dabeli", "pav bhaji", "sprouts chaat", "chicken kathi roll"],
  dinner: ["paneer butter masala", "kadai paneer", "butter chicken", "rogan josh", "dal makhani", "millet khichdi", "grilled chicken bowl", "veg thali"],
  "late night": ["veg hakka noodles", "egg fried rice", "schezwan fried rice", "chicken kathi roll", "gulab jamun", "chocolate brownie"],
} as const;
export type Meal = keyof typeof MEALS;
const HOW_MANY = 6;

/** Every supported city is in India, which has one time zone. */
export function mealAt(now: Date): Meal {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(now));
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "evening snack";
  if (hour >= 19 && hour < 23) return "dinner";
  return "late night";
}

/** The shape of a search result, so the same dish cards show it. */
export async function suggestFor(db: Db, user: Customer, now = new Date()) {
  const meal = mealAt(now);
  const names = MEALS[meal] as readonly string[];
  const rows = await db.select({ dish: dishes, restaurant: restaurantColumns }).from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(eq(restaurants.city, user.city), eq(restaurants.isOpen, true)));

  // One of each dish: the best rated, then the cheapest.
  const best = new Map<string, (typeof rows)[number]>();
  rows.sort((a, b) => b.dish.rating - a.dish.rating || a.dish.price - b.dish.price || a.dish.id.localeCompare(b.dish.id));
  for (const row of rows) {
    const name = row.dish.name.replace(/\s*\(.*\)\s*$/, "").toLowerCase();
    if (!names.includes(name) || best.has(name)) continue;
    if (user.budget !== null && row.dish.price > user.budget) continue;
    if (checkDish(user, row.dish).length === 0) best.set(name, row);
  }
  const picked = [...best.values()].sort((a, b) => b.dish.rating - a.dish.rating || a.dish.price - b.dish.price || a.dish.id.localeCompare(b.dish.id))
    .slice(0, HOW_MANY);

  return {
    meal,
    restaurants: picked.flatMap(({ dish, restaurant }) => {
      const travel = travelFor(user, restaurant);
      return travel === null ? [] : [{ restaurant_id: restaurant.id, name: restaurant.name, cuisine: restaurant.cuisine, dishes: [dishView(dish, travel)] }];
    }),
    note: LABEL_NOTE,
  };
}
