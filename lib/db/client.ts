import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

/** WebSocket driver: the HTTP one has no interactive transactions, which place_order needs. */
export function createDb(url: string) {
  const pool = new Pool({ connectionString: url });
  // Without a listener, a dropped idle connection (Neon suspends idle computes) can crash the process.
  pool.on("error", (err: Error) => console.error("database pool error:", err.name));
  return { db: drizzle({ client: pool, schema }), close: () => pool.end() };
}
