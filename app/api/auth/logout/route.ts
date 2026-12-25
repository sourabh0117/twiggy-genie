import { getDb } from "@/lib/db";
import { logout } from "@/lib/domain/auth";
import { assertSameOrigin, clearedCookie, readSessionCookie } from "@/lib/http/auth";
import { json, route } from "@/lib/http/respond";

export const POST = route(async (req) => {
  assertSameOrigin(req);
  const token = readSessionCookie(req);
  if (token) await logout(getDb(), token);
  return json({ ok: true }, { headers: { "set-cookie": clearedCookie() } });
});
