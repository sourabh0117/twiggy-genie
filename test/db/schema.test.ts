import { count, eq, isNull, or } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "../../lib/db/client";
import { assertSeparateTestDb, loadEnv, requireEnv } from "../../lib/db/env";
import { cartItems, carts, dishes, restaurants, users } from "../../lib/db/schema";

loadEnv();
const url = requireEnv("TEST_DATABASE_URL");
assertSeparateTestDb(url, process.env.DATABASE_URL);
const { db, close } = createDb(url);
const created: string[] = [];

async function newUser(email: string | null = null) {
  const [u] = await db.insert(users)
    .values({ email, diet: "veg", city: "Pune", address: "Pune centre" })
    .returning({ id: users.id });
  created.push(u!.id);
  return u!.id;
}

afterAll(async () => {
  for (const id of created) await db.delete(users).where(eq(users.id, id));
  await close();
});

describe("seeded catalogue", () => {
  it("has every restaurant and dish", async () => {
    expect((await db.select({ n: count() }).from(restaurants))[0]!.n).toBe(120);
    expect((await db.select({ n: count() }).from(dishes))[0]!.n).toBe(3000);
    expect((await db.select({ n: count() }).from(restaurants).where(eq(restaurants.isOpen, false)))[0]!.n).toBe(9);
  });

  it("keeps the ids from the dataset", async () => {
    const [d] = await db.select().from(dishes).where(eq(dishes.id, "D0001"));
    expect(d).toMatchObject({ restaurantId: "R001", allergens: [] });
  });

  it("has no unclear labels in this dataset", async () => {
    const unclear = await db.select({ n: count() }).from(dishes)
      .where(or(isNull(dishes.vegType), isNull(dishes.jainFriendly), isNull(dishes.allergens)));
    expect(unclear[0]!.n).toBe(0);
  });
});

describe("constraints", () => {
  it("allows many users without email but no duplicate email", async () => {
    await newUser();
    await newUser();
    const email = `dup-${crypto.randomUUID()}@example.test`;
    await newUser(email);
    await expect(newUser(email)).rejects.toMatchObject({ cause: { constraint: "users_email_unique" } });
  });

  it("rejects a non-positive quantity", async () => {
    const [cart] = await db.insert(carts).values({ userId: await newUser() }).returning();
    await expect(db.insert(cartItems).values({ cartId: cart!.id, dishId: "D0001", qty: 0 }))
      .rejects.toMatchObject({ cause: { constraint: "cart_items_qty_positive" } });
  });

  it("rolls back an interactive transaction", async () => {
    const userId = await newUser();
    await expect(db.transaction(async (tx) => {
      await tx.insert(carts).values({ userId });
      throw new Error("abort");
    })).rejects.toThrow("abort");
    expect(await db.select().from(carts).where(eq(carts.userId, userId))).toHaveLength(0);
  });
});
