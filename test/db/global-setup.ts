import { migrate } from "drizzle-orm/neon-serverless/migrator";
import { createDb } from "../../lib/db/client";
import { assertSeparateTestDb, loadEnv, requireEnv } from "../../lib/db/env";
import { seed } from "../../lib/db/seed";

export default async function setup() {
  loadEnv();
  const url = requireEnv("TEST_DATABASE_URL");
  assertSeparateTestDb(url, process.env.DATABASE_URL);
  const { db, close } = createDb(url);
  try {
    await migrate(db, { migrationsFolder: "drizzle" });
    await seed(db);
  } finally {
    await close();
  }
}
