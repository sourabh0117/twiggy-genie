import { getDb } from "@/lib/db";
import { getProfile, profileUpdate, updateProfile } from "@/lib/domain/profile";
import { assertJson, authenticate } from "@/lib/http/auth";
import { body, json, route } from "@/lib/http/respond";

export const GET = route(async (req) => {
  const db = getDb();
  const { userId } = await authenticate(db, req);
  return json(await getProfile(db, userId));
});

export const PATCH = route(async (req) => {
  const db = getDb();
  const { userId } = await authenticate(db, req);
  assertJson(req);
  return json(await updateProfile(db, userId, await body(req, profileUpdate)));
});
