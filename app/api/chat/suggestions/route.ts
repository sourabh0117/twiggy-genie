import { getCustomer } from "@/lib/domain/customer";
import { suggestFor } from "@/lib/domain/suggest";
import { json, route } from "@/lib/http/respond";
import { sessionCaller } from "@/lib/http/session";

/** Shown in an empty chat. It needs no model, and it follows the profile's diet, allergies and budget. */
export const GET = route(async (req) => {
  const { db, userId } = await sessionCaller(req);
  return json(await suggestFor(db, await getCustomer(db, userId)));
});
