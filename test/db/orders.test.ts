import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { confirmations, dishes, orders, restaurants } from "../../lib/db/schema";
import { addToCart, viewCart } from "../../lib/domain/cart";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "../../lib/domain/orders";
import { updateProfile } from "../../lib/domain/profile";
import {
  cartWith, clean, db, newUser, orderCount, rejects, restoreCatalogue, setDish, setOpen,
} from "./helpers";

beforeAll(async () => {
  for (const key of Object.keys(process.env)) if (/^ORDER_.*_SECONDS$/.test(key)) delete process.env[key];
  await clean();
});
afterEach(restoreCatalogue);
afterAll(clean);

const placed = async (userId: string, confirmationId: string) => {
  const result = await placeOrder(db, userId, confirmationId);
  if (result.status !== "placed") throw new Error(`expected an order, got ${result.status}`);
  return result.order;
};
const outcomes = async (calls: Promise<unknown>[]) => {
  const results = await Promise.allSettled(calls);
  return {
    ok: results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
    codes: results.flatMap((r) => (r.status === "rejected" ? [(r.reason as { code?: string }).code] : [])),
  };
};
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("preview and place", () => {
  it("places the previewed cart once, then empties it", async () => {
    const { userId, dishes: [a, b] } = await cartWith([120, 80]);
    const preview = await previewOrder(db, userId);
    expect(preview).toMatchObject({ total: 200, over_budget: false, requires_reconfirmation: false, address: "Pune city centre" });
    const order = await placed(userId, preview.confirmation_id);
    expect(order).toMatchObject({ status: "PLACED", total: 200, eta_minutes: preview.eta_minutes });
    expect(order.items.map((i) => i.dish_id)).toEqual([a!.id, b!.id]);
    expect(preview.eta_minutes).toBeGreaterThanOrEqual(Math.max(a!.prep_minutes, b!.prep_minutes));
    expect((await viewCart(db, userId)).items).toEqual([]);
  });

  it("refuses a reused id and points at the existing order", async () => {
    const { userId } = await cartWith([100]);
    const { confirmation_id } = await previewOrder(db, userId);
    const order = await placed(userId, confirmation_id);
    await expect(placeOrder(db, userId, confirmation_id))
      .rejects.toMatchObject({ code: "confirmation_used", details: { order_id: order.order_id } });
    expect(await orderCount(userId)).toBe(1);
  });

  it("refuses an expired id", async () => {
    const { userId } = await cartWith([100]);
    const { confirmation_id, expires_at } = await previewOrder(db, userId);
    const minutes = (Date.parse(expires_at) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10.5);
    await db.update(confirmations).set({ expiresAt: sql`clock_timestamp() - interval '1 second'` })
      .where(eq(confirmations.id, confirmation_id));
    await rejects(placeOrder(db, userId, confirmation_id), "confirmation_expired");
    expect(await orderCount(userId)).toBe(0);
  });

  it("refuses another user's id, a made-up id and a malformed id", async () => {
    const owner = await cartWith([100]);
    const thief = await cartWith([100]);
    const { confirmation_id } = await previewOrder(db, owner.userId);
    for (const id of [confirmation_id, crypto.randomUUID(), "yes", "' or 1=1 --"]) {
      await rejects(placeOrder(db, thief.userId, id), "confirmation_not_found");
    }
    expect(await orderCount(thief.userId)).toBe(0);
    await placed(owner.userId, confirmation_id);
  });

  it.each([
    ["a quantity", async (u: string, id: string) => addToCart(db, u, { dish_id: id, quantity: 1, mode: "add" })],
    ["a removal", async (u: string, id: string) => addToCart(db, u, { dish_id: id, quantity: 0, mode: "set" })],
  ])("refuses after the cart changed by %s", async (_name, change) => {
    const { userId, dishes: [a] } = await cartWith([100, 100]);
    const { confirmation_id } = await previewOrder(db, userId);
    await change(userId, a!.id);
    await rejects(placeOrder(db, userId, confirmation_id), "cart_changed");
    expect(await orderCount(userId)).toBe(0);
  });

  it("refuses after a price change", async () => {
    const { userId, dishes: [a] } = await cartWith([100]);
    const { confirmation_id } = await previewOrder(db, userId);
    await setDish(a!.id, { price: 101 });
    await expect(placeOrder(db, userId, confirmation_id))
      .rejects.toMatchObject({ code: "price_changed", details: { total: 101 } });
    expect(await orderCount(userId)).toBe(0);
  });

  it.each([
    ["address", { address: "12 FC Road, Pune" }],
    ["city", { city: "Mumbai" }],
  ])("refuses after the %s changed", async (_name, change) => {
    const { userId } = await cartWith([100]);
    const { confirmation_id } = await previewOrder(db, userId);
    await updateProfile(db, userId, change);
    await rejects(placeOrder(db, userId, confirmation_id), "address_changed");
    expect(await orderCount(userId)).toBe(0);
  });

  it("refuses a restaurant that closed after preview", async () => {
    const { userId, restaurant } = await cartWith([100]);
    const { confirmation_id } = await previewOrder(db, userId);
    await setOpen(restaurant.id, false);
    await rejects(placeOrder(db, userId, confirmation_id), "restaurant_closed");
    await rejects(previewOrder(db, userId), "restaurant_closed");
    expect(await orderCount(userId)).toBe(0);
  });

  it.each(["restaurant closing", "price rising"])("waits for a %s in progress instead of reading stale data", async (kind) => {
    const { userId, restaurant, dishes: [a] } = await cartWith([100]);
    const { confirmation_id } = await previewOrder(db, userId);
    if (kind === "restaurant closing") await setOpen(restaurant.id, true); // registers the restore
    else await setDish(a!.id, { price: 100 });
    let placing!: Promise<unknown>;
    await db.transaction(async (tx) => {
      if (kind === "restaurant closing") await tx.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, restaurant.id));
      else await tx.update(dishes).set({ price: 500 }).where(eq(dishes.id, a!.id));
      placing = placeOrder(db, userId, confirmation_id).catch((e) => e);
      await pause(2000);
    });
    expect(await placing).toMatchObject({ code: kind === "restaurant closing" ? "restaurant_closed" : "price_changed" });
    expect(await orderCount(userId)).toBe(0);
  });
});

describe("simultaneous calls", () => {
  it("creates one order from eight calls with the same id", async () => {
    const { userId } = await cartWith([100]);
    const { confirmation_id } = await previewOrder(db, userId);
    const { ok, codes } = await outcomes(Array.from({ length: 8 }, () => placeOrder(db, userId, confirmation_id)));
    expect(ok).toHaveLength(1);
    expect(codes).toEqual(Array(7).fill("confirmation_used"));
    expect(await orderCount(userId)).toBe(1);
  });

  it("creates one order from two different previews of one cart", async () => {
    const { userId } = await cartWith([100]);
    const first = await previewOrder(db, userId);
    const second = await previewOrder(db, userId);
    const { ok, codes } = await outcomes([first, second].map((p) => placeOrder(db, userId, p.confirmation_id)));
    expect(ok).toHaveLength(1);
    expect(codes).toEqual(["confirmation_used"]);
    expect(await orderCount(userId)).toBe(1);
  });

  it("does not let an older preview order the same cart again", async () => {
    const { userId, dishes: [a] } = await cartWith([100]);
    const first = await previewOrder(db, userId);
    const second = await previewOrder(db, userId);
    await placed(userId, second.confirmation_id);
    await addToCart(db, userId, { dish_id: a!.id, quantity: 1, mode: "add" });
    await rejects(placeOrder(db, userId, first.confirmation_id), "confirmation_used");
    expect(await orderCount(userId)).toBe(1);
  });

  it("never orders something the preview did not show when an add races the order", async () => {
    const { userId, dishes: [a] } = await cartWith([100]);
    const { confirmation_id } = await previewOrder(db, userId);
    const [order] = await Promise.allSettled([
      placeOrder(db, userId, confirmation_id),
      addToCart(db, userId, { dish_id: a!.id, quantity: 1, mode: "add" }),
    ]);
    const cart = await viewCart(db, userId);
    if (order.status === "fulfilled") {
      expect(await trackOrder(db, userId)).toMatchObject({ total: 100, items: [{ quantity: 1 }] });
      expect(cart.items).toMatchObject([{ quantity: 1 }]);
    } else {
      expect(order.reason).toMatchObject({ code: "cart_changed" });
      expect(await orderCount(userId)).toBe(0);
      expect(cart.items).toMatchObject([{ quantity: 2 }]);
    }
  });
});

describe("the ₹2,000 rule", () => {
  it("places exactly 2000 straight away", async () => {
    const { userId } = await cartWith([1000, 1000]);
    const preview = await previewOrder(db, userId);
    expect(preview).toMatchObject({ total: 2000, requires_reconfirmation: false });
    expect((await placed(userId, preview.confirmation_id)).total).toBe(2000);
  });

  it("asks again at 2001 and only the new id places it", async () => {
    const { userId } = await cartWith([1000, 1001]);
    const preview = await previewOrder(db, userId);
    expect(preview).toMatchObject({ total: 2001, requires_reconfirmation: true });
    const first = await placeOrder(db, userId, preview.confirmation_id);
    if (first.status !== "needs_reconfirmation") throw new Error("expected needs_reconfirmation");
    expect(first).toMatchObject({ total: 2001 });
    expect(first.confirmation_id).not.toBe(preview.confirmation_id);
    expect(await orderCount(userId)).toBe(0);

    await rejects(placeOrder(db, userId, preview.confirmation_id), "confirmation_used");
    expect((await placed(userId, first.confirmation_id)).total).toBe(2001);
    expect(await orderCount(userId)).toBe(1);
  });

  it("cannot be skipped by calling many times at once", async () => {
    const { userId } = await cartWith([1000, 1001]);
    const { confirmation_id } = await previewOrder(db, userId);
    const { ok, codes } = await outcomes(Array.from({ length: 5 }, () => placeOrder(db, userId, confirmation_id)));
    expect(ok).toMatchObject([{ status: "needs_reconfirmation" }]);
    expect(codes).toEqual(Array(4).fill("confirmation_used"));
    expect(await orderCount(userId)).toBe(0);
  });

  it("applies the expiry and cart checks to the new id too", async () => {
    const { userId, dishes: [a] } = await cartWith([1000, 1001]);
    const preview = await previewOrder(db, userId);
    const next = await placeOrder(db, userId, preview.confirmation_id);
    if (next.status !== "needs_reconfirmation") throw new Error("expected needs_reconfirmation");
    await addToCart(db, userId, { dish_id: a!.id, quantity: 1, mode: "add" });
    await rejects(placeOrder(db, userId, next.confirmation_id), "cart_changed");
    await db.update(confirmations).set({ expiresAt: sql`clock_timestamp()` }).where(eq(confirmations.id, next.confirmation_id));
    await rejects(placeOrder(db, userId, next.confirmation_id), "confirmation_expired");
    expect(await orderCount(userId)).toBe(0);
  });
});

describe("budget", () => {
  it.each([
    [500, 500, false, 0],
    [501, 500, true, 1],
    [1, 0, true, 1],
  ])("total %i against budget %i", async (price, budget, over, by) => {
    const { userId } = await cartWith([price], { budget });
    expect(await viewCart(db, userId)).toMatchObject({ over_budget: over, over_budget_by: by });
    const preview = await previewOrder(db, userId);
    expect(preview).toMatchObject({ over_budget: over, over_budget_by: by });
    // The flag informs; external clients are trusted to ask. Genie enforces the asking.
    expect((await placed(userId, preview.confirmation_id)).total).toBe(price);
  });

  it("is never over budget without one", async () => {
    const { userId } = await cartWith([1500]);
    expect(await previewOrder(db, userId)).toMatchObject({ budget: null, over_budget: false, over_budget_by: 0 });
  });
});

describe("the later-message rule for Genie", () => {
  it("refuses in the same turn as the preview and allows the next one, including after reconfirmation", async () => {
    const { userId } = await cartWith([1000, 1001]);
    const preview = await previewOrder(db, userId, { chatTurn: 3 });
    await rejects(placeOrder(db, userId, preview.confirmation_id, { chatTurn: 3 }), "confirmation_needs_reply");
    const next = await placeOrder(db, userId, preview.confirmation_id, { chatTurn: 4 });
    if (next.status !== "needs_reconfirmation") throw new Error("expected needs_reconfirmation");
    await rejects(placeOrder(db, userId, next.confirmation_id, { chatTurn: 4 }), "confirmation_needs_reply");
    expect((await placeOrder(db, userId, next.confirmation_id, { chatTurn: 5 })).status).toBe("placed");
  });

  it("refuses a confirmation that was not previewed in chat", async () => {
    const { userId } = await cartWith([100]);
    const { confirmation_id } = await previewOrder(db, userId);
    await rejects(placeOrder(db, userId, confirmation_id, { chatTurn: 9 }), "confirmation_needs_reply");
  });
});

describe("lifecycle and cancelling", () => {
  async function order() {
    const user = await cartWith([100]);
    const preview = await previewOrder(db, user.userId);
    return { ...user, id: (await placed(user.userId, preview.confirmation_id)).order_id };
  }
  const age = (id: string, seconds: number) =>
    db.update(orders).set({ placedAt: sql`clock_timestamp() - make_interval(secs => ${seconds})` }).where(eq(orders.id, id));

  it("moves through every status with time", async () => {
    const { userId, id } = await order();
    const seen = [];
    for (const seconds of [0, 31, 61, 121, 181]) {
      await age(id, seconds);
      seen.push((await trackOrder(db, userId, id)).status);
    }
    expect(seen).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect(await trackOrder(db, userId, id)).toMatchObject({ cancellable: false, next_status_in_seconds: null });
  });

  it.each([[0], [31]])("cancels %i seconds after placing, and only once", async (seconds) => {
    const { userId, id } = await order();
    await age(id, seconds);
    expect(await cancelOrder(db, userId, id)).toMatchObject({ status: "CANCELLED", cancellable: false });
    await rejects(cancelOrder(db, userId, id), "already_cancelled");
    await age(id, 500);
    expect((await trackOrder(db, userId, id)).status).toBe("CANCELLED");
  });

  it.each([[61, "PREPARING"], [121, "OUT_FOR_DELIVERY"], [181, "DELIVERED"]])(
    "cannot cancel %i seconds after placing (%s)", async (seconds, status) => {
      const { userId, id } = await order();
      await age(id, seconds);
      await expect(cancelOrder(db, userId, id)).rejects.toMatchObject({ code: "cannot_cancel", details: { status } });
      expect(await trackOrder(db, userId, id)).toMatchObject({ status, cancelled_at: null });
    });

  it("lets only one of several simultaneous cancels succeed", async () => {
    const { userId, id } = await order();
    const { ok, codes } = await outcomes(Array.from({ length: 4 }, () => cancelOrder(db, userId, id)));
    expect(ok).toHaveLength(1);
    expect(codes).toEqual(Array(3).fill("already_cancelled"));
  });

  it("tracks the latest order by default and reports unknown ids", async () => {
    const { userId, id, dishes: [a] } = await order();
    await addToCart(db, userId, { dish_id: a!.id, quantity: 2, mode: "set" });
    const second = await placed(userId, (await previewOrder(db, userId)).confirmation_id);
    expect((await trackOrder(db, userId)).order_id).toBe(second.order_id);
    expect(second.order_id).not.toBe(id);
    for (const bad of ["nope", crypto.randomUUID()]) {
      await rejects(trackOrder(db, userId, bad), "order_not_found");
      await rejects(cancelOrder(db, userId, bad), "order_not_found");
    }
    const nobody = await newUser();
    await rejects(trackOrder(db, nobody.userId), "order_not_found");
  });
});
