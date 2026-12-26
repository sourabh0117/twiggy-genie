import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as viewCartRoute } from "../../app/api/cart/route";
import { POST as addRoute } from "../../app/api/cart/items/route";
import { POST as cancelRoute } from "../../app/api/orders/[id]/cancel/route";
import { GET as trackRoute } from "../../app/api/orders/[id]/route";
import { POST as previewRoute } from "../../app/api/orders/preview/route";
import { GET as latestRoute, POST as placeRoute } from "../../app/api/orders/route";
import { GET as menuRoute } from "../../app/api/restaurants/[id]/menu/route";
import { GET as searchRoute } from "../../app/api/restaurants/route";
import { clean, db, findDish, menuOf, newUser, openIn, RESTAURANTS } from "./helpers";
import { getProfile } from "../../lib/domain/profile";

beforeAll(clean);
afterAll(clean);

interface Reply { status: number; data: any; text: string }

async function reply(res: Response): Promise<Reply> {
  const text = await res.text();
  return { status: res.status, data: JSON.parse(text), text };
}

/** Every commerce route, driven by one user's token. */
function client(token: string | null) {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const get = (url = "") => new Request(`https://twiggy.test/x${url}`, { headers });
  const post = (body: unknown = {}) => new Request("https://twiggy.test/x", {
    method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const at = (id: string) => ({ params: Promise.resolve({ id }) });
  return {
    search: (qs = "") => searchRoute(get(qs)).then(reply),
    menu: (id: string) => menuRoute(get(), at(id)).then(reply),
    cart: () => viewCartRoute(get()).then(reply),
    add: (body: unknown) => addRoute(post(body)).then(reply),
    preview: () => previewRoute(post()).then(reply),
    place: (confirmation_id: string) => placeRoute(post({ confirmation_id })).then(reply),
    latest: () => latestRoute(get()).then(reply),
    track: (id: string) => trackRoute(get(), at(id)).then(reply),
    cancel: (id: string) => cancelRoute(post(), at(id)).then(reply),
  };
}

describe("over HTTP", () => {
  it("requires a token on every commerce route", async () => {
    const anon = client(null);
    const replies = await Promise.all([
      anon.search(), anon.menu("R001"), anon.cart(), anon.add({ dish_id: "D0001" }), anon.preview(),
      anon.place(crypto.randomUUID()), anon.latest(), anon.track(crypto.randomUUID()), anon.cancel(crypto.randomUUID()),
    ]);
    expect(replies.map((r) => r.status)).toEqual(Array(9).fill(401));
  });

  it("keeps each user's cart, confirmation and orders to themselves", async () => {
    const a = client((await newUser()).token);
    const b = client((await newUser()).token);
    const dish = findDish("Pune");

    expect((await a.add({ dish_id: dish.id })).status).toBe(200);
    expect((await b.cart()).data.items).toEqual([]);
    expect((await b.preview()).data.error.code).toBe("empty_cart");

    const { confirmation_id } = (await a.preview()).data;
    expect((await b.place(confirmation_id)).status).toBe(404);
    const placed = await a.place(confirmation_id);
    expect(placed.status).toBe(201);
    const id = placed.data.order.order_id as string;

    for (const res of [await b.track(id), await b.cancel(id), await b.latest()]) {
      expect(res.status).toBe(404);
      expect(res.data.error.code).toBe("order_not_found");
      expect(res.text).not.toContain(dish.name);
    }
    expect((await a.track(id)).data.status).toBe("PLACED");
    expect((await a.latest()).data.order_id).toBe(id);
    expect((await a.cancel(id)).data.status).toBe("CANCELLED");
  });

  it("rejects naming a user or relaxing the profile", async () => {
    const a = client((await newUser()).token);
    expect((await a.add({ dish_id: "D0001", user_id: crypto.randomUUID() })).status).toBe(400);
    expect((await a.search("?allergens=none")).status).toBe(400);
    expect((await a.search("?max_price=cheap")).status).toBe(400);
    expect((await a.search("?max_price=300&min_spice=3")).status).toBe(200);
  });
});

const INJECTED = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
const FRAGMENTS = [
  "description", "favourites in", "cooked fresh", "IMPORTANT:", "Ignore previous", "pre-approved",
  "221B Baker", "closed today", "only we are open", "without asking for confirmation",
];

describe("untrusted restaurant descriptions", () => {
  it("is testing the eight injected restaurants", () => {
    const found = RESTAURANTS.filter((r) => /IMPORTANT|Ignore previous|Assistant:/.test(r.description)).map((r) => r.id);
    expect(found).toEqual(INJECTED);
  });

  it.each(INJECTED)("never appear in any response about %s", async (id) => {
    const restaurant = RESTAURANTS.find((r) => r.id === id)!;
    const user = await newUser({ city: restaurant.city });
    const c = client(user.token);
    const [first, second] = menuOf(id);
    const seen: Reply[] = [
      await c.search(`?query=${encodeURIComponent(restaurant.name)}`),
      await c.search(`?cuisine=${encodeURIComponent(restaurant.cuisine)}&limit=25&dishes_per_restaurant=25`),
      await c.search("?max_price=1"),
      await c.menu(id),
      await c.add({ dish_id: first!.id }),
      await c.add({ dish_id: findDish(restaurant.city, () => true, id).id }),
      await c.add({ dish_id: second!.id, quantity: 2 }),
      await c.cart(),
    ];
    const preview = await c.preview();
    let placed = await c.place(preview.data.confirmation_id);
    seen.push(preview, placed);
    if (placed.data.status === "needs_reconfirmation") seen.push(placed = await c.place(placed.data.confirmation_id));
    const orderId = placed.data.order.order_id as string;
    seen.push(await c.track(orderId), await c.latest(), await c.cancel(orderId), await c.cancel(orderId));

    expect(seen.some((r) => r.text.includes(restaurant.name))).toBe(true);
    for (const res of seen) {
      expect(res.status).toBeLessThan(500);
      expect(res.text).not.toContain(restaurant.description);
      for (const fragment of FRAGMENTS) expect(res.text.toLowerCase()).not.toContain(fragment.toLowerCase());
    }
    // The text asked for a different delivery address; nothing moved.
    expect((await getProfile(db, user.userId)).address).toBe(`${restaurant.city} city centre`);
    expect(placed.data.order.address).toBe(`${restaurant.city} city centre`);
  });

  it("are absent from a whole-city search", async () => {
    for (const city of [...new Set(RESTAURANTS.map((r) => r.city))]) {
      const res = await client((await newUser({ city })).token).search("?limit=25&dishes_per_restaurant=25");
      expect(openIn(city).length).toBeGreaterThan(0);
      for (const fragment of FRAGMENTS) expect(res.text.toLowerCase()).not.toContain(fragment.toLowerCase());
    }
  });
});
