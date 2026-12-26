/** Checks dishes against allergies given on top of the profile. Same rule as everywhere: checkDish. */
import { inArray } from "drizzle-orm";
import type { Db } from "../db/types";
import { dishes } from "../db/schema";
import { isDishId } from "./input";
import { checkDish } from "./safety";

export async function dishesWithAllergens(
  db: Db, dishIds: string[], { allergens, unknown }: { allergens: string[]; unknown: string[] },
) {
  const ids = dishIds.filter(isDishId);
  if (ids.length === 0 || allergens.length + unknown.length === 0) return [];
  const rows = await db.select().from(dishes).where(inArray(dishes.id, ids));
  return rows.flatMap((dish) => {
    const blocks = checkDish({ diet: "nonveg", allergens, unknownAllergens: unknown }, dish);
    return blocks.length > 0 ? [{ dish_id: dish.id, name: dish.name, reason: blocks.map((b) => b.reason).join("; ") }] : [];
  });
}
