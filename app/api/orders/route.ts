import { placeOrder, placeOrderInput, trackOrder } from "@/lib/domain/orders";
import { caller, jsonBody } from "@/lib/http/commerce";
import { json, route } from "@/lib/http/respond";

/** The latest order. */
export const GET = route(async (req) => {
  const { db, userId } = await caller(req);
  return json(await trackOrder(db, userId));
});

export const POST = route(async (req) => {
  const { db, userId } = await caller(req);
  const { confirmation_id } = await jsonBody(req, placeOrderInput);
  const result = await placeOrder(db, userId, confirmation_id);
  return json(result, { status: result.status === "placed" ? 201 : 200 });
});
