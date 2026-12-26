import type { Db } from "../db/types";
import { SESSION_SECONDS, userIdForApiToken, userIdForSession } from "../domain/auth";
import { AppError } from "../domain/errors";

export const SESSION_COOKIE = "__Host-session";
const ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Lax";

export const sessionCookie = (token: string) => `${SESSION_COOKIE}=${token}; ${ATTRIBUTES}; Max-Age=${SESSION_SECONDS}`;
export const clearedCookie = () => `${SESSION_COOKIE}=; ${ATTRIBUTES}; Max-Age=0`;

export function readSessionCookie(req: Request): string | null {
  const pair = req.headers.get("cookie")?.split(";").map((p) => p.trim())
    .find((p) => p.startsWith(`${SESSION_COOKIE}=`));
  return pair?.slice(SESSION_COOKIE.length + 1) || null;
}

/** Cross-site request forgery defence for requests that a browser could send with our cookie. */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (origin && URL.parse(origin)?.host !== req.headers.get("host")) {
    throw new AppError("forbidden", "Cross-site request refused.", "Send the request from the Twiggy site, or use a bearer token.");
  }
}

export function assertJson(req: Request): void {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new AppError("invalid_input", "The request is not JSON.", "Send Content-Type: application/json.");
  }
}

/**
 * The only source of user identity: bearer token or session cookie. A request that
 * presents an Authorization header is judged on it alone, with no cookie fallback.
 */
export async function authenticate(db: Db, req: Request): Promise<{ userId: string; via: "bearer" | "session" }> {
  const header = req.headers.get("authorization");
  if (header !== null) {
    const token = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(header)?.[1];
    const userId = token ? await userIdForApiToken(db, token) : null;
    if (userId) return { userId, via: "bearer" };
  } else {
    const token = readSessionCookie(req);
    const userId = token ? await userIdForSession(db, token) : null;
    if (userId) {
      if (req.method !== "GET" && req.method !== "HEAD") assertSameOrigin(req);
      return { userId, via: "session" };
    }
  }
  throw new AppError("unauthorized", "Missing or invalid credentials.", "Send a valid bearer token, or log in.");
}
