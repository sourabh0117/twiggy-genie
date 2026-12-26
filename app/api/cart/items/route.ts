import { addToCart, addToCartInput } from "@/lib/domain/cart";
import { caller, jsonBody } from "@/lib/http/commerce";
import { json, route } from "@/lib/http/respond";

export const POST = route(async (req) => {
  const { db, userId } = await caller(req);
  const input = await jsonBody(req, addToCartInput);
  return json(await addToCart(db, userId, input));
});
