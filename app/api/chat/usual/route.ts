import { usualOrder } from "@/lib/domain/usual";
import { json, route } from "@/lib/http/respond";
import { sessionCaller } from "@/lib/http/session";

/** What the "your usual" button would repeat. Null for someone who has never ordered. */
export const GET = route(async (req) => {
  const { db, userId } = await sessionCaller(req);
  const usual = await usualOrder(db, userId);
  return json({
    usual: usual && {
      restaurant_name: usual.restaurant.name,
      items: usual.lines.map((l) => ({ name: l.dish.name, quantity: l.qty })),
      total: usual.total,
    },
  });
});
