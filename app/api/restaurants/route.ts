import { searchInput, searchRestaurants } from "@/lib/domain/catalog";
import { caller, query } from "@/lib/http/commerce";
import { json, route } from "@/lib/http/respond";

const NUMERIC = ["max_price", "min_spice", "max_spice", "min_rating", "max_eta_minutes", "limit", "dishes_per_restaurant"];

export const GET = route(async (req) => {
  const { db, userId } = await caller(req);
  return json(await searchRestaurants(db, userId, query(req, searchInput, NUMERIC)));
});
