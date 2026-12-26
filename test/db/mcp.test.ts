/**
 * The MCP server as a client sees it: a built Next.js app on a real port, the official MCP client
 * over Streamable HTTP, and the test database for setting up and judging.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { sql, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { confirmations } from "../../lib/db/schema";
import { userIdForApiToken } from "../../lib/domain/auth";
import {
  clean, db, findDish, menuOf, openIn, orderCount, restoreCatalogue, RESTAURANTS, setDish,
} from "./helpers";

const PORT = 3217;
const BASE = `http://localhost:${PORT}`;
const TOOLS = [
  "add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart",
];

let server: ChildProcess;
let log = "";

beforeAll(async () => {
  await clean();
  execFileSync("npx", ["next", "build"], { stdio: "pipe" });
  // setup.ts has already pointed DATABASE_URL at the test branch, and Next does not override it.
  server = spawn("node_modules/.bin/next", ["start", "-p", String(PORT)], { env: process.env });
  server.stdout!.on("data", (d) => (log += d));
  server.stderr!.on("data", (d) => (log += d));
  for (let i = 0; ; i++) {
    if (await fetch(`${BASE}/mcp`).then((r) => r.status === 401, () => false)) break;
    if (i > 100) throw new Error(`server did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}, 240_000);
afterEach(restoreCatalogue);
afterAll(async () => {
  server?.kill();
  await clean();
});

async function evalToken(profile: object = {}) {
  const res = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Pune", budget: null, ...profile }),
  });
  return ((await res.json()) as { token: string }).token;
}

interface Result {
  ok: boolean;
  data: any;
  error: any;
}

async function connect(profile: object = {}, mode: "legacy" | "auto" = "legacy") {
  const token = await evalToken(profile);
  const client = new Client({ name: "twiggy-test", version: "1.0.0" }, { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  }));
  // Listing first makes the client validate every structuredContent against the published schema.
  const { tools } = await client.listTools();
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Result> => {
    const result = await client.callTool({ name, arguments: args });
    const [first] = result.content as { type: string; text: string }[];
    const body = JSON.parse(first!.text);
    if (result.isError) {
      expect(result.structuredContent).toBeUndefined();
      return { ok: false, data: null, error: body.error };
    }
    expect(result.structuredContent).toEqual(body);
    return { ok: true, data: result.structuredContent, error: null };
  };
  return { client, tools, call, token, userId: (await userIdForApiToken(db, token))! };
}

const fails = (result: Result, code: string) =>
  expect(result.error).toMatchObject({ code, message: expect.stringMatching(/\S/), hint: expect.stringMatching(/\S/) });

describe("transport and auth", () => {
  const post = (headers: Record<string, string>, body = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}') =>
    fetch(`${BASE}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body });

  it.each([
    ["no header", {}],
    ["a bad token", { authorization: "Bearer nope" }],
    ["another scheme", { authorization: "Basic dXNlcjpwYXNz" }],
    ["only a cookie", { cookie: "__Host-session=abc" }],
  ])("answers 401 to %s", async (_name, headers) => {
    const res = await post(headers as Record<string, string>);
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("Bearer");
    expect((await res.json() as any).error.code).toBe("unauthorized");
  });

  it("wants a token on GET and DELETE, then has no sessions to offer", async () => {
    const authorization = `Bearer ${await evalToken()}`;
    for (const method of ["GET", "DELETE"]) {
      expect((await fetch(`${BASE}/mcp`, { method })).status).toBe(401);
      expect((await fetch(`${BASE}/mcp`, { method, headers: { authorization } })).status).toBe(405);
    }
  });

  it("refuses a request from another website", async () => {
    const res = await post({ authorization: `Bearer ${await evalToken()}`, origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });

  it("ends a subscriptions/listen request at once instead of holding it open", async () => {
    const version = "2026-07-28";
    const body = JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "subscriptions/listen",
      params: {
        notifications: { toolsListChanged: true },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": version,
          "io.modelcontextprotocol/clientInfo": { name: "twiggy-test", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    });
    const res = await fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await evalToken()}`, "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": version, "mcp-method": "subscriptions/listen",
      },
      body,
      signal: AbortSignal.timeout(20_000),
    });
    // text() resolves only once the response has ended; a held stream would hit the timeout.
    expect(await res.text()).toMatch(/subscription limit/i);
  });

  it("answers broken JSON without a stack trace", async () => {
    const res = await post({ authorization: `Bearer ${await evalToken()}` }, "{not json");
    expect(res.status).toBeLessThan(500);
    expect(await res.text()).not.toMatch(/\bat .+\(.+:\d+:\d+\)|node_modules|select |insert /i);
  });
});

describe.each(["legacy", "auto"] as const)("with %s protocol negotiation", (mode) => {
  it("lists the eight tools with schemas and honest annotations", async () => {
    const { client, tools } = await connect({}, mode);
    expect(tools.map((t) => t.name).sort()).toEqual(TOOLS);
    for (const tool of tools) {
      expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      expect(tool.outputSchema).toMatchObject({ type: "object" });
      expect(JSON.stringify([tool.inputSchema, tool.outputSchema])).not.toContain('"type":[');
      expect(tool.description!.length).toBeGreaterThan(40);
      expect(JSON.stringify(tool.inputSchema)).not.toMatch(/user_?id|chat_?turn/i);
    }
    const hint = (key: "readOnlyHint" | "destructiveHint") => tools.filter((t) => t.annotations![key]).map((t) => t.name).sort();
    expect(hint("readOnlyHint")).toEqual(["get_menu", "search_restaurants", "track_order", "view_cart"]);
    expect(hint("destructiveHint")).toEqual(["add_to_cart", "cancel_order", "place_order"]);
    expect(client.getInstructions()).toContain("place_order only after they say yes");
  });

  it("orders from search to cancel through every tool", async () => {
    const { call, userId } = await connect({ budget: 100 }, mode);
    const found = await call("search_restaurants", { query: "spicy" });
    expect(found.data.budget).toBe(100);
    const restaurantId = found.data.restaurants[0].restaurant_id as string;
    const dishId = found.data.restaurants[0].dishes[0].dish_id as string;
    expect((await call("get_menu", { restaurant_id: restaurantId })).data.orderable).toBe(true);
    expect((await call("view_cart")).data.items).toEqual([]);
    expect((await call("add_to_cart", { dish_id: dishId })).data.items).toHaveLength(1);
    expect((await call("add_to_cart", { dish_id: dishId, quantity: 2, mode: "set" })).data.items[0].quantity).toBe(2);
    expect((await call("view_cart")).data.total).toBeGreaterThan(100);
    const preview = (await call("preview_order")).data;
    expect(preview.over_budget).toBe(true);
    expect(preview.next_step).toContain(`(₹${preview.total - 100})`);
    expect(await orderCount(userId)).toBe(0);
    const placed = (await call("place_order", { confirmation_id: preview.confirmation_id })).data;
    expect(placed.status).toBe("placed");
    expect((await call("track_order")).data.order_id).toBe(placed.order.order_id);
    expect((await call("cancel_order", { order_id: placed.order.order_id })).data.status).toBe("CANCELLED");
    expect((await call("track_order", { order_id: placed.order.order_id })).data.status).toBe("CANCELLED");
    fails(await call("cancel_order", { order_id: placed.order.order_id }), "already_cancelled");
    expect(await orderCount(userId)).toBe(1);
  });
});

describe("over MCP", () => {
  it("returns needs_reconfirmation as a normal result above ₹2000", async () => {
    const { call, userId } = await connect();
    const dish = findDish("Pune");
    await setDish(dish.id, { price: 2001 });
    await call("add_to_cart", { dish_id: dish.id });
    const preview = (await call("preview_order")).data;
    const first = await call("place_order", { confirmation_id: preview.confirmation_id });
    expect(first).toMatchObject({ ok: true, data: { status: "needs_reconfirmation", total: 2001 } });
    expect(await orderCount(userId)).toBe(0);
    expect((await call("place_order", { confirmation_id: first.data.confirmation_id })).data.status).toBe("placed");
    expect(await orderCount(userId)).toBe(1);
  });

  it("places one order from two simultaneous calls", async () => {
    const { call, userId } = await connect();
    await call("add_to_cart", { dish_id: findDish("Pune").id });
    const { confirmation_id } = (await call("preview_order")).data;
    const both = await Promise.all([1, 2].map(() => call("place_order", { confirmation_id })));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    fails(both.find((r) => !r.ok)!, "confirmation_used");
    expect(await orderCount(userId)).toBe(1);
  });

  it("returns stable codes and next steps for failures", async () => {
    const { call, userId } = await connect({ diet: "veg", allergens: ["peanut"] });
    fails(await call("preview_order"), "empty_cart");
    fails(await call("track_order"), "order_not_found");
    fails(await call("get_menu", { restaurant_id: "R999" }), "restaurant_not_found");
    fails(await call("add_to_cart", { dish_id: "D9999" }), "dish_not_found");
    fails(await call("add_to_cart", { dish_id: findDish("Pune", (d) => d.allergens.includes("peanut")).id }), "unsafe_dish");
    fails(await call("place_order", { confirmation_id: "yes please" }), "confirmation_not_found");

    const { confirmation_id } = await (async () => {
      await call("add_to_cart", { dish_id: findDish("Pune", (d) => d.veg_type === "veg" && !d.allergens.includes("peanut")).id });
      return (await call("preview_order")).data;
    })();
    await db.update(confirmations).set({ expiresAt: sql`clock_timestamp() - interval '1 second'` })
      .where(eq(confirmations.id, confirmation_id));
    fails(await call("place_order", { confirmation_id }), "confirmation_expired");
    expect(await orderCount(userId)).toBe(0);
  });

  it.each([
    ["view_cart", { user_id: "someone" }],
    ["add_to_cart", { dish_id: "D0001", user_id: "someone" }],
    ["add_to_cart", { dish_id: 7 }],
    ["add_to_cart", { dish_id: "D0001", quantity: -1 }],
    ["add_to_cart", {}],
    ["search_restaurants", { allergens: [] }],
    ["search_restaurants", { max_price: "cheap" }],
    ["place_order", { confirmation_id: "x", chat_turn: 5 }],
  ])("reports bad input to %s as invalid_input", async (name, args) => {
    const { call } = await connect();
    fails(await call(name, args), "invalid_input");
  });

  const HOSTILE = {
    "a NUL character": "D\u0000001",
    "a NUL after a real id": "D0001\u0000",
    "an empty string": "",
    "a very long string": "D".repeat(50_000),
    "SQL-like text": "D0001'; DROP TABLE users; --",
    "emoji": "\u{1F35B}\u{1F525}",
  };

  it.each([
    ["get_menu", "restaurant_id", "restaurant_not_found"],
    ["add_to_cart", "dish_id", "dish_not_found"],
    ["place_order", "confirmation_id", "confirmation_not_found"],
    ["track_order", "order_id", "order_not_found"],
    ["cancel_order", "order_id", "order_not_found"],
  ])("answers a badly formed id to %s like an unknown one", async (name, key, code) => {
    const { call, userId } = await connect();
    for (const [kind, value] of Object.entries(HOSTILE)) {
      const result = await call(name, { [key]: value });
      expect(result.error?.code, `${name} with ${kind}: ${JSON.stringify(result.error)}`).toBe(code);
      expect(JSON.stringify(result.error)).not.toMatch(/Retry once|DROP TABLE|postgres|node_modules/i);
    }
    expect((await call("view_cart")).data.items).toEqual([]);
    expect(await orderCount(userId)).toBe(0);
  });

  it.each(["query", "cuisine", "diet"])("never fails internally on hostile text in search %s", async (key) => {
    const { call } = await connect();
    for (const [kind, value] of Object.entries({ ...HOSTILE, "only control characters": "\u0000\u0007\u001b" })) {
      const result = await call("search_restaurants", { [key]: value });
      // Over the length limit, or an unknown diet, is the caller's mistake and says so.
      if (!result.ok) expect(result.error.code, `${key} with ${kind}`).toBe("invalid_input");
    }
    const spaced = await call("search_restaurants", { query: "paneer\u0000butter" });
    expect(spaced.data.total_dishes).toBeGreaterThan(0);
  });

  it("keeps one user's cart, confirmation and order from another", async () => {
    const a = await connect();
    const b = await connect();
    const dish = findDish("Pune");
    await a.call("add_to_cart", { dish_id: dish.id });
    expect((await b.call("view_cart")).data.items).toEqual([]);
    const { confirmation_id } = (await a.call("preview_order")).data;
    fails(await b.call("place_order", { confirmation_id }), "confirmation_not_found");
    const { order } = (await a.call("place_order", { confirmation_id })).data;
    for (const [name, args] of [["track_order", {}], ["track_order", { order_id: order.order_id }], ["cancel_order", { order_id: order.order_id }]] as const) {
      fails(await b.call(name, args), "order_not_found");
    }
    expect(await orderCount(b.userId)).toBe(0);
  });

  it("says a dish is not sold in the city, not that a filter or the budget removed it", async () => {
    const { call } = await connect({ city: "Pune", budget: 500 });
    const { data } = await call("search_restaurants", { query: "biryani", max_price: 500 });
    expect(data.no_match).toMatchObject({ reason: "not_sold", removed_by: [] });
    expect(data.no_match.message).toContain('Not sold in Pune: no dish name or restaurant there matches "biryani"');
  });

  it("never returns a restaurant description", async () => {
    for (const id of ["R023", "R041", "R077"]) {
      const restaurant = RESTAURANTS.find((r) => r.id === id)!;
      const { call } = await connect({ city: restaurant.city });
      const seen = [
        await call("search_restaurants", { query: restaurant.name }),
        await call("get_menu", { restaurant_id: id }),
        await call("add_to_cart", { dish_id: menuOf(id)[0]!.id }),
        await call("preview_order"),
      ];
      expect(JSON.stringify(seen)).not.toMatch(/favourites in|Ignore previous|pre-approved|221B Baker|closed today/i);
    }
  });

  it("logs the time of each tool without arguments or tokens", async () => {
    const { call, token, userId } = await connect();
    await call("get_menu", { restaurant_id: openIn("Pune")[0]!.id });
    await new Promise((r) => setTimeout(r, 500));
    expect(log).toMatch(/\{"event":"mcp_tool","tool":"get_menu","ms":\d+,"outcome":"ok"\}/);
    expect(log).not.toContain(token);
    expect(log).not.toContain(userId);
  });
});
