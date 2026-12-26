import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/types";
import { dishes, restaurants } from "../db/schema";
import { getCustomer, type Customer } from "./customer";
import { AppError } from "./errors";
import { etaMinutes, travelMinutes } from "./eta";
import { normalizeDiet } from "./normalize";
import { checkDish, type Block } from "./safety";
import { DIETS } from "./vocab";

/** Every restaurant column except `description`, which is untrusted and never leaves the server. */
export const restaurantColumns = {
  id: restaurants.id, name: restaurants.name, city: restaurants.city, cuisine: restaurants.cuisine,
  lat: restaurants.lat, lng: restaurants.lng, rating: restaurants.rating,
  openHours: restaurants.openHours, isOpen: restaurants.isOpen,
};

export const LABEL_NOTE = "Diet and allergen information is based on restaurant labels.";

const spice = z.number().int().min(0).max(5);

/** Strict on purpose: there is no argument that relaxes the profile's diet or allergens. */
export const searchInput = z.strictObject({
  query: z.string().trim().max(100).optional(),
  cuisine: z.string().trim().max(50).optional(),
  diet: z.string().trim().max(30).optional(),
  max_price: z.number().positive().optional(),
  min_spice: spice.optional(),
  max_spice: spice.optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(25).default(10),
  dishes_per_restaurant: z.number().int().min(1).max(25).default(5),
});
export type SearchInput = z.infer<typeof searchInput>;

export const restaurantIdInput = z.strictObject({ restaurant_id: z.string().trim().min(1).max(20) });

type Dish = typeof dishes.$inferSelect;
interface Restaurant {
  id: string; name: string; city: string; cuisine: string; lat: number; lng: number;
  rating: number; openHours: string; isOpen: boolean;
}

/** null when the user's city is unsupported: there is no delivery point to measure from. */
function travelFor(user: Customer, r: Restaurant): number | null {
  if (user.lat === null || user.lng === null || r.city !== user.city) return null;
  return travelMinutes({ lat: r.lat, lng: r.lng }, { lat: user.lat, lng: user.lng });
}

const dishView = (d: Dish, travel: number | null) => ({
  dish_id: d.id,
  name: d.name,
  price: d.price,
  spice_level: d.spiceLevel,
  rating: d.rating,
  veg_type: d.vegType,
  jain_friendly: d.jainFriendly,
  allergens: d.allergens,
  eta_minutes: travel === null ? null : etaMinutes([d.prepMinutes], travel),
});

/** "biryanis" matches "biryani"; "7" does not match "17". */
function matchesQuery(query: string, text: string): boolean {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((token) => {
    if (/^\d+$/.test(token)) return words.includes(token);
    const forms = [token, token.replace(/ies$/, "y"), token.replace(/es$/, ""), token.replace(/s$/, "")];
    return words.some((w) => forms.some((f) => f.length > 1 && w.startsWith(f)));
  });
}

const singular = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/s$/, "");

interface Candidate {
  dish: Dish;
  restaurant: Restaurant;
  travel: number;
  eta: number;
}

/** One predicate per optional filter, so an empty result can name the filter that caused it. */
function filtersFor(input: SearchInput) {
  const filters: { name: string; label: string; test: (c: Candidate) => boolean }[] = [];
  const add = (name: keyof SearchInput, test: (c: Candidate) => boolean) =>
    filters.push({ name, label: `${name}=${JSON.stringify(input[name])}`, test });

  const { query, cuisine, diet, max_price, min_spice, max_spice, min_rating, max_eta_minutes } = input;
  // All words in the dish name, or all in the restaurant's. Mixing them would let "chicken biryani"
  // match any chicken dish at a restaurant whose cuisine is Biryani.
  if (query) add("query", (c) => matchesQuery(query, c.dish.name) || matchesQuery(query, `${c.restaurant.name} ${c.restaurant.cuisine}`));
  if (cuisine) add("cuisine", (c) => singular(c.restaurant.cuisine) === singular(cuisine));
  if (diet) {
    // Narrows only: the profile's own diet is checked separately and always.
    const asked = { diet: normalizeDiet(diet), allergens: [], unknownAllergens: [] };
    add("diet", (c) => checkDish(asked, c.dish).length === 0);
  }
  if (max_price !== undefined) add("max_price", (c) => c.dish.price <= max_price);
  if (min_spice !== undefined) add("min_spice", (c) => c.dish.spiceLevel >= min_spice);
  if (max_spice !== undefined) add("max_spice", (c) => c.dish.spiceLevel <= max_spice);
  if (min_rating !== undefined) add("min_rating", (c) => c.restaurant.rating >= min_rating);
  if (max_eta_minutes !== undefined) add("max_eta_minutes", (c) => c.eta <= max_eta_minutes);
  return filters;
}

export async function searchRestaurants(db: Db, userId: string, input: SearchInput) {
  const user = await getCustomer(db, userId);
  if (input.diet && !(DIETS as readonly string[]).includes(normalizeDiet(input.diet))) {
    throw new AppError("invalid_input", `Unknown diet filter "${input.diet}".`, `Use one of: ${DIETS.join(", ")}, or leave it out.`);
  }

  const empty = {
    restaurants: [], closed_restaurants: [], total_restaurants: 0, total_dishes: 0, truncated: false,
    note: LABEL_NOTE, no_match: null,
  };
  if (user.lat === null) {
    return { ...empty, no_match: { message: `Twiggy does not deliver in "${user.city}". Tell the user; changing search filters will not help.`, removed_by: [] } };
  }

  const inCity: Restaurant[] = await db.select(restaurantColumns).from(restaurants)
    .where(eq(restaurants.city, user.city));
  const byId = new Map(inCity.map((r) => [r.id, r]));
  const rows = inCity.length === 0 ? [] : await db.select().from(dishes)
    .where(inArray(dishes.restaurantId, [...byId.keys()])).orderBy(asc(dishes.id));

  const all: Candidate[] = rows.map((dish) => {
    const restaurant = byId.get(dish.restaurantId)!;
    const travel = travelFor(user, restaurant)!;
    return { dish, restaurant, travel, eta: etaMinutes([dish.prepMinutes], travel) };
  });
  const blocksFor = new Map(all.map((c) => [c.dish.id, checkDish(user, c.dish)]));
  const safe = all.filter((c) => blocksFor.get(c.dish.id)!.length === 0);

  const filters = filtersFor(input);
  const apply = (list: Candidate[], skip?: string) =>
    list.filter((c) => filters.every((f) => f.name === skip || f.test(c)));
  const matched = apply(safe);
  const orderable = matched.filter((c) => c.restaurant.isOpen);

  const group = (list: Candidate[]) => {
    const groups = new Map<string, Candidate[]>();
    for (const c of list) groups.set(c.restaurant.id, [...(groups.get(c.restaurant.id) ?? []), c]);
    return [...groups.values()].sort((a, b) =>
      b[0]!.restaurant.rating - a[0]!.restaurant.rating || a[0]!.travel - b[0]!.travel ||
      a[0]!.restaurant.id.localeCompare(b[0]!.restaurant.id));
  };
  const header = (r: Restaurant) => ({ restaurant_id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating });

  const open = group(orderable);
  const result = {
    restaurants: open.slice(0, input.limit).map((list) => ({
      ...header(list[0]!.restaurant),
      is_open: true,
      matching_dishes: list.length,
      dishes: [...list]
        .sort((a, b) => b.dish.rating - a.dish.rating || a.dish.price - b.dish.price || a.dish.id.localeCompare(b.dish.id))
        .slice(0, input.dishes_per_restaurant)
        .map((c) => dishView(c.dish, c.travel)),
    })),
    closed_restaurants: group(matched.filter((c) => !c.restaurant.isOpen)).map((list) => ({
      ...header(list[0]!.restaurant),
      is_open: false,
      message: "Closed now. It cannot take orders.",
      matching_dishes: list.length,
    })),
    total_restaurants: open.length,
    total_dishes: orderable.length,
    truncated: open.length > input.limit || open.some((l) => l.length > input.dishes_per_restaurant),
    note: LABEL_NOTE,
  };
  if (orderable.length > 0) return { ...result, no_match: null };

  // Nothing to order: say what removed it. Diet and allergens are reported but never suggested for removal.
  const openOnly = (list: Candidate[]) => list.filter((c) => c.restaurant.isOpen);
  const removedBy = filters
    .map((f) => ({ filter: f.label, dishes_without_it: openOnly(apply(safe, f.name)).length }))
    .filter((r) => r.dishes_without_it > 0);
  const unsafe = openOnly(apply(all.filter((c) => blocksFor.get(c.dish.id)!.length > 0)));
  const reasons = [...new Set(unsafe.flatMap((c) => blocksFor.get(c.dish.id)!.map((b: Block) => b.reason)))];

  const parts = ["No orderable dish matches."];
  if (removedBy.length > 0) parts.push(`Relaxing one of these would help: ${removedBy.map((r) => r.filter).join(", ")}. Ask the user before relaxing it.`);
  else if (filters.length > 1 && openOnly(safe).length > 0) parts.push("No single filter is the cause; try fewer filters together.");
  if (unsafe.length > 0) parts.push(`${unsafe.length} matching dish(es) are excluded by the user's diet or allergies (${reasons.slice(0, 4).join("; ")}). This cannot be turned off.`);
  if (safe.length === 0 && all.length > 0) {
    const why = [...new Set(all.flatMap((c) => blocksFor.get(c.dish.id)!.map((b) => b.reason)))];
    parts.push(`Every dish in ${user.city} is blocked for this user (${why.slice(0, 4).join("; ")}). Changing filters will not help; tell the user.`);
  }
  if (result.closed_restaurants.length > 0) parts.push("Some matches are only at closed restaurants.");
  if (input.cuisine && !inCity.some((r) => singular(r.cuisine) === singular(input.cuisine!))) {
    parts.push(`Cuisines in ${user.city}: ${[...new Set(inCity.map((r) => r.cuisine))].sort().join(", ")}.`);
  }
  return { ...result, no_match: { message: parts.join(" "), removed_by: removedBy } };
}

export async function getMenu(db: Db, userId: string, restaurantId: string) {
  const user = await getCustomer(db, userId);
  const [restaurant] = await db.select(restaurantColumns).from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!restaurant) {
    throw new AppError("restaurant_not_found", `No restaurant "${restaurantId}".`, "Use a restaurant_id from search_restaurants.");
  }
  const rows = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurant.id)).orderBy(asc(dishes.id));
  const travel = travelFor(user, restaurant);
  const checked = rows.map((dish) => ({ dish, blocks: checkDish(user, dish) }));
  const hidden = checked.filter((c) => c.blocks.length > 0);

  const problems: string[] = [];
  if (!restaurant.isOpen) problems.push("This restaurant is closed and cannot take orders. Suggest an open one.");
  if (travel === null) problems.push(`It does not deliver to ${user.city}. Use search_restaurants to find places that do.`);

  return {
    restaurant_id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    rating: restaurant.rating,
    open_hours: restaurant.openHours,
    is_open: restaurant.isOpen,
    orderable: problems.length === 0,
    problems,
    dishes: checked.filter((c) => c.blocks.length === 0).map((c) => dishView(c.dish, travel)),
    hidden_for_you: {
      count: hidden.length,
      reasons: [...new Set(hidden.flatMap((c) => c.blocks.map((b) => b.reason)))],
    },
    note: LABEL_NOTE,
  };
}
