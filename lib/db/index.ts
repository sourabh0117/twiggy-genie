import { createDb } from "./client";
import { requireEnv } from "./env";
import type { Db } from "./types";

let db: Db | undefined;

export function getDb(): Db {
  db ??= createDb(requireEnv("DATABASE_URL")).db as unknown as Db;
  return db;
}
