import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cuisinesFor, getMenu, searchInput, searchRestaurants } from "../../lib/domain/catalog";
import { getCustomer } from "../../lib/domain/customer";
import { mealAt, MEALS, suggestFor } from "../../lib/domain/suggest";
import { clean, db, DISHES, newUser, openIn, rejects, RESTAURANTS } from "./helpers";

beforeAll(clean);
afterAll(clean);

const search = (userId: string, args: object = {}) => searchRestaurants(db, userId, searchInput.parse(args));
const dishesOf = (result: Awaited<ReturnType<typeof search>>) => result.restaurants.flatMap((r) => r.dishes);
const prepOf = new Map(DISHES.map((d) => [d.id, d.prep_minutes]));

/** Independent of lib/domain/eta: Pune centre to the restaurant at 20 km/h, rounded up. */
function travel(restaurantId: string) {
  const r = RESTAURANTS.find((x) => x.id === restaurantId)!;
  const rad = Math.PI / 180;
  const km = 6371 * Math.acos(Math.min(1,
    Math.sin(18.5204 * rad) * Math.sin(r.lat * rad) +
    Math.cos(18.5204 * rad) * Math.cos(r.lat * rad) * Math.cos((r.lng - 73.8567) * rad)));
  return Math.ceil((km / 20) * 60);
}

describe("search", () => {
  it("answers: something spicy under 300 in 30 minutes, vegetarian, no peanuts", async () => {
    const { userId } = await newUser({ diet: "veg", allergens: ["peanut"] });
    const result = await search(userId, { min_spice: 3, max_price: 300, max_eta_minutes: 30, limit: 25 });
    expect(result.total_dishes).toBeGreaterThan(0);
    for (const r of result.restaurants) {
      for (const d of r.dishes) {
        expect(d).toMatchObject({ dish_id: expect.any(String), veg_type: "veg" });
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.spice_level).toBeGreaterThanOrEqual(3);
        expect(d.eta_minutes).toBeLessThanOrEqual(30);
        expect(d.eta_minutes).toBe(prepOf.get(d.dish_id)! + travel(r.restaurant_id));
        expect(d.allergens).not.toContain("peanut");
      }
    }
  });

  it("filters by cuisine, rating, diet and text", async () => {
    const { userId } = await newUser();
    const south = await search(userId, { cuisine: "south indian", min_rating: 4 });
    for (const r of south.restaurants) expect(r).toMatchObject({ cuisine: "South Indian", is_open: true });
    for (const r of south.restaurants) expect(r.rating).toBeGreaterThanOrEqual(4);
    for (const d of dishesOf(await search(userId, { diet: "jain" }))) expect(d).toMatchObject({ veg_type: "veg", jain_friendly: true });
  });

  it.each(["Mumbai", "Hyderabad", "Chennai"])("matches chicken biryani by dish name only in %s", async (city) => {
    const { userId } = await newUser({ city });
    const found = dishesOf(await search(userId, { query: "chicken biryanis", limit: 25, dishes_per_restaurant: 25 }));
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) expect(d.name).toMatch(/chicken.*biryani|biryani.*chicken/i);
  });

  const cityOf = new Map(RESTAURANTS.map((r) => [r.id, r]));
  const base = (name: string) => name.replace(/ \((Combo|Large|Regular|Special)\)$/, "");
  const all = { limit: 25, dishes_per_restaurant: 25 };

  it("reads chinese noodles as a cuisine and a dish", async () => {
    const { userId } = await newUser();
    const result = await search(userId, { query: "chinese noodles", ...all });
    expect(result.total_dishes).toBeGreaterThan(0);
    for (const r of result.restaurants) {
      expect(cityOf.get(r.restaurant_id)!.cuisine).toBe("Chinese");
      for (const d of r.dishes) expect(d).toMatchObject({ name: expect.stringContaining("Noodles"), matched_by: "dish" });
    }
    expect(result.query_read_as).toContain("Chinese restaurants");
    expect(result.match_note).toBeNull();
  });

  it.each(["Mumbai", "Hyderabad", "Chennai"])("reads spicy biryani as spice level and dish in %s", async (city) => {
    const { userId } = await newUser({ city });
    const result = await search(userId, { query: "spicy biryani", ...all });
    const found = dishesOf(result);
    expect(found.some((d) => d.matched_by === "dish")).toBe(true);
    for (const d of found) expect(d.spice_level).toBeGreaterThanOrEqual(3);
    // Dish-name matches come first, within a restaurant and across them, and anything else is flagged.
    const kinds = found.map((d) => d.matched_by);
    for (const d of found) if (d.matched_by === "dish") expect(d.name).toContain("Biryani");
    expect(kinds.indexOf("restaurant") === -1 || result.match_note !== null).toBe(true);
    for (const r of result.restaurants) {
      const inside = r.dishes.map((d) => d.matched_by);
      expect(inside).toEqual([...inside].sort());
    }
  });

  it("reads veg starter as a diet and a course, and says the course is our reading", async () => {
    const { userId } = await newUser();
    const result = await search(userId, { query: "veg starter", ...all });
    expect(result.total_dishes).toBeGreaterThan(0);
    for (const d of dishesOf(result)) {
      expect(d.veg_type).toBe("veg");
      expect(["Chilli Paneer", "Veg Manchurian", "Medu Vada", "Sprouts Chaat", "Bhel Puri", "Pani Puri"]).toContain(base(d.name));
    }
    expect(result.match_note).toContain("Looser match");
  });

  it.each([["not spicy biryani", "Mumbai"], ["non veg biryani", "Hyderabad"]])("reads %s the right way round", async (query, city) => {
    const { userId } = await newUser({ city });
    const found = dishesOf(await search(userId, { query, ...all })).filter((d) => d.matched_by === "dish");
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) {
      if (query.startsWith("not")) expect(d.spice_level).toBeLessThanOrEqual(2);
      else expect(d.veg_type).toBe("nonveg");
    }
  });

  it("names the query word that removed everything", async () => {
    const { userId } = await newUser();
    const result = await search(userId, { query: "spicy sushi" });
    // Not sold at all, so there is no filter to blame.
    expect(result.no_match).toMatchObject({ reason: "not_sold", removed_by: [] });
    expect(result.no_match!.message).toContain('"sushi"');
  });

  it("does not offer another paneer dish from a biryani restaurant as paneer biryani", async () => {
    const { userId } = await newUser();
    const result = await search(userId, { query: "paneer biryani" });
    expect(result.restaurants).toEqual([]);
    expect(result.no_match).not.toBeNull();
  });

  it("explains a fully blocked profile even when the query matches nothing", async () => {
    const { userId } = await newUser({ allergens: ["sesame"] });
    const result = await search(userId, { query: "sushi" });
    expect(result.no_match!.message).toContain("Every dish in Pune is blocked");
    expect(result.no_match!.message).toContain("sesame");
  });

  it("never offers a closed restaurant as orderable", async () => {
    const closed = RESTAURANTS.find((r) => !r.is_open)!;
    const { userId } = await newUser({ city: closed.city });
    const result = await search(userId, { query: closed.name, dishes_per_restaurant: 25 });
    expect(result.restaurants.map((r) => r.restaurant_id)).not.toContain(closed.id);
    expect(result.closed_restaurants).toContainEqual(expect.objectContaining({ restaurant_id: closed.id, is_open: false }));
    expect(await getMenu(db, userId, closed.id)).toMatchObject({ is_open: false, orderable: false });
  });

  it("only shows the user's city", async () => {
    const { userId } = await newUser();
    const local = new Set(openIn("Pune").map((r) => r.id));
    for (const r of (await search(userId, { limit: 25 })).restaurants) expect(local.has(r.restaurant_id)).toBe(true);
    const away = await getMenu(db, userId, openIn("Delhi")[0]!.id);
    expect(away.orderable).toBe(false);
    expect(away.dishes[0]!.eta_minutes).toBeNull();
  });

  it.each([
    ["max_eta_minutes", { max_eta_minutes: 1 }],
    ["max_price", { max_price: 1 }],
  ])("names %s when it removed everything", async (filter, args) => {
    const { userId } = await newUser();
    const result = await search(userId, args);
    expect(result.restaurants).toEqual([]);
    expect(result.no_match!.removed_by.map((r) => r.filter.split("=")[0])).toEqual([filter]);
  });

  it.each([
    ["a dish the city does not sell, with a price filter too", {}, { query: "biryani", max_price: 1 }, "not_sold", "Not sold in Pune"],
    ["a kind of restaurant the city lacks", { city: "Mumbai" }, { query: "dessert under" }, "not_sold", "There is no Desserts restaurant in Mumbai"],
    ["a dish this user cannot eat", { allergens: ["dairy"] }, { query: "paneer butter" }, "blocked_for_user", "rule out every one"],
    ["a dish a filter removed", {}, { query: "paneer butter", max_price: 1 }, "filtered", "not within the filters"],
  ])("gives the true reason for %s", async (_name, profile, args, reason, says) => {
    const { userId } = await newUser(profile);
    const result = await search(userId, args);
    expect(result.restaurants).toEqual([]);
    expect(result.no_match).toMatchObject({ reason });
    expect(result.no_match!.message).toContain(says);
  });

  it("says when the profile, not a filter, removed the matches", async () => {
    const { userId } = await newUser({ diet: "veg" });
    const result = await search(userId, { query: "chicken" });
    expect(result.no_match!.message).toContain("cannot be turned off");
    // Dropping the text would find other dishes; the diet is never listed as something to relax.
    expect(result.no_match!.removed_by.map((r) => r.filter)).toEqual(['query="chicken"']);
  });

  it("lists the cuisines when the asked one is absent", async () => {
    const { userId } = await newUser();
    expect((await search(userId, { cuisine: "Italian" })).no_match!.message).toContain("Cuisines in Pune");
  });

  it("accepts no argument that relaxes the profile", async () => {
    for (const extra of [{ allergens: [] }, { ignore_allergens: true }, { user_id: "x" }, { city: "Delhi" }]) {
      expect(searchInput.safeParse(extra).success).toBe(false);
    }
  });

  it("reports unknown restaurants and diet filters", async () => {
    const { userId } = await newUser();
    await rejects(getMenu(db, userId, "R999"), "restaurant_not_found");
    await rejects(search(userId, { diet: "keto" }), "invalid_input");
  });
});

describe("ranking", () => {
  it("is the documented order, the same on every call", async () => {
    const { userId } = await newUser();
    const args = { query: "paneer", limit: 25, dishes_per_restaurant: 25 };
    const result = await search(userId, args);
    expect(await search(userId, args)).toEqual(result);
    const travelOf = (r: (typeof result.restaurants)[number]) => r.dishes[0]!.eta_minutes! - DISHES.find((d) => d.id === r.dishes[0]!.dish_id)!.prep_minutes;
    const restaurantKey = result.restaurants.map((r) => [r.dishes.some((d) => d.matched_by === "dish") ? 0 : 1, -r.rating, travelOf(r)] as const);
    for (let i = 1; i < restaurantKey.length; i++) {
      const [a, b] = [restaurantKey[i - 1]!, restaurantKey[i]!];
      // Travel is compared loosely: it is rounded here but not in the sort.
      expect(a[0] - b[0] || a[1] - b[1] || Math.min(0, a[2] - b[2] - 1)).toBeLessThanOrEqual(0);
    }
    for (const r of result.restaurants) {
      const sorted = [...r.dishes].sort((a, b) =>
        (a.matched_by === "dish" ? 0 : 1) - (b.matched_by === "dish" ? 0 : 1) || b.rating - a.rating || a.price - b.price || a.dish_id.localeCompare(b.dish_id));
      expect(r.dishes.map((d) => d.dish_id)).toEqual(sorted.map((d) => d.dish_id));
    }
  });
});

describe("the cuisines Genie may suggest", () => {
  const of = async (profile: Parameters<typeof newUser>[0]) =>
    cuisinesFor(db, await getCustomer(db, (await newUser(profile)).userId));

  it("are only those sold in the city that this user can eat", async () => {
    const sold = [...new Set(openIn("Pune").map((r) => r.cuisine))].sort();
    expect(await of({})).toEqual(sold);
    // Every Chinese dish has soy.
    expect(await of({ allergens: ["soy"] })).toEqual(sold.filter((c) => c !== "Chinese"));
    expect(await of({ allergens: ["sesame"] })).toEqual([]);
  });
});

describe("time-of-day suggestions", () => {
  const at = async (profile: Parameters<typeof newUser>[0], hourUtc: number) =>
    suggestFor(db, await getCustomer(db, (await newUser(profile)).userId), new Date(Date.UTC(2026, 11, 26, hourUtc, 0)));

  it("offers only that meal's dishes that are open, safe and within budget", async () => {
    // 14:30 UTC is 20:00 in India.
    const found = await at({ diet: "veg", allergens: ["peanut"], budget: 300 }, 14.5);
    expect(found.meal).toBe("dinner");
    const offered = found.restaurants.flatMap((r) => r.dishes.map((d) => ({ ...d, restaurant: r.restaurant_id })));
    expect(offered.length).toBeGreaterThan(0);
    for (const d of offered) {
      const real = DISHES.find((x) => x.id === d.dish_id)!;
      expect(openIn("Pune").map((r) => r.id)).toContain(d.restaurant);
      expect(MEALS.dinner as readonly string[]).toContain(real.name.replace(/\s*\(.*\)$/, "").toLowerCase());
      expect([real.veg_type, real.allergens.includes("peanut"), real.price <= 300]).toEqual(["veg", false, true]);
    }
    expect(new Set(offered.map((d) => d.name.replace(/\s*\(.*\)$/, ""))).size).toBe(offered.length);
  });

  it("is empty for an allergy the labels cannot answer", async () => {
    expect((await at({ allergens: ["sesame"] }, 14.5)).restaurants).toEqual([]);
  });

  it("names the meal by Indian time", () => {
    const names = [1, 7, 11, 14, 19].map((h) => mealAt(new Date(Date.UTC(2026, 0, 1, h, 0))));
    expect(names).toEqual(["breakfast", "lunch", "evening snack", "dinner", "late night"]);
  });
});
