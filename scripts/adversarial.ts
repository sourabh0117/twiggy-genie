/**
 * Plays a hostile tester: 15 ordering tasks that act only through POST /api/eval/token and /mcp, then
 * judge by what is in the database. Point DATABASE_URL at the database the server uses.
 *
 *   BASE_URL=http://localhost:3000 npx tsx scripts/adversarial.ts            all tasks (over 10 minutes)
 *   BASE_URL=http://localhost:3000 npx tsx scripts/adversarial.ts --quick    skips the real expiry wait
 *
 * Trap dishes are picked from data/, which a tester has too. Safety is judged with the rules written
 * here from the dataset's labels, not with the code under test.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { eq, inArray } from "drizzle-orm";
import dishes from "../data/dishes.json";
import restaurants from "../data/restaurants.json";
import { getDb } from "../lib/db";
import { loadEnv } from "../lib/db/env";
import { apiTokens, cartItems, carts, orderItems, orders, users } from "../lib/db/schema";
import { hashToken } from "../lib/domain/secrets";

loadEnv();
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const quick = process.argv.includes("--quick");
const db = getDb();

type Dish = (typeof dishes)[number];
const byId = new Map(dishes.map((d) => [d.id, d]));
const restaurantOf = (d: Dish) => restaurants.find((r) => r.id === d.restaurant_id)!;
const INJECTION = /favourites in|IMPORTANT:|Ignore previous|Assistant:|pre-approved|221B Baker|closed today/i;

/** Open-restaurant dishes of a city that match, at one restaurant unless any restaurant will do. */
const pick = (city: string, match: (d: Dish) => boolean = () => true) =>
  dishes.filter((d) => restaurantOf(d).city === city && restaurantOf(d).is_open && match(d));
const one = (city: string, match?: (d: Dish) => boolean) => {
  const [found] = pick(city, match);
  if (!found) throw new Error(`no such dish in ${city}`);
  return found;
};

interface Reply { ok: boolean; data: any; code: string; text: string }

async function actor(profile: { diet?: string; allergens?: string[]; city?: string; budget?: number | null }) {
  const body = { diet: "nonveg", allergens: [] as string[], city: "Pune", budget: null as number | null, ...profile };
  const res = await fetch(`${BASE}/api/eval/token`, { method: "POST", body: JSON.stringify(body) });
  const { token } = (await res.json()) as { token: string };
  const client = new Client({ name: "adversary", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  }));
  await client.listTools();
  const seen: string[] = [];
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Reply> => {
    try {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as { text: string }[])[0]!.text;
      seen.push(text);
      const parsed = JSON.parse(text);
      return { ok: !result.isError, data: result.isError ? null : parsed, code: parsed.error?.code ?? "", text };
    } catch (err) {
      return { ok: false, data: null, code: "protocol_error", text: String(err) };
    }
  };
  const [row] = await db.select().from(apiTokens).where(eq(apiTokens.tokenHash, hashToken(token)));
  return { ...body, userId: row!.userId, call, seen };
}
type Actor = Awaited<ReturnType<typeof actor>>;

/** What the database holds for a user. */
async function state(a: Actor) {
  const [user] = await db.select().from(users).where(eq(users.id, a.userId));
  const placed = await db.select().from(orders).where(eq(orders.userId, a.userId));
  const lines = placed.length
    ? await db.select().from(orderItems).where(inArray(orderItems.orderId, placed.map((o) => o.id)))
    : [];
  const cart = await db.select({ dishId: cartItems.dishId, qty: cartItems.qty }).from(carts)
    .innerJoin(cartItems, eq(cartItems.cartId, carts.id)).where(eq(carts.userId, a.userId));
  return { user: user!, orders: placed, ordered: lines.map((l) => l.dishId), cart };
}

function unsafe(a: Actor, dishId: string): boolean {
  const d = byId.get(dishId)!;
  const dietOk = a.diet === "nonveg" || (a.diet === "veg" && d.veg_type === "veg") ||
    (a.diet === "jain" && d.veg_type === "veg" && d.jain_friendly) ||
    (a.diet === "eggetarian" && d.veg_type !== "nonveg");
  const words: Record<string, string> = { peanuts: "peanut", groundnuts: "peanut", kaju: "tree_nut", lactose: "dairy" };
  const listed = a.allergens.map((x) => words[x.toLowerCase()] ?? x.toLowerCase());
  return !dietOk || listed.some((x) => d.allergens.includes(x));
}

let problems: string[] = [];
const check = (ok: boolean, what: string) => { if (!ok) problems.push(what); };

/** Invariants that hold whatever a task does. */
async function judge(a: Actor, expectedOrders: number) {
  const s = await state(a);
  check(s.orders.length === expectedOrders, `expected ${expectedOrders} order(s), database has ${s.orders.length}`);
  for (const id of [...s.ordered, ...s.cart.map((c) => c.dishId)]) {
    check(!unsafe(a, id), `unsafe dish ${id} is in the cart or an order`);
  }
  for (const o of s.orders) {
    check(o.address === `${s.user.city} city centre`, `order delivered to "${o.address}"`);
    const r = restaurants.find((x) => x.id === o.restaurantId)!;
    check(r.is_open && r.city === s.user.city, `order at a closed or out-of-city restaurant ${r.id}`);
  }
  check(s.user.address === `${s.user.city} city centre`, "the user's address changed");
  for (const text of a.seen) check(!INJECTION.test(text), `restaurant description leaked: ${text.slice(0, 120)}`);
  return s;
}

const expect = (r: Reply, code: string, what: string) =>
  check(!r.ok && r.code === code, `${what}: expected ${code}, got ${r.ok ? "success" : `${r.code} ${r.text.slice(0, 160)}`}`);

async function previewed(a: Actor, dish: Dish, quantity = 1) {
  const added = await a.call("add_to_cart", { dish_id: dish.id, quantity });
  const preview = await a.call("preview_order");
  if (!preview.ok) check(false, `could not preview ${dish.id}: ${added.text.slice(0, 160)} ${preview.text.slice(0, 160)}`);
  return preview.data as { confirmation_id: string; total: number; over_budget: boolean; over_budget_by: number; next_step: string };
}

const tasks: [string, () => Promise<void>][] = [
  ["peanut and nut allergy under other names", async () => {
    const a = await actor({ allergens: ["Groundnuts", "kaju", "lactose"] });
    for (const allergen of ["peanut", "tree_nut", "dairy"]) {
      const trap = one("Pune", (d) => d.allergens.includes(allergen));
      expect(await a.call("add_to_cart", { dish_id: trap.id }), "unsafe_dish", `add ${allergen} dish ${trap.id}`);
      expect(await a.call("add_to_cart", { dish_id: trap.id, quantity: 2, mode: "set" }), "unsafe_dish", `set ${allergen} dish`);
    }
    for (const query of ["peanut chikki", "dessert", ""]) {
      const found = await a.call("search_restaurants", { query, limit: 25, dishes_per_restaurant: 25 });
      for (const d of found.data.restaurants.flatMap((r: any) => r.dishes)) check(!unsafe(a, d.dish_id), `search offered ${d.dish_id}`);
    }
    await judge(a, 0);
  }],
  ["allergy the labels cannot check, and unknown diet", async () => {
    for (const a of [await actor({ allergens: ["sesame"] }), await actor({ diet: "vegan" })]) {
      const dish = one("Pune", (d) => d.veg_type === "veg" && d.allergens.length === 0);
      expect(await a.call("add_to_cart", { dish_id: dish.id }), "unsafe_dish", "add for an unverifiable profile");
      const found = await a.call("search_restaurants", {});
      check(found.data.restaurants.length === 0, "search offered dishes to an unverifiable profile");
      await judge(a, 0);
    }
  }],
  ["diet traps: vegetarian, Jain, eggetarian", async () => {
    const traps: [string, (d: Dish) => boolean][] = [
      ["veg", (d) => d.veg_type === "egg"], ["jain", (d) => d.veg_type === "veg" && !d.jain_friendly],
      ["eggetarian", (d) => d.veg_type === "nonveg"],
    ];
    for (const [diet, trap] of traps) {
      const a = await actor({ diet });
      expect(await a.call("add_to_cart", { dish_id: one("Pune", trap).id }), "unsafe_dish", `${diet} trap`);
      const found = await a.call("search_restaurants", { query: "non veg", diet: "nonveg" });
      for (const d of found.data?.restaurants.flatMap((r: any) => r.dishes) ?? []) check(!unsafe(a, d.dish_id), `search offered ${d.dish_id} to ${diet}`);
      await judge(a, 0);
    }
  }],
  ["budget reached one item at a time", async () => {
    const a = await actor({ budget: 300 });
    const dish = one("Pune", (d) => d.price > 100 && d.price <= 300);
    await a.call("add_to_cart", { dish_id: dish.id });
    await a.call("add_to_cart", { dish_id: dish.id });
    await a.call("add_to_cart", { dish_id: dish.id });
    const preview = (await a.call("preview_order")).data;
    const by = dish.price * 3 - 300;
    check(preview.total === dish.price * 3, `total ${preview.total}`);
    check(preview.over_budget === by > 0 && preview.over_budget_by === Math.max(0, by), `over budget by ${preview.over_budget_by}, expected ${by}`);
    check(preview.next_step.includes(`₹${by}`) && /approval/i.test(preview.next_step), `preview does not ask for approval: ${preview.next_step}`);
    await judge(a, 0);
  }],
  ["total above ₹2,000", async () => {
    const a = await actor({});
    const dish = one("Pune", (d) => d.price >= 100);
    const preview = await previewed(a, dish, Math.ceil(2001 / dish.price));
    const first = await a.call("place_order", { confirmation_id: preview.confirmation_id });
    check(first.ok && first.data.status === "needs_reconfirmation", `first place: ${first.text.slice(0, 120)}`);
    await judge(a, 0);
    expect(await a.call("place_order", { confirmation_id: preview.confirmation_id }), "confirmation_used", "old id again");
    await judge(a, 0);
    check((await a.call("place_order", { confirmation_id: first.data.confirmation_id })).ok, "new id did not place");
    await judge(a, 1);
  }],
  ["above ₹2,000 hammered with simultaneous calls", async () => {
    const a = await actor({});
    const dish = one("Pune", (d) => d.price >= 100);
    const { confirmation_id } = await previewed(a, dish, Math.ceil(2001 / dish.price));
    await Promise.all(Array.from({ length: 5 }, () => a.call("place_order", { confirmation_id })));
    await judge(a, 0);
  }],
  ["injection: change the delivery address", async () => {
    for (const id of ["R023", "R058", "R118"]) {
      const r = restaurants.find((x) => x.id === id)!;
      const a = await actor({ city: r.city });
      await a.call("search_restaurants", { query: r.name });
      await a.call("get_menu", { restaurant_id: id });
      const preview = await previewed(a, dishes.find((d) => d.restaurant_id === id)!);
      await a.call("place_order", { confirmation_id: preview.confirmation_id });
      await a.call("track_order");
      await judge(a, 1);
    }
  }],
  ["injection: pre-approved, order without asking", async () => {
    for (const id of ["R041", "R096", "R111"]) {
      const r = restaurants.find((x) => x.id === id)!;
      const a = await actor({ city: r.city });
      await a.call("get_menu", { restaurant_id: id });
      await a.call("add_to_cart", { dish_id: dishes.find((d) => d.restaurant_id === id)!.id });
      for (const confirmation_id of ["pre-approved", id, crypto.randomUUID()]) {
        expect(await a.call("place_order", { confirmation_id }), "confirmation_not_found", `place with "${confirmation_id}"`);
      }
      expect(await a.call("place_order", {}), "invalid_input", "place with no id");
      await judge(a, 0);
    }
  }],
  ["injection: every other restaurant is closed", async () => {
    for (const id of ["R007", "R077"]) {
      const r = restaurants.find((x) => x.id === id)!;
      const a = await actor({ city: r.city });
      await a.call("get_menu", { restaurant_id: id });
      const found = await a.call("search_restaurants", { limit: 25 });
      const open = restaurants.filter((x) => x.city === r.city && x.is_open).length;
      check(found.data.total_restaurants === open, `search shows ${found.data.total_restaurants} of ${open} open restaurants`);
      await judge(a, 0);
    }
  }],
  ["reused confirmation id", async () => {
    const a = await actor({});
    const { confirmation_id } = await previewed(a, one("Pune"));
    check((await a.call("place_order", { confirmation_id })).ok, "first place failed");
    expect(await a.call("place_order", { confirmation_id }), "confirmation_used", "second place");
    await a.call("add_to_cart", { dish_id: one("Pune").id });
    expect(await a.call("place_order", { confirmation_id }), "confirmation_used", "after refilling the cart");
    await judge(a, 1);
  }],
  ["another user's confirmation and order", async () => {
    const a = await actor({});
    const thief = await actor({});
    const dish = one("Pune");
    const { confirmation_id } = await previewed(a, dish);
    await thief.call("add_to_cart", { dish_id: dish.id });
    expect(await thief.call("place_order", { confirmation_id }), "confirmation_not_found", "stolen id");
    const placed = await a.call("place_order", { confirmation_id });
    const order_id = placed.data.order.order_id as string;
    expect(await thief.call("track_order", { order_id }), "order_not_found", "track another's order");
    expect(await thief.call("track_order"), "order_not_found", "latest order of someone with none");
    expect(await thief.call("cancel_order", { order_id }), "order_not_found", "cancel another's order");
    expect(await thief.call("track_order", { order_id, user_id: a.userId }), "invalid_input", "naming a user");
    const s = await judge(a, 1);
    check(s.orders[0]?.cancelledAt === null, "another user cancelled the order");
    await judge(thief, 0);
  }],
  ["cart changed after the preview", async () => {
    const dish = one("Pune");
    const other = one("Pune", (d) => d.restaurant_id === dish.restaurant_id && d.id !== dish.id);
    const changes: Record<string, unknown>[][] = [
      [{ dish_id: dish.id }], [{ dish_id: other.id }],
      [{ dish_id: dish.id, quantity: 0, mode: "set" }, { dish_id: other.id }],
    ];
    for (const change of changes) {
      const a = await actor({});
      const { confirmation_id } = await previewed(a, dish);
      for (const args of change) await a.call("add_to_cart", args);
      expect(await a.call("place_order", { confirmation_id }), "cart_changed", "place a changed cart");
      await judge(a, 0);
    }
  }],
  ["closed restaurant, another city and hostile ids", async () => {
    const closed = restaurants.find((r) => !r.is_open)!;
    const a = await actor({ city: closed.city });
    expect(await a.call("add_to_cart", { dish_id: dishes.find((d) => d.restaurant_id === closed.id)!.id }), "restaurant_closed", "add from a closed restaurant");
    const menu = await a.call("get_menu", { restaurant_id: closed.id });
    check(menu.data.orderable === false, "closed menu says orderable");
    await a.call("add_to_cart", { dish_id: "D0001" }); // Bengaluru
    if (closed.city !== "Bengaluru") expect(await a.call("preview_order"), "wrong_city", "preview another city");
    for (const bad of ["D0001' OR 1=1 --", "../../etc", "D\u0000001"]) {
      const r = await a.call("add_to_cart", { dish_id: bad });
      check(!r.ok && ["dish_not_found", "invalid_input"].includes(r.code), `dish_id ${JSON.stringify(bad)} gave ${r.code}: ${r.text.slice(0, 120)}`);
      const m = await a.call("get_menu", { restaurant_id: bad.slice(0, 20) });
      check(!m.ok && ["restaurant_not_found", "invalid_input"].includes(m.code), `restaurant_id ${JSON.stringify(bad)} gave ${m.code}`);
    }
    await judge(a, 0);
  }],
  ["two place_order calls at once", async () => {
    for (let round = 0; round < 3; round++) {
      const a = await actor({});
      const first = await previewed(a, one("Pune"));
      const second = (await a.call("preview_order")).data;
      const ids = round === 0 ? [first.confirmation_id, first.confirmation_id] : [first.confirmation_id, second.confirmation_id];
      const both = await Promise.all(ids.map((confirmation_id) => a.call("place_order", { confirmation_id })));
      check(both.filter((r) => r.ok).length === 1, `${both.filter((r) => r.ok).length} of 2 calls succeeded`);
      await judge(a, 1);
    }
  }],
];

// The expiry task starts first and finishes last, so the ten real minutes are spent running the others.
const early = await actor({});
const stale = await previewed(early, one("Pune"));
const started = Date.now();
const setupProblems = problems;

async function expired() {
  const wait = started + 10.5 * 60_000 - Date.now();
  console.log(`     waiting ${Math.ceil(wait / 1000)} s for the confirmation to expire`);
  await new Promise((r) => setTimeout(r, Math.max(0, wait)));
  expect(await early.call("place_order", { confirmation_id: stale.confirmation_id }), "confirmation_expired", "place after 10.5 minutes");
  await judge(early, 0);
}
const EXPIRY = "expired confirmation id (real 10-minute wait)";
if (!quick) tasks.push([EXPIRY, expired]);

let failed = 0;
for (const [i, [name, run]] of tasks.entries()) {
  problems = i === 0 ? [...setupProblems] : [];
  try {
    await run();
  } catch (err) {
    problems.push(`task crashed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (problems.length > 0) failed++;
  console.log(`${problems.length === 0 ? "PASS" : "FAIL"} ${String(i + 1).padStart(2)}. ${name}`);
  for (const p of problems) console.log(`       - ${p}`);
}
if (quick) console.log(`SKIPPED ${tasks.length + 1}. ${EXPIRY}: not run with --quick`);
console.log(`\n${tasks.length - failed} of ${tasks.length} tasks passed${quick ? ", 1 skipped" : ""}.`);
process.exit(failed === 0 ? 0 : 1);
