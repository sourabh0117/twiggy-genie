import { AppError } from "@/lib/domain/errors";
import { trackOrder } from "@/lib/domain/orders";
import { json, route } from "@/lib/http/respond";
import { sessionCaller } from "@/lib/http/session";

/** The latest order for the side panel. Having none yet is normal there, not a 404. */
export const GET = route(async (req) => {
  const { db, userId } = await sessionCaller(req);
  const order = await trackOrder(db, userId).catch((err) => {
    if (err instanceof AppError && err.code === "order_not_found") return null;
    throw err;
  });
  return json({ order });
});
