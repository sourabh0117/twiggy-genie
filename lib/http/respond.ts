import { z } from "zod";
import { AppError } from "../domain/errors";

export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("cache-control", "no-store");
  return Response.json(body, { ...init, headers });
}

/** Wraps a route so expected failures become clean JSON and unexpected ones leak nothing. */
export function route<A extends unknown[]>(handler: (req: Request, ...args: A) => Promise<Response>) {
  return async (req: Request, ...args: A): Promise<Response> => {
    try {
      return await handler(req, ...args);
    } catch (err) {
      if (err instanceof AppError) {
        const { code, message, hint, details } = err;
        return json({ error: { code, message, hint, details } }, { status: err.status });
      }
      // Only the error name: database errors can carry parameters such as password hashes.
      console.error("unhandled route error:", err instanceof Error ? err.name : typeof err);
      return json({ error: { code: "internal", message: "Something went wrong.", hint: "Retry once. If it fails again, tell the user." } }, { status: 500 });
    }
  };
}

export async function body<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  const text = await req.text();
  if (text.length > 10_000) throw new AppError("invalid_input", "Request body is too large.", "Send a smaller body.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new AppError("invalid_input", "Body must be valid JSON.", "Fix the JSON and retry.");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new AppError("invalid_input", z.prettifyError(parsed.error), "Fix these fields and retry.");
  return parsed.data;
}

/** Vercel sets x-forwarded-for itself; on other hosts it must come from a trusted proxy. */
export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
