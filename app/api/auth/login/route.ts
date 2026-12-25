import { getDb } from "@/lib/db";
import { login, loginInput } from "@/lib/domain/auth";
import { hit } from "@/lib/domain/rate-limit";
import { assertJson, assertSameOrigin, sessionCookie } from "@/lib/http/auth";
import { body, clientIp, json, route } from "@/lib/http/respond";

export const POST = route(async (req) => {
  assertJson(req);
  assertSameOrigin(req);
  const db = getDb();
  const ip = clientIp(req);
  await hit(db, `login-ip:${ip}`, { max: 50, windowSeconds: 600 });
  const input = await body(req, loginInput);
  // Keyed with the IP so a stranger cannot lock someone else out of their account.
  await hit(db, `login:${ip}:${input.email}`, { max: 10, windowSeconds: 600 });
  const token = await login(db, input);
  return json({ ok: true }, { headers: { "set-cookie": sessionCookie(token) } });
});
