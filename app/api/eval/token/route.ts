import { getDb } from "@/lib/db";
import { createEvalUser, evalProfileInput } from "@/lib/domain/auth";
import { hit } from "@/lib/domain/rate-limit";
import { body, clientIp, json, route } from "@/lib/http/respond";

/** Public by contract: the automated tests call it without credentials. */
export const POST = route(async (req) => {
  const db = getDb();
  await hit(db, `eval:${clientIp(req)}`, { max: 600, windowSeconds: 60 });
  return json({ token: await createEvalUser(db, await body(req, evalProfileInput)) });
});
