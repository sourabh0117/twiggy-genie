import { viewCart } from "@/lib/domain/cart";
import { caller } from "@/lib/http/commerce";
import { json, route } from "@/lib/http/respond";

export const GET = route(async (req) => {
  const { db, userId } = await caller(req);
  return json(await viewCart(db, userId));
});
