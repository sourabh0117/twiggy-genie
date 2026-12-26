import { getDb } from "@/lib/db";
import { createDemoUser, demoInput } from "@/lib/domain/auth";
import { limitDemoUsers } from "@/lib/genie/limits";
import { assertJson, assertSameOrigin, sessionCookie } from "@/lib/http/auth";
import { body, clientIp, json, route } from "@/lib/http/respond";

/** "Try demo": a fresh account with the chosen diet, allergens and city, already signed in. */
export const POST = route(async (req) => {
  assertJson(req);
  assertSameOrigin(req);
  const db = getDb();
  const input = await body(req, demoInput);
  await limitDemoUsers(db, clientIp(req));
  const token = await createDemoUser(db, input);
  return json({ ok: true }, { status: 201, headers: { "set-cookie": sessionCookie(token) } });
});
