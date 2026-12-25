import { existsSync } from "node:fs";

export function loadEnv(): void {
  if (existsSync(".env")) process.loadEnvFile(".env");
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Add it to .env (see .env.example).`);
  return value;
}

/** Identifies the database a URL points at, ignoring credentials, options and Neon's pooler suffix. */
function databaseIdentity(url: string): string {
  const u = new URL(url);
  return `${u.hostname.replace("-pooler.", ".").toLowerCase()}:${u.port || "5432"}${u.pathname}`;
}

/** Tests wipe data, so they must never point at the main database. */
export function assertSeparateTestDb(testUrl: string, mainUrl: string | undefined): void {
  if (mainUrl && databaseIdentity(testUrl) === databaseIdentity(mainUrl)) {
    throw new Error("TEST_DATABASE_URL points at the same database as DATABASE_URL. Use a separate Neon branch.");
  }
}
