import { readFile } from "node:fs/promises";
import { getTableColumns, sql, type SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT, PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import { checkDishLabels } from "../domain/dish-labels";
import { dishes, restaurants } from "./schema";

const restaurantRow = z.object({
  id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), description: z.string(),
  lat: z.number(), lng: z.number(), rating: z.number(), open_hours: z.string(), is_open: z.boolean(),
  price_band: z.number().int(),
});

// Safety labels stay `unknown` here: a bad label must block the dish, not abort the seed.
const dishRow = z.object({
  id: z.string(), restaurant_id: z.string(), name: z.string(), spice_level: z.number().int(),
  price: z.number().int().positive(), prep_minutes: z.number().int().nonnegative(), rating: z.number(),
  veg_type: z.unknown(), jain_friendly: z.unknown(), allergens: z.unknown(),
});

async function readJson<T>(path: string, row: z.ZodType<T>): Promise<T[]> {
  return z.array(row).parse(JSON.parse(await readFile(path, "utf8")));
}

/** On re-seed, overwrite every column except the key with the incoming row. */
function overwrite(table: PgTable): Record<string, SQL> {
  return Object.fromEntries(
    Object.entries(getTableColumns(table))
      .filter(([, column]) => !column.primary)
      .map(([key, column]) => [key, sql.raw(`excluded."${column.name}"`)]),
  );
}

export async function seed<Q extends PgQueryResultHKT, S extends Record<string, unknown>>(
  db: PgDatabase<Q, S>,
  dataDir = "data",
) {
  const rawRestaurants = await readJson(`${dataDir}/restaurants.json`, restaurantRow);
  const rawDishes = await readJson(`${dataDir}/dishes.json`, dishRow);

  const restaurantValues = rawRestaurants.map(({ open_hours, is_open, price_band, ...r }) => ({
    ...r, openHours: open_hours, isOpen: is_open, priceBand: price_band,
  }));

  const flagged: { id: string; issues: string[] }[] = [];
  const dishValues = rawDishes.map((d) => {
    const { issues, ...labels } = checkDishLabels(d);
    if (issues.length > 0) flagged.push({ id: d.id, issues });
    return {
      id: d.id, restaurantId: d.restaurant_id, name: d.name, spiceLevel: d.spice_level,
      price: d.price, prepMinutes: d.prep_minutes, rating: d.rating, ...labels,
    };
  });

  await db.transaction(async (tx) => {
    await tx.insert(restaurants).values(restaurantValues)
      .onConflictDoUpdate({ target: restaurants.id, set: overwrite(restaurants) });
    for (let i = 0; i < dishValues.length; i += 500) {
      await tx.insert(dishes).values(dishValues.slice(i, i + 500))
        .onConflictDoUpdate({ target: dishes.id, set: overwrite(dishes) });
    }
  });

  return { restaurants: restaurantValues.length, dishes: dishValues.length, flagged };
}
