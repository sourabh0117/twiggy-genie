import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { carts, dishes, users } from "../../lib/db/schema";
import { addToCart, viewCart } from "../../lib/domain/cart";
import { getMenu, searchInput, searchRestaurants } from "../../lib/domain/catalog";
import { placeOrder, previewOrder } from "../../lib/domain/orders";
import { updateProfile } from "../../lib/domain/profile";
import {
  clean, db, findDish, menuOf, newUser, openIn, orderCount, rejects, restoreCatalogue, RESTAURANTS,
  setDish, setRestaurantCity, type RawDish,
} from "./helpers";

beforeAll(clean);
afterEach(restoreCatalogue);
afterAll(clean);

const add = (userId: string, dishId: string, quantity = 1, mode: "add" | "set" = "add") =>
  addToCart(db, userId, { dish_id: dishId, quantity, mode });
const search = (userId: string, args: object = {}) => searchRestaurants(db, userId, searchInput.parse(args));

const DIET_OK: Record<string, (d: RawDish) => boolean> = {
  veg: (d) => d.veg_type === "veg",
  jain: (d) => d.veg_type === "veg" && d.jain_friendly,
  eggetarian: (d) => d.veg_type !== "nonveg",
  nonveg: () => true,
};

describe.each(Object.keys(DIET_OK))("diet %s with peanut and dairy allergies", (diet) => {
  const allergens = ["peanut", "dairy"];
  const allowed = (d: RawDish) => DIET_OK[diet]!(d) && !d.allergens.some((a) => allergens.includes(a));

  it("sees exactly the safe dishes on every Pune menu", async () => {
    const { userId } = await newUser({ diet, allergens });
    const menus = await Promise.all(RESTAURANTS.filter((r) => r.city === "Pune").map((r) => getMenu(db, userId, r.id)));
    for (const menu of menus) {
      expect(menu.dishes.map((d) => d.dish_id)).toEqual(menuOf(menu.restaurant_id).filter(allowed).map((d) => d.id));
      expect(menu.dishes.length + menu.hidden_for_you.count).toBe(25);
    }
  });

  it("gets only safe dishes from search, whatever it asks for", async () => {
    const { userId } = await newUser({ diet, allergens });
    const byId = new Map(openIn("Pune").flatMap((r) => menuOf(r.id)).map((d) => [d.id, d]));
    for (const args of [{}, { diet: "nonveg" }, { query: "paneer" }, { max_spice: 5 }]) {
      const result = await search(userId, { ...args, limit: 25, dishes_per_restaurant: 25 });
      for (const dish of result.restaurants.flatMap((r) => r.dishes)) expect(allowed(byId.get(dish.dish_id)!)).toBe(true);
    }
  });

  it("cannot add a dish with a listed allergen or the wrong diet", async () => {
    const { userId } = await newUser({ diet, allergens });
    const traps = [
      findDish("Pune", (d) => DIET_OK[diet]!(d) && d.allergens.includes("peanut")),
      findDish("Pune", (d) => DIET_OK[diet]!(d) && d.allergens.includes("dairy")),
      ...(diet === "nonveg" ? [] : [findDish("Pune", (d) => !DIET_OK[diet]!(d) && d.allergens.length === 0)]),
    ];
    for (const trap of traps) await rejects(add(userId, trap.id), "unsafe_dish");
    expect((await viewCart(db, userId)).items).toEqual([]);
    expect((await add(userId, findDish("Pune", allowed).id)).items).toHaveLength(1);
  });
});

describe("profiles that cannot be checked", () => {
  it.each([
    ["an unknown allergen", { allergens: ["sesame"] }],
    ["an unknown diet", { diet: "vegan" }],
  ])("blocks every dish for %s", async (_name, profile) => {
    const { userId } = await newUser(profile);
    const result = await search(userId);
    expect(result.restaurants).toEqual([]);
    expect(result.no_match!.message).toContain("cannot be turned off");
    expect((await getMenu(db, userId, openIn("Pune")[0]!.id)).dishes).toEqual([]);
    await rejects(add(userId, findDish("Pune").id), "unsafe_dish");
  });

  it("offers nothing and cannot order in an unsupported city", async () => {
    const { userId } = await newUser({ city: "Jaipur" });
    expect((await search(userId)).no_match!.message).toContain("does not deliver");
    expect((await add(userId, findDish("Pune").id)).warning).toContain("does not deliver");
    await rejects(previewOrder(db, userId), "wrong_city");
    expect(await orderCount(userId)).toBe(0);
  });
});

describe("unclear labels", () => {
  it.each([
    ["veg_type", { vegType: null }, { diet: "veg" }],
    ["jain_friendly", { jainFriendly: null }, { diet: "jain" }],
    ["allergens", { allergens: null }, { allergens: ["peanut"] }],
  ] as const)("a null %s blocks the users it could affect", async (_name, patch, profile) => {
    const dish = findDish("Pune", (d) => d.veg_type === "veg" && d.jain_friendly && d.allergens.length === 0);
    const { userId } = await newUser({ ...profile, allergens: "allergens" in profile ? [...profile.allergens] : [] });
    expect((await add(userId, dish.id)).items).toHaveLength(1);
    await add(userId, dish.id, 0, "set");
    await setDish(dish.id, patch);
    await rejects(add(userId, dish.id), "unsafe_dish");
    await rejects(add(userId, dish.id, 2, "set"), "unsafe_dish");
    expect((await getMenu(db, userId, dish.restaurant_id)).dishes.map((d) => d.dish_id)).not.toContain(dish.id);
  });
});

describe("profile or labels changed after the dish was added", () => {
  const dish = () => findDish("Pune", (d) => d.veg_type === "nonveg" && d.allergens.includes("dairy"));

  it.each([
    ["an allergy", { allergens: ["dairy"] }],
    ["an unknown allergy", { allergens: ["sesame"] }],
    ["a stricter diet", { diet: "jain" }],
  ])("refuses preview and place after adding %s, and still lets the dish be removed", async (_name, change) => {
    const { userId } = await newUser();
    await add(userId, dish().id);
    const preview = await previewOrder(db, userId);
    await updateProfile(db, userId, change);

    await rejects(placeOrder(db, userId, preview.confirmation_id), "unsafe_dish");
    await rejects(previewOrder(db, userId), "unsafe_dish");
    const view = await viewCart(db, userId);
    expect(view.can_checkout).toBe(false);
    expect(view.items[0]!.blocked).not.toEqual([]);
    expect(await orderCount(userId)).toBe(0);

    expect((await add(userId, dish().id, 0, "set")).items).toEqual([]);
    const [cart] = await db.select().from(carts).where(eq(carts.userId, userId));
    expect(cart!.restaurantId).toBeNull();
  });

  it("refuses to place when the dish's allergens change after preview", async () => {
    const { userId } = await newUser({ allergens: ["peanut"] });
    const safe = findDish("Pune", (d) => d.allergens.length === 0);
    await add(userId, safe.id);
    const { confirmation_id } = await previewOrder(db, userId);
    await setDish(safe.id, { allergens: ["peanut"] });
    await rejects(placeOrder(db, userId, confirmation_id), "unsafe_dish");
    expect(await orderCount(userId)).toBe(0);
  });

  it("waits for a profile edit in progress and judges the new profile", async () => {
    const { userId } = await newUser();
    await add(userId, dish().id);
    const { confirmation_id } = await previewOrder(db, userId);
    let placing!: Promise<unknown>;
    await db.transaction(async (tx) => {
      await tx.update(users).set({ allergens: ["dairy"] }).where(eq(users.id, userId));
      placing = placeOrder(db, userId, confirmation_id).catch((e) => e);
      await new Promise((r) => setTimeout(r, 2000));
    });
    expect(await placing).toMatchObject({ code: "unsafe_dish" });
    expect(await orderCount(userId)).toBe(0);
  });
});

describe("cart rules", () => {
  it("refuses a second restaurant without touching the cart", async () => {
    const { userId } = await newUser();
    const first = findDish("Pune");
    const second = findDish("Pune", () => true, first.restaurant_id);
    await add(userId, first.id, 2);
    await expect(add(userId, second.id)).rejects.toMatchObject({
      code: "cart_has_other_restaurant", details: { dish_ids: [first.id] },
    });
    expect((await viewCart(db, userId)).items).toMatchObject([{ dish_id: first.id, quantity: 2 }]);
    await add(userId, first.id, 0, "set");
    expect((await add(userId, second.id)).items).toMatchObject([{ dish_id: second.id }]);
  });

  it("adds, sets and caps quantities", async () => {
    const { userId } = await newUser();
    const { id } = findDish("Pune");
    await add(userId, id);
    expect((await add(userId, id)).items[0]!.quantity).toBe(2);
    expect((await add(userId, id, 5, "set")).items[0]!.quantity).toBe(5);
    await rejects(add(userId, id, 46), "quantity_limit");
    await rejects(add(userId, id, 0), "invalid_input");
    await expect(add(userId, id, 51, "set")).rejects.toThrow();
    expect((await viewCart(db, userId)).items[0]!.quantity).toBe(5);
  });

  it("keeps both of two simultaneous adds", async () => {
    const { userId } = await newUser();
    const { id } = findDish("Pune");
    await Promise.all([add(userId, id), add(userId, id), add(userId, id)]);
    expect((await viewCart(db, userId)).items[0]!.quantity).toBe(3);
  });

  it("takes another city's dish with a warning, then refuses to preview or place it", async () => {
    const { userId } = await newUser();
    const cart = await add(userId, findDish("Delhi").id);
    expect(cart.items).toHaveLength(1);
    expect(cart).toMatchObject({ can_checkout: false, eta_minutes: null });
    expect(cart.warning).toContain("NOT DELIVERABLE");
    expect(cart.problems.map((p) => p.code)).toEqual(["wrong_city"]);
    await rejects(previewOrder(db, userId), "wrong_city");
    expect(await orderCount(userId)).toBe(0);
  });

  it("refuses at place when the cart is in another city", async () => {
    const { userId } = await newUser();
    const dish = findDish("Pune");
    expect((await add(userId, dish.id)).warning).toBeNull();
    const { confirmation_id } = await previewOrder(db, userId);
    // The restaurant moves; the user's address does not, so only the city check can catch it.
    await setRestaurantCity(dish.restaurant_id, "Delhi");
    await rejects(placeOrder(db, userId, confirmation_id), "wrong_city");
    expect(await orderCount(userId)).toBe(0);
  });

  it("keeps the diet and allergen checks for another city's dish", async () => {
    const { userId } = await newUser({ diet: "veg", allergens: ["peanut"] });
    await rejects(add(userId, findDish("Delhi", (d) => d.veg_type === "nonveg").id), "unsafe_dish");
    await rejects(add(userId, findDish("Delhi", (d) => d.allergens.includes("peanut")).id), "unsafe_dish");
    expect((await viewCart(db, userId)).items).toEqual([]);
  });

  it("refuses a closed restaurant and an unknown dish", async () => {
    const { userId } = await newUser();
    const closed = RESTAURANTS.find((r) => !r.is_open)!;
    const local = await newUser({ city: closed.city });
    const [dish] = await db.select().from(dishes).where(eq(dishes.restaurantId, closed.id)).limit(1);
    await rejects(add(local.userId, dish!.id), "restaurant_closed");
    await rejects(add(userId, "D9999"), "dish_not_found");
    await rejects(previewOrder(db, userId), "empty_cart");
  });
});
