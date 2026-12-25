import { assertSeparateTestDb, loadEnv, requireEnv } from "../../lib/db/env";

// Route handlers read DATABASE_URL, so point it at the test branch before any test imports them.
loadEnv();
const url = requireEnv("TEST_DATABASE_URL");
assertSeparateTestDb(url, process.env.DATABASE_URL);
process.env.DATABASE_URL = url;
