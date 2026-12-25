import { getDb } from "@/lib/db";
import { createApiToken, revokeApiTokens } from "@/lib/domain/auth";
import { AppError } from "@/lib/domain/errors";
import { hit } from "@/lib/domain/rate-limit";
import { authenticate } from "@/lib/http/auth";
import { json, route } from "@/lib/http/respond";

/** MCP tokens for a signed-up user. Needs a session, so a leaked token cannot mint more. */
async function sessionUser(req: Request) {
  const db = getDb();
  const { userId, via } = await authenticate(db, req);
  if (via !== "session") throw new AppError("forbidden", "Log in with email and password to manage tokens.");
  return { db, userId };
}

export const POST = route(async (req) => {
  const { db, userId } = await sessionUser(req);
  await hit(db, `tokens:${userId}`, { max: 20, windowSeconds: 3600 });
  return json({ token: await createApiToken(db, userId) }, { status: 201 });
});

export const DELETE = route(async (req) => {
  const { db, userId } = await sessionUser(req);
  await revokeApiTokens(db, userId);
  return json({ ok: true });
});
