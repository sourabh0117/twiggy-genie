import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/types";
import { dishes, restaurants } from "../db/schema";
import { getCustomer, type Customer } from "./customer";
import { AppError } from "./errors";
import { etaMinutes, travelMinutes } from "./eta";
import { idInput, isRestaurantId, textInput } from "./input";
import { normalizeDiet } from "./normalize";
import { matchesWords, parseQuery } from "./query";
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
  query: textInput(100).optional(),
  cuisine: textInput(50).optional(),
  diet: textInput(30).optional(),
  max_price: z.number().positive().optional(),
  min_spice: spice.optional(),
  max_spice: spice.optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(25).default(10),
  dishes_per_restaurant: z.number().int().min(1).max(25).default(5),
});
export type SearchInput = z.infer<typeof searchInput>;

export const restaurantIdInput = z.strictObject({ restaurant_id: idInput("R001") });

type Dish = typeof dishes.$inferSelect;
interface Restaurant {
  id: string; name: string; city: string; cuisine: string; lat: number; lng: number;
  rating: number; openHours: string; isOpen: boolean;
}

/** null when the user's city is unsupported: there is no delivery point to measure from. */
export function travelFor(user: Customer, r: Restaurant): number | null {
  if (user.lat === null || user.lng === null || r.city !== user.city) return null;
  return travelMinutes({ lat: r.lat, lng: r.lng }, { lat: user.lat, lng: user.lng });
}

export const dishView = (d: Dish, travel: number | null) => ({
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

const singular = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/s$/, "");

interface Candidate {
  dish: Dish;
  restaurant: Restaurant;
  travel: number;
  eta: number;
}

/**
 * How a candidate matches the text of a query: 0 by dish name (or there is no text left to match),
 * 1 only through the restaurant's name or cuisine, null not at all.
 */
function textRank(query: ReturnType<typeof parseQuery>, c: Candidate): 0 | 1 | null {
  if (matchesWords(query.text, c.dish.name)) return 0;
  // Every word together, so "chicken biryani" cannot borrow "biryani" from the restaurant.
  return matchesWords(query.text, `${c.restaurant.name} ${c.restaurant.cuisine}`) ? 1 : null;
}

/** A restaurant asked for by name, which may contain words that would otherwise read as filters. */
const namesRestaurant = (query: ReturnType<typeof parseQuery>, c: Candidate) =>
  query.filters.length > 0 && matchesWords(query.typed, c.restaurant.name);

/** One predicate per optional filter, so an empty result can name the filter that caused it. */
function filtersFor(input: SearchInput, parsed: ReturnType<typeof parseQuery> | null) {
  const filters: { name: string; label: string; test: (c: Candidate) => boolean }[] = [];
  const add = (name: keyof SearchInput, test: (c: Candidate) => boolean) =>
    filters.push({ name, label: `${name}=${JSON.stringify(input[name])}`, test });

  const { cuisine, diet, max_price, min_spice, max_spice, min_rating, max_eta_minutes } = input;
  // One filter per part of the query, so an empty result can say which words caused it.
  if (parsed) {
    const part = (said: string, test: (c: Candidate) => boolean) =>
      filters.push({ name: `query ${said}`, label: `query=${JSON.stringify(said)}`, test: (c) => namesRestaurant(parsed, c) || test(c) });
    for (const f of parsed.filters) part(f.said, (c) => f.test(c.dish, c.restaurant.cuisine));
    if (parsed.text.length > 0) part(parsed.text.join(" "), (c) => textRank(parsed, c) !== null);
  }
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

export type NoMatchReason = "no_delivery" | "not_sold" | "blocked_for_user" | "closed" | "filtered";

/**
 * Why nothing can be ordered, stating only what the data shows. "Not sold" is decided over every dish in
 * the city, before safety, opening hours and filters, so a blocked dish is never called unavailable.
 */
function emptyBecause(
  city: string, input: SearchInput, parsed: ReturnType<typeof parseQuery> | null,
  all: Candidate[], isSafe: (c: Candidate) => boolean,
): { reason: NoMatchReason; because: string } {
  const kinds = [...(input.cuisine ? [input.cuisine] : []), ...(parsed?.filters.flatMap((f) => f.cuisine ?? []) ?? [])];
  const missing = kinds.find((k) => !all.some((c) => singular(c.restaurant.cuisine) === singular(k)));
  if (missing) return { reason: "not_sold", because: `There is no ${missing} restaurant in ${city}.` };

  // What was asked for: the words and the kind of restaurant, without price, spice, time or diet.
  const wanted = all.filter((c) =>
    kinds.every((k) => singular(c.restaurant.cuisine) === singular(k)) &&
    (!parsed || namesRestaurant(parsed, c) || textRank(parsed, c) !== null));
  const what = parsed && parsed.text.length > 0 ? `"${parsed.text.join(" ")}"` : "that";
  if (wanted.length === 0) {
    const together = parsed && parsed.text.length > 1 ? " (all the words together)" : "";
    return { reason: "not_sold", because: `Not sold in ${city}: no dish name or restaurant there matches ${what}${together}.` };
  }
  const safe = wanted.filter(isSafe);
  if (safe.length === 0) {
    return { reason: "blocked_for_user", because: `${city} has matches for ${what}, but the user's diet or allergies rule out every one.` };
  }
  if (safe.every((c) => !c.restaurant.isOpen)) {
    return { reason: "closed", because: `The only safe matches for ${what} in ${city} are at restaurants that are closed now.` };
  }
  return { reason: "filtered", because: `${city} has ${what === "that" ? "dishes of that kind" : what}, but not within the filters used.` };
}

/** Says when results are looser than the words asked for. */
function looseness(parsed: ReturnType<typeof parseQuery> | null, ranks: number[]): string | null {
  if (!parsed || ranks.length === 0) return null;
  const notes: string[] = [];
  if (parsed.usesStarterList) {
    notes.push("Looser match: no dish is labelled as a starter, so these are dishes usually served as one. Tell the user.");
  }
  const loose = ranks.filter((r) => r === 1).length;
  if (loose > 0) {
    notes.push(loose === ranks.length
      ? "Looser match: no dish name matched. These matched the restaurant's name or cuisine only. Tell the user."
      : 'Dishes with matched_by "restaurant" are a looser match: only the restaurant matched, not the dish name. Offer the "dish" ones first.');
  }
  return notes.join(" ") || null;
}

/**
 * The order is fixed, so the same search gives the same list:
 *   restaurants: a dish-name match first, then restaurant rating (high first), travel time, id.
 *   dishes in each: a dish-name match first, then dish rating (high first), price (low first), id.
 */
export async function searchRestaurants(db: Db, userId: string, input: SearchInput) {
  const user = await getCustomer(db, userId);
  if (input.diet && !(DIETS as readonly string[]).includes(normalizeDiet(input.diet))) {
    throw new AppError("invalid_input", `Unknown diet filter "${input.diet}".`, `Use one of: ${DIETS.join(", ")}, or leave it out.`);
  }

  const empty = {
    restaurants: [], closed_restaurants: [], total_restaurants: 0, total_dishes: 0, truncated: false,
    query_read_as: null, match_note: null, budget: user.budget, note: LABEL_NOTE, no_match: null,
  };
  if (user.lat === null) {
    return { ...empty, no_match: { reason: "no_delivery" as const, message: `Twiggy does not deliver in "${user.city}". Tell the user; changing search filters will not help.`, removed_by: [] } };
  }

  const rows = await db.select({ dish: dishes, restaurant: restaurantColumns }).from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(restaurants.city, user.city)).orderBy(asc(dishes.id));
  const inCity: Restaurant[] = [...new Map(rows.map((r) => [r.restaurant.id, r.restaurant])).values()];

  const all: Candidate[] = rows.map(({ dish, restaurant }) => {
    const travel = travelFor(user, restaurant)!;
    return { dish, restaurant, travel, eta: etaMinutes([dish.prepMinutes], travel) };
  });
  const blocksFor = new Map(all.map((c) => [c.dish.id, checkDish(user, c.dish)]));
  const safe = all.filter((c) => blocksFor.get(c.dish.id)!.length === 0);

  const parsed = input.query ? parseQuery(input.query) : null;
  const filters = filtersFor(input, parsed);
  const apply = (list: Candidate[], skip?: string) =>
    list.filter((c) => filters.every((f) => f.name === skip || f.test(c)));
  const matched = apply(safe);
  const orderable = matched.filter((c) => c.restaurant.isOpen);
  const rank = new Map(matched.map((c) => [c.dish.id,
    !parsed ? 0 : namesRestaurant(parsed, c) ? 1 : textRank(parsed, c)!]));
  const rankOf = (c: Candidate) => rank.get(c.dish.id) ?? 0;
  const bestOf = (list: Candidate[]) => Math.min(...list.map(rankOf));

  const group = (list: Candidate[]) => {
    const groups = new Map<string, Candidate[]>();
    for (const c of list) groups.set(c.restaurant.id, [...(groups.get(c.restaurant.id) ?? []), c]);
    // Dish-name matches first, across restaurants as well, so the limit cannot cut them off.
    return [...groups.values()].sort((a, b) =>
      bestOf(a) - bestOf(b) || b[0]!.restaurant.rating - a[0]!.restaurant.rating || a[0]!.travel - b[0]!.travel ||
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
        .sort((a, b) => rankOf(a) - rankOf(b) || b.dish.rating - a.dish.rating || a.dish.price - b.dish.price || a.dish.id.localeCompare(b.dish.id))
        .slice(0, input.dishes_per_restaurant)
        .map((c) => ({ ...dishView(c.dish, c.travel), matched_by: rankOf(c) === 0 ? "dish" as const : "restaurant" as const })),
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
    query_read_as: parsed && parsed.filters.length > 0
      ? [...parsed.filters.map((f) => `"${f.said}" as ${f.means}`),
        ...(parsed.text.length > 0 ? [`"${parsed.text.join(" ")}" as words to find in the name`] : [])].join("; ")
      : null,
    match_note: looseness(parsed, orderable.map(rankOf)),
    budget: user.budget,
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

  const { reason, because } = emptyBecause(user.city, input, parsed, all, (c) => blocksFor.get(c.dish.id)!.length === 0);
  const parts = [because];
  if (reason !== "not_sold" && removedBy.length > 0) parts.push(`Relaxing one of these would help: ${removedBy.map((r) => r.filter).join(", ")}. Ask the user before relaxing it.`);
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
  return { ...result, no_match: { reason, message: parts.join(" "), removed_by: reason === "not_sold" ? [] : removedBy } };
}

export async function getMenu(db: Db, userId: string, restaurantId: string) {
  const [user, found] = await Promise.all([
    getCustomer(db, userId),
    isRestaurantId(restaurantId)
      ? db.select({ restaurant: restaurantColumns, dish: dishes }).from(restaurants)
        .leftJoin(dishes, eq(dishes.restaurantId, restaurants.id))
        .where(eq(restaurants.id, restaurantId)).orderBy(asc(dishes.id))
      : [],
  ]);
  const restaurant = found[0]?.restaurant;
  if (!restaurant) {
    throw new AppError("restaurant_not_found", "No restaurant has that restaurant_id.", "Use a restaurant_id from search_restaurants.");
  }
  const rows = found.flatMap((r) => (r.dish ? [r.dish] : []));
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
    budget: user.budget,
    dishes: checked.filter((c) => c.blocks.length === 0).map((c) => dishView(c.dish, travel)),
    hidden_for_you: {
      count: hidden.length,
      reasons: [...new Set(hidden.flatMap((c) => c.blocks.map((b) => b.reason)))],
    },
    note: LABEL_NOTE,
  };
}

/** The kinds of restaurant in the user's city where something open is safe for them. */
export async function cuisinesFor(db: Db, user: Customer): Promise<string[]> {
  const rows = await db.select({ dish: dishes, cuisine: restaurants.cuisine }).from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(eq(restaurants.city, user.city), eq(restaurants.isOpen, true)));
  return [...new Set(rows.filter((r) => checkDish(user, r.dish).length === 0).map((r) => r.cuisine))].sort();
}
