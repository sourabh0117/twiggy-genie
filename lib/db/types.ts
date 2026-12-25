import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

/** Any Drizzle Postgres database or transaction. */
export type Db = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;
