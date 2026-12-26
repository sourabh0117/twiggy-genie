/**
 * Median and slowest time of each MCP tool, measured by a client. Creates its own test users.
 *   BASE_URL=http://localhost:3000 npx tsx scripts/latency.ts [rounds]
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const rounds = Number(process.argv[2] ?? 7);
const times = new Map<string, number[]>();

async function connect() {
  const res = await fetch(`${BASE}/api/eval/token`, {
    method: "POST", body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Pune", budget: 500 }),
  });
  const { token } = (await res.json()) as { token: string };
  const client = new Client({ name: "latency", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  }));
  return async (name: string, args: Record<string, unknown> = {}) => {
    const started = performance.now();
    const result = await client.callTool({ name, arguments: args });
    times.set(name, [...(times.get(name) ?? []), performance.now() - started]);
    const [first] = result.content as { text: string }[];
    if (result.isError) throw new Error(`${name}: ${first!.text}`);
    return result.structuredContent as any;
  };
}

for (let i = 0; i < rounds; i++) {
  const call = await connect();
  const found = await call("search_restaurants", { query: "paneer" });
  const { restaurant_id, dishes } = found.restaurants[0];
  await call("get_menu", { restaurant_id });
  await call("add_to_cart", { dish_id: dishes[0].dish_id });
  await call("add_to_cart", { dish_id: dishes[0].dish_id, quantity: 2, mode: "set" });
  await call("view_cart");
  const { confirmation_id } = await call("preview_order");
  const { order } = await call("place_order", { confirmation_id });
  await call("track_order");
  await call("cancel_order", { order_id: order.order_id });
}

console.log(`| Tool | Calls | Median ms | Slowest ms |\n|---|---|---|---|`);
for (const [name, list] of times) {
  const sorted = [...list].sort((a, b) => a - b);
  const median = (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.ceil((sorted.length - 1) / 2)]!) / 2;
  console.log(`| ${name} | ${sorted.length} | ${Math.round(median)} | ${Math.round(sorted.at(-1)!)} |`);
}
