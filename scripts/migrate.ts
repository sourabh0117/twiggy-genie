import { migrate } from "drizzle-orm/neon-serverless/migrator";
import { createDb } from "../lib/db/client";
import { loadEnv, requireEnv } from "../lib/db/env";

loadEnv();
const { db, close } = createDb(requireEnv("DATABASE_URL"));
try {
  await migrate(db, { migrationsFolder: "drizzle" });
  console.log("migrations applied");
} finally {
  await close();
}
