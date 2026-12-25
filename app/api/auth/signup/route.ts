import { getDb } from "@/lib/db";
import { signup, signupInput } from "@/lib/domain/auth";
import { hit } from "@/lib/domain/rate-limit";
import { assertJson, assertSameOrigin, sessionCookie } from "@/lib/http/auth";
import { body, clientIp, json, route } from "@/lib/http/respond";

export const POST = route(async (req) => {
  assertJson(req);
  assertSameOrigin(req);
  const db = getDb();
  await hit(db, `signup:${clientIp(req)}`, { max: 10, windowSeconds: 3600 });
  const token = await signup(db, await body(req, signupInput));
  return json({ ok: true }, { status: 201, headers: { "set-cookie": sessionCookie(token) } });
});
