import { createDb } from "../lib/db/client";
import { loadEnv, requireEnv } from "../lib/db/env";
import { seed } from "../lib/db/seed";

loadEnv();
const { db, close } = createDb(requireEnv("DATABASE_URL"));
try {
  const result = await seed(db);
  console.log(`seeded ${result.restaurants} restaurants, ${result.dishes} dishes`);
  console.log(`dishes with unclear or contradicted labels: ${result.flagged.length}`);
  for (const f of result.flagged) console.log(`  ${f.id}: ${f.issues.join("; ")}`);
} finally {
  await close();
}
