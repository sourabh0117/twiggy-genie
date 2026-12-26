/** The buttons: no model, the same checks, and the chat knows what they changed. */
import { simulateReadableStream, type UIMessageChunk } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { users } from "../../lib/db/schema";
import { viewCart } from "../../lib/domain/cart";
import { cancelOrder } from "../../lib/domain/orders";
import { usualOrder } from "../../lib/domain/usual";
import { hit } from "../../lib/domain/rate-limit";
import { runTurn, type TurnInput } from "../../lib/genie/agent";
import { pressButton } from "../../lib/genie/buttons";
import { pendingConfirmation } from "../../lib/genie/gate";
import { createChat, loadHistory } from "../../lib/genie/store";
import { toUIMessages } from "../../lib/genie/view";
import { mcp } from "../../lib/mcp/http";
import { clean, db, DISHES, newUser, openIn, orderCount, RESTAURANTS, restoreCatalogue, setDish, setOpen, type Profile } from "./helpers";

beforeAll(clean);
afterEach(restoreCatalogue);
afterAll(clean);

const fetcher = (url: string | URL, init?: RequestInit) => mcp(new Request(url, init));
const [first, second] = openIn("Pune");
const dishOf = (restaurantId: string) => DISHES.find((d) => d.restaurant_id === restaurantId)!;
const dish = dishOf(first!.id);

async function shopper(profile: Profile = {}) {
  const user = await newUser(profile);
  const chatId = await createChat(db, user.userId);
  const set = (quantity: number, id = dish.id) => pressButton(db, user.userId, { chatId, dish_id: id, quantity });
  const review = () => pressButton(db, user.userId, { chatId, review: true });
  const pending = async () => pendingConfirmation(await loadHistory(db, chatId))?.id ?? null;
  const quantities = async () => (await viewCart(db, user.userId)).items.map((i) => i.quantity);
  return { ...user, chatId, set, review, pending, quantities };
}

type Step = string | ((seen: string) => [string, Record<string, unknown>]);
/** A scripted model; `prompts` collects what it was told. */
async function turn(userId: string, chatId: string, input: TurnInput, steps: Step[] = [], prompts: string[] = []) {
  let n = 0;
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      prompts.push(JSON.stringify(prompt));
      const step = steps[n++] ?? "Done.";
      const call = typeof step === "string" ? null : step(JSON.stringify(prompt));
      const chunks = call
        ? [{ type: "tool-call", toolCallId: crypto.randomUUID(), toolName: call[0], input: JSON.stringify(call[1]) }]
        : [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: step as string }, { type: "text-end", id: "t" }];
      return { stream: simulateReadableStream({ chunks: [...chunks, { type: "finish", finishReason: { unified: call ? "tool-calls" : "stop" }, usage: { inputTokens: {}, outputTokens: {} } }] as any }) };
    },
  });
  const stream = await runTurn({ db, userId, chatId, input, fetcher, model: () => model });
  const outputs: any[] = [];
  for await (const c of stream as unknown as AsyncIterable<UIMessageChunk>) if (c.type === "tool-output-available") outputs.push(c.output);
  return outputs;
}

const placeSeen: Step = (seen) => ["place_order", { confirmation_id: [...seen.matchAll(/confirmation_id[\\": ]+([0-9a-f-]{36})/g)].at(-1)?.[1] ?? "none" }];

describe("the quantity buttons", () => {
  it("add, set and remove, and a repeated tap adds nothing", async () => {
    const u = await shopper();
    await u.set(1);
    await u.set(1);
    expect(await u.quantities()).toEqual([1]);
    await u.set(3);
    expect(await u.quantities()).toEqual([3]);
    await u.set(0);
    expect(await u.quantities()).toEqual([]);
  });

  it("refuse an allergen on the profile or said in chat, with the reason", async () => {
    const nutty = DISHES.find((d) => d.restaurant_id && openIn("Pune").some((r) => r.id === d.restaurant_id) && d.allergens.includes("peanut"))!;
    const saved = await shopper({ allergens: ["peanut"] });
    await expect(saved.set(1, nutty.id)).rejects.toMatchObject({ code: "unsafe_dish", message: expect.stringContaining("peanut") });
    const said = await shopper();
    await turn(said.userId, said.chatId, { message: "I'm allergic to peanuts" }, ["Noted."]);
    await expect(said.set(1, nutty.id)).rejects.toMatchObject({ code: "allergy_in_chat", message: expect.stringContaining("You said") });
    expect(await said.quantities()).toEqual([]);
  });

  it("refuse a diet break and a closed restaurant", async () => {
    const veg = await shopper({ diet: "veg" });
    const meat = DISHES.find((d) => openIn("Pune").some((r) => r.id === d.restaurant_id) && d.veg_type === "nonveg")!;
    await expect(veg.set(1, meat.id)).rejects.toMatchObject({ code: "unsafe_dish" });
    const u = await shopper();
    await setOpen(first!.id, false);
    await expect(u.set(1)).rejects.toMatchObject({ code: "restaurant_closed" });
  });

  it("name the restaurant already in the cart, without ids, and leave the cart alone", async () => {
    const u = await shopper();
    await u.set(2);
    const name = RESTAURANTS.find((r) => r.id === first!.id)!.name;
    await expect(u.set(1, dishOf(second!.id).id)).rejects.toMatchObject({
      code: "cart_has_other_restaurant", message: `Your cart has dishes from ${name}. Remove them first to order from another restaurant.`,
    });
    expect(await u.quantities()).toEqual([2]);
  });
});

describe("Review order and confirmation", () => {
  it("shows a preview that the Confirm button can place", async () => {
    const u = await shopper();
    await u.set(1);
    await u.review();
    const id = (await u.pending())!;
    const messages = toUIMessages(await loadHistory(db, u.chatId));
    expect(messages.at(-1)!.parts.map((p) => p.type)).toEqual(["dynamic-tool", "text"]);
    const [placed] = await turn(u.userId, u.chatId, { confirm: id });
    expect(placed).toMatchObject({ status: "placed" });
  });

  it("can be answered with a typed yes", async () => {
    const u = await shopper();
    await u.set(1);
    await u.review();
    const [placed] = await turn(u.userId, u.chatId, { message: "yes" }, [placeSeen, "Placed."]);
    expect(placed).toMatchObject({ status: "placed" });
  });

  it("is made unusable by any tap, even one that is then undone", async () => {
    const u = await shopper();
    await u.set(1);
    await u.review();
    const id = (await u.pending())!;
    await u.set(2);
    await u.set(1);
    expect(await u.pending()).toBeNull();
    await expect(turn(u.userId, u.chatId, { confirm: id })).rejects.toMatchObject({ code: "cart_changed" });
    const [refused] = await turn(u.userId, u.chatId, { message: "yes" }, [() => ["place_order", { confirmation_id: id }], "ok"]);
    expect(refused.error.code).toBe("not_confirmed");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("asks twice above ₹2,000", async () => {
    await setDish(dish.id, { price: 2100 });
    const u = await shopper();
    await u.set(1);
    await u.review();
    const [again] = await turn(u.userId, u.chatId, { confirm: (await u.pending())! });
    expect(again.status).toBe("needs_reconfirmation");
    expect(await orderCount(u.userId)).toBe(0);
    const [placed] = await turn(u.userId, u.chatId, { confirm: again.confirmation_id });
    expect(placed.status).toBe("placed");
  });

  it("says why when there is nothing to review", async () => {
    const u = await shopper();
    await expect(u.review()).rejects.toMatchObject({ code: "empty_cart" });
  });
});

describe("what Genie knows about taps", () => {
  it("is told what changed, and taps do not use up its memory of the chat", async () => {
    const u = await shopper();
    await turn(u.userId, u.chatId, { message: "hello there, my favourite word is kumquat" }, ["Hi."]);
    for (let n = 1; n <= 12; n++) await u.set(n);
    const prompts: string[] = [];
    await turn(u.userId, u.chatId, { message: "what did I just do" }, ["Right."], prompts);
    expect(prompts[0]).toContain("changed the cart with buttons");
    expect(prompts[0]).toContain(`(${dish.id}) to 12`);
    expect(prompts[0]).toContain("kumquat");
    await turn(u.userId, u.chatId, { message: "and now" }, ["Ok."], prompts);
    expect(prompts.at(-1)).not.toContain("changed the cart with buttons");
  });

  it("does not take a tap while Genie is replying", async () => {
    const u = await shopper();
    // The lock a running turn holds.
    await hit(db, `genie:run:${u.userId}`, { max: 1, windowSeconds: 90 });
    await expect(u.set(1)).rejects.toMatchObject({ code: "rate_limited" });
  });
});

describe("your usual", () => {
  const usual = (u: Awaited<ReturnType<typeof shopper>>) => pressButton(db, u.userId, { chatId: u.chatId, usual: true });
  const buy = async (u: Awaited<ReturnType<typeof shopper>>, quantity: number) => {
    await u.set(quantity);
    await u.review();
    const [placed] = await turn(u.userId, u.chatId, { confirm: (await u.pending())! });
    return placed.order.order_id as string;
  };

  it("is nothing for someone who never ordered, or only cancelled", async () => {
    const u = await shopper();
    expect(await usualOrder(db, u.userId)).toBeNull();
    await cancelOrder(db, u.userId, await buy(u, 1));
    expect(await usualOrder(db, u.userId)).toBeNull();
  });

  it("is the most repeated order, the latest on a tie, and only the user's own", async () => {
    const u = await shopper();
    await buy(u, 1);
    await buy(u, 2);
    expect((await usualOrder(db, u.userId))!.lines.map((l) => l.qty)).toEqual([2]);
    await buy(u, 1);
    await buy(u, 3);
    expect((await usualOrder(db, u.userId))!.lines.map((l) => l.qty)).toEqual([1]);
    expect(await usualOrder(db, (await newUser()).userId)).toBeNull();
  });

  it("fills the cart and asks for confirmation, ordering nothing by itself", async () => {
    const u = await shopper();
    await buy(u, 2);
    await usual(u);
    expect(await u.quantities()).toEqual([2]);
    expect(await u.pending()).not.toBeNull();
    expect(await orderCount(u.userId)).toBe(1);
  });

  it("changes nothing when it cannot be repeated", async () => {
    const u = await shopper();
    await buy(u, 1);
    await setOpen(first!.id, false);
    await expect(usual(u)).rejects.toMatchObject({ code: "restaurant_closed" });
    await setOpen(first!.id, true);
    await setDish(dish.id, { allergens: ["peanut"] });
    await db.update(users).set({ allergens: ["peanut"] }).where(eq(users.id, u.userId));
    await expect(usual(u)).rejects.toMatchObject({ code: "unsafe_dish" });
    expect(await u.quantities()).toEqual([]);
  });

  it("does not replace a cart with something else in it", async () => {
    const u = await shopper();
    await buy(u, 1);
    await u.set(5);
    await expect(usual(u)).rejects.toMatchObject({ code: "cart_changed" });
    expect(await u.quantities()).toEqual([5]);
  });
});

describe("Genie after Review order and Your usual", () => {
  const second_ = () => DISHES.filter((d) => d.restaurant_id === first!.id && d.id !== dish.id)[0]!;
  const prompted = async (u: Awaited<ReturnType<typeof shopper>>, message: string) => {
    const prompts: string[] = [];
    await turn(u.userId, u.chatId, { message }, ["Ok."], prompts);
    return prompts[0]!;
  };

  it("still knows the last dish tapped, and what was reviewed", async () => {
    const u = await shopper();
    const other = second_();
    await u.set(1);
    await u.set(1, other.id);
    await u.review();
    const prompt = await prompted(u, "make it two");
    expect(prompt).toContain("changed the cart with buttons");
    expect(prompt).toContain(`set ${other.name} (${other.id}) to 1`);
    expect(prompt).toContain(`items 1× `);
    expect(prompt).toContain(`${other.name} (${other.id})`);
  });

  it("forgets taps once their order was placed, and knows the usual it refilled", async () => {
    const u = await shopper();
    await u.set(2);
    await u.review();
    await turn(u.userId, u.chatId, { confirm: (await u.pending())! });
    expect(await prompted(u, "what now then")).not.toContain("changed the cart with buttons");
    await pressButton(db, u.userId, { chatId: u.chatId, usual: true });
    const prompt = await prompted(u, "make it three");
    expect(prompt).toContain(`set ${dish.name} (${dish.id}) to 2`);
    expect(prompt).toContain(`items 2× ${dish.name} (${dish.id})`);
  });
});
