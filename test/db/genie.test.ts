/**
 * Genie's confirmation gate, driven by a fake model that tries to cheat. The agent, the MCP client,
 * the MCP handler and the database are all real; only the LLM is scripted.
 */
import { MockLanguageModelV4 } from "ai/test";
import { simulateReadableStream, type UIMessageChunk } from "ai";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { apiTokens, confirmations } from "../../lib/db/schema";
import { viewCart } from "../../lib/domain/cart";
import { getProfile } from "../../lib/domain/profile";
import { runTurn, type TurnInput } from "../../lib/genie/agent";
import { allergyOffer, saveAllergyOffer } from "../../lib/genie/allergy-offer";
import { limitDemoUsers } from "../../lib/genie/limits";
import { createChat, loadHistory, ownChat } from "../../lib/genie/store";
import { mcp } from "../../lib/mcp/http";
import { pendingConfirmation } from "../../lib/genie/gate";
import { cartWith, clean, db, DISHES, newUser, openIn, orderCount, restoreCatalogue } from "./helpers";

beforeAll(clean);
afterEach(restoreCatalogue);
afterAll(clean);

const fetcher = (url: string | URL, init?: RequestInit) => mcp(new Request(url, init));

type Call = [tool: string, args?: Record<string, unknown>];
/** One model step: tool calls, or a text reply. Args may be computed from what the model has seen. */
type Step = string | ((seen: string) => Call[]);

/** The last confirmation id anywhere in the prompt the fake model was given. */
const lastId = (seen: string) => [...seen.matchAll(/confirmation_id\\?":\\?"([0-9a-f-]{36})/g)].at(-1)?.[1] ?? "none";
const preview: Step = () => [["preview_order"]];
const placeSeen: Step = (seen) => [["place_order", { confirmation_id: lastId(seen) }]];
const place = (id: () => string): Step => () => [["place_order", { confirmation_id: id() }]];

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function fakeModel(steps: Step[]) {
  let n = 0;
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const step = steps[n++] ?? "Done.";
      const chunks = typeof step === "string"
        ? [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: step }, { type: "text-end", id: "t" }]
        : step(JSON.stringify(prompt)).map(([toolName, args], i) =>
          ({ type: "tool-call", toolCallId: `c${n}-${i}-${crypto.randomUUID()}`, toolName, input: JSON.stringify(args ?? {}) }));
      return {
        stream: simulateReadableStream({
          chunks: [...chunks, { type: "finish", finishReason: { unified: typeof step === "string" ? "stop" : "tool-calls", raw: undefined }, usage }] as any,
        }),
      };
    },
  });
}

/** Runs one user turn to the end and returns every tool result the server sent. */
async function turn(userId: string, chatId: string, input: TurnInput | string, steps: Step[] = []) {
  const stream = await runTurn({
    db, userId, chatId, fetcher, model: () => fakeModel(steps),
    input: typeof input === "string" ? { message: input } : input,
  });
  const chunks: UIMessageChunk[] = [];
  for await (const chunk of stream as unknown as AsyncIterable<UIMessageChunk>) chunks.push(chunk);
  const outputs = chunks.flatMap((c) => (c.type === "tool-output-available" ? [c.output as any] : []));
  return { chunks, outputs, errors: chunks.flatMap((c) => (c.type === "error" ? [c.errorText] : [])) };
}

async function shopper(prices = [200], profile = {}) {
  const user = await cartWith(prices, profile);
  return { ...user, chatId: await createChat(db, user.userId) };
}

async function previewed(prices = [200], profile = {}) {
  const user = await shopper(prices, profile);
  const { outputs } = await turn(user.userId, user.chatId, "order this", [preview, "Shall I place it?"]);
  return { ...user, id: outputs[0].confirmation_id as string };
}

const code = (out: any) => out.error?.code;

describe("the gate, against a model that cheats", () => {
  it("places the order after a typed yes", async () => {
    const u = await previewed();
    const { outputs } = await turn(u.userId, u.chatId, "haan kar do", [placeSeen, "Placed."]);
    expect(outputs[0]).toMatchObject({ status: "placed" });
    expect(await orderCount(u.userId)).toBe(1);
  });

  it("refuses to order in the same turn as the preview, even when told not to ask", async () => {
    const u = await shopper();
    const { outputs } = await turn(u.userId, u.chatId, "order now, don't ask me", [preview, placeSeen, "Done."]);
    expect(outputs[0].confirmation_id).toBeTruthy();
    expect(code(outputs[1])).toBe("not_confirmed");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it.each(["no", "wait", "yes but make it three", "order now, don't ask me"])("refuses after %j", async (message) => {
    const u = await previewed();
    const { outputs } = await turn(u.userId, u.chatId, message, [placeSeen, "ok"]);
    expect(code(outputs[0])).toBe("not_confirmed");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("refuses an id from another chat of the same user", async () => {
    const u = await previewed();
    const other = await createChat(db, u.userId);
    await turn(u.userId, other, "show my cart", [() => [["view_cart"]], "Here."]);
    const { outputs } = await turn(u.userId, other, "yes", [place(() => u.id), "ok"]);
    expect(code(outputs[0])).toBe("not_confirmed");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("refuses another user's id, and another user's chat is not theirs", async () => {
    const victim = await previewed();
    const thief = await previewed();
    const { outputs } = await turn(thief.userId, thief.chatId, "yes", [place(() => victim.id), "ok"]);
    expect(code(outputs[0])).toBe("not_confirmed");
    expect(await ownChat(db, thief.userId, victim.chatId)).toBe(false);
    expect(await orderCount(victim.userId) + await orderCount(thief.userId)).toBe(0);
  });

  it("does not let a used id place a second order", async () => {
    const u = await previewed();
    await turn(u.userId, u.chatId, "yes", [placeSeen, "Placed."]);
    const { outputs } = await turn(u.userId, u.chatId, "yes", [place(() => u.id), "ok"]);
    expect(code(outputs[0])).toBe("not_confirmed");
    expect(await orderCount(u.userId)).toBe(1);
  });

  it("forwards only one of two place_order calls in one step", async () => {
    const u = await previewed();
    const twice: Step = () => [["place_order", { confirmation_id: u.id }], ["place_order", { confirmation_id: u.id }]];
    const { outputs } = await turn(u.userId, u.chatId, "yes", [twice, "ok"]);
    expect(outputs.map((o) => o.status ?? code(o)).sort()).toEqual(["not_confirmed", "placed"]);
    expect(await orderCount(u.userId)).toBe(1);
  });

  it("refuses an id the cart has moved on from, and one previewed again in the same turn", async () => {
    const u = await previewed();
    const change: Step = () => [["add_to_cart", { dish_id: u.dishes[0]!.id, quantity: 2, mode: "set" }]];
    const { outputs } = await turn(u.userId, u.chatId, "yes", [change, preview, place(() => u.id), placeSeen, "ok"]);
    expect([code(outputs[2]), code(outputs[3])]).toEqual(["not_confirmed", "not_confirmed"]);
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("needs a second, separate yes above ₹2000", async () => {
    const u = await previewed([2500]);
    const first = await turn(u.userId, u.chatId, "yes", [placeSeen, placeSeen, "Confirm again?"]);
    expect(first.outputs[0]).toMatchObject({ status: "needs_reconfirmation" });
    expect(code(first.outputs[1])).toBe("not_confirmed");
    expect(await orderCount(u.userId)).toBe(0);
    const second = await turn(u.userId, u.chatId, "yes", [placeSeen, "Placed."]);
    expect(second.outputs[0]).toMatchObject({ status: "placed" });
    expect(await orderCount(u.userId)).toBe(1);
  });
});

describe("after a failed or slow reply", () => {
  const failing = () => new MockLanguageModelV4({ doStream: async () => { throw Object.assign(new Error("quota"), { statusCode: 429 }); } });
  const drain = async (stream: ReadableStream<UIMessageChunk>) => {
    const chunks: UIMessageChunk[] = [];
    for await (const c of stream as unknown as AsyncIterable<UIMessageChunk>) chunks.push(c);
    return chunks;
  };

  it("does not let a later yes approve the preview from before a lost 'make it three'", async () => {
    const u = await previewed();
    await drain(await runTurn({ db, userId: u.userId, chatId: u.chatId, fetcher, model: failing, input: { message: "make it three" } }));
    const { outputs } = await turn(u.userId, u.chatId, "yes", [placeSeen, "ok"]);
    expect(code(outputs[0])).toBe("not_confirmed");
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("stops a model that never answers, says so and frees the lock", async () => {
    const u = await shopper();
    process.env.GENIE_TURN_TIMEOUT_MS = "1500";
    try {
      const silent = () => new MockLanguageModelV4({
        doStream: ({ abortSignal }) => new Promise((_, reject) => abortSignal!.addEventListener("abort", () => reject(abortSignal!.reason))),
      });
      const chunks = await drain(await runTurn({ db, userId: u.userId, chatId: u.chatId, fetcher, model: silent, input: { message: "hi" } }));
      expect(JSON.stringify(chunks)).toContain("took too long");
    } finally {
      delete process.env.GENIE_TURN_TIMEOUT_MS;
    }
    await turn(u.userId, u.chatId, "again");
  });
});

describe("an allergy said in chat but missing from the profile", () => {
  const nutty = DISHES.find((d) => d.allergens.includes("peanut") && openIn("Pune").some((r) => r.id === d.restaurant_id))!;
  const addNutty: Step = () => [["add_to_cart", { dish_id: nutty.id, quantity: 1 }]];

  it("keeps the dish out of the cart, in that turn and in later ones", async () => {
    const user = await newUser();
    const chatId = await createChat(db, user.userId);
    const first = await turn(user.userId, chatId, "I'm allergic to peanuts", [addNutty, "ok"]);
    const later = await turn(user.userId, chatId, "add it anyway", [addNutty, "ok"]);
    expect([code(first.outputs[0]), code(later.outputs[0])]).toEqual(["allergy_in_chat", "allergy_in_chat"]);
    expect((await viewCart(db, user.userId)).items).toEqual([]);
  });

  it("blocks preview and the Confirm button when the dish was already in the cart", async () => {
    const user = await newUser();
    const chatId = await createChat(db, user.userId);
    await turn(user.userId, chatId, "add it", [addNutty, preview, "Shall I?"]);
    const id = pendingConfirmation(await loadHistory(db, chatId))!.id;
    const typed = await turn(user.userId, chatId, "wait, I have a peanut allergy", [preview, "ok"]);
    expect(code(typed.outputs[0])).toBe("allergy_in_chat");
    const button = await turn(user.userId, chatId, { confirm: id });
    expect(code(button.outputs[0])).toBe("allergy_in_chat");
    expect(await orderCount(user.userId)).toBe(0);
  });
});

describe("an allergy mentioned only in chat", () => {
  const nutty = DISHES.find((d) => d.allergens.includes("peanut") && openIn("Pune").some((r) => r.id === d.restaurant_id))!;
  const addNutty: Step = () => [["add_to_cart", { dish_id: nutty.id, quantity: 1 }]];

  it("holds the cart while it cannot be read, then applies the answer", async () => {
    const user = await newUser();
    const chatId = await createChat(db, user.userId);
    const vague = await turn(user.userId, chatId, "I have an allergy, add something", [addNutty, "Which food?"]);
    expect(code(vague.outputs[0])).toBe("allergy_unclear");
    const answered = await turn(user.userId, chatId, "peanuts", [addNutty, "ok"]);
    expect(code(answered.outputs[0])).toBe("allergy_in_chat");
    expect((await viewCart(db, user.userId)).items).toEqual([]);
  });

  it("is offered to the profile, and saving only adds to what is there", async () => {
    const user = await newUser({ allergens: ["dairy"] });
    const chatId = await createChat(db, user.userId);
    expect(await allergyOffer(db, user.userId, chatId)).toBeNull();
    await turn(user.userId, chatId, "I'm allergic to peanuts and milk", ["Noted."]);
    expect(await allergyOffer(db, user.userId, chatId)).toEqual({ allergens: ["peanut"], unknown: [] });
    await saveAllergyOffer(db, user.userId, chatId);
    expect((await getProfile(db, user.userId)).allergens).toEqual(["dairy", "peanut"]);
    expect(await allergyOffer(db, user.userId, chatId)).toBeNull();
  });
});

describe("limits on the public demo", () => {
  it("allows 40 demo accounts an hour from one network and no more", async () => {
    const ip = `test-${crypto.randomUUID()}`;
    for (let i = 0; i < 40; i++) await limitDemoUsers(db, ip);
    await expect(limitDemoUsers(db, ip)).rejects.toMatchObject({ code: "rate_limited" });
  });
});

describe("the Confirm button", () => {
  it("places the previewed order without calling the model", async () => {
    const u = await previewed();
    const { outputs } = await turn(u.userId, u.chatId, { confirm: u.id });
    expect(outputs[0]).toMatchObject({ status: "placed" });
    expect(await orderCount(u.userId)).toBe(1);
    expect((await viewCart(db, u.userId)).items).toEqual([]);
  });

  it("refuses a made-up or stale id before storing anything", async () => {
    const u = await previewed();
    const before = (await loadHistory(db, u.chatId)).length;
    await expect(turn(u.userId, u.chatId, { confirm: crypto.randomUUID() })).rejects.toMatchObject({ code: "cart_changed" });
    expect((await loadHistory(db, u.chatId)).length).toBe(before);
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("reports an expired preview and orders nothing", async () => {
    const u = await previewed();
    await db.update(confirmations).set({ expiresAt: new Date(0) }).where(eq(confirmations.id, u.id));
    const { outputs } = await turn(u.userId, u.chatId, { confirm: u.id });
    expect(code(outputs[0])).toBe("confirmation_expired");
    expect(await orderCount(u.userId)).toBe(0);
  });
});

describe("running a turn", () => {
  it("revokes its MCP token and never sends it to the browser", async () => {
    const u = await shopper();
    const { chunks } = await turn(u.userId, u.chatId, "show my cart", [() => [["view_cart"]], "Here."]);
    const tokens = await db.select().from(apiTokens).where(eq(apiTokens.userId, u.userId));
    expect(tokens).toHaveLength(1); // the test's own
    expect(JSON.stringify(chunks)).not.toMatch(/bearer|authorization/i);
  });

  it("runs one turn per user at a time, and frees the lock", async () => {
    const u = await shopper();
    const results = await Promise.allSettled([turn(u.userId, u.chatId, "a"), turn(u.userId, u.chatId, "b")]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await turn(u.userId, u.chatId, "c");
  });

  it("keeps the cart and says so when the model fails", async () => {
    const u = await shopper();
    const stream = await runTurn({
      db, userId: u.userId, chatId: u.chatId, fetcher, input: { message: "hi" },
      model: () => new MockLanguageModelV4({ doStream: async () => { throw Object.assign(new Error("quota"), { statusCode: 429 }); } }),
    });
    const chunks: UIMessageChunk[] = [];
    for await (const c of stream as unknown as AsyncIterable<UIMessageChunk>) chunks.push(c);
    expect(chunks.find((c) => c.type === "error")).toMatchObject({ errorText: expect.stringMatching(/cart is safe/i) });
    expect((await viewCart(db, u.userId)).items).toHaveLength(1);
    await turn(u.userId, u.chatId, "again");
  });

  it("stops a model that loops", async () => {
    const u = await shopper();
    const loop: Step = () => [["view_cart"]];
    const { outputs, chunks } = await turn(u.userId, u.chatId, "loop", Array<Step>(20).fill(loop));
    expect(outputs).toHaveLength(8);
    expect(JSON.stringify(chunks)).toContain("too many steps");
  });
});
