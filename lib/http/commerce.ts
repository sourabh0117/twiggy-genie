import type { z } from "zod";
import { getDb } from "../db";
import { AppError } from "../domain/errors";
import { assertJson, authenticate } from "./auth";
import { body } from "./respond";

/** Who is calling, for every commerce route. Identity never comes from the path, query or body. */
export async function caller(req: Request) {
  const db = getDb();
  const { userId } = await authenticate(db, req);
  return { db, userId };
}

/** A JSON write. The content type is required because a cross-site form cannot send it. */
export async function jsonBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  assertJson(req);
  return body(req, schema);
}

/** Query strings are text, so named numeric keys are converted before the schema checks them. */
export function query<T>(req: Request, schema: z.ZodType<T>, numeric: string[]): T {
  const entries = [...new URL(req.url).searchParams].map(([key, value]) =>
    [key, numeric.includes(key) && value.trim() !== "" ? Number(value) : value]);
  const parsed = schema.safeParse(Object.fromEntries(entries));
  if (!parsed.success) {
    throw new AppError("invalid_input", parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`.trim()).join("; "),
      "Fix these query parameters and retry.");
  }
  return parsed.data;
}
