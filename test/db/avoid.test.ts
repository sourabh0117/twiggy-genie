/** The "is it an allergy?" question, asked by Genie's server with no model. */
import { simulateReadableStream, type UIMessageChunk } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { viewCart } from "../../lib/domain/cart";
import { runTurn, type TurnInput } from "../../lib/genie/agent";
import { allergyOffer } from "../../lib/genie/allergy-offer";
import { pressButton } from "../../lib/genie/buttons";
import { pendingConfirmation } from "../../lib/genie/gate";
import { createChat, loadHistory } from "../../lib/genie/store";
import { mcp } from "../../lib/mcp/http";
import { clean, db, DISHES, newUser, openIn, orderCount } from "./helpers";

beforeAll(clean);
afterAll(clean);

const fetcher = (url: string | URL, init?: RequestInit) => mcp(new Request(url, init));
const dish = DISHES.find((d) => d.restaurant_id === openIn("Pune")[0]!.id)!;

type Step = string | ((seen: string) => [string, Record<string, unknown>]);
async function shopper() {
  const user = await newUser();
  const chatId = await createChat(db, user.userId);
  const prompts: string[] = [];
  const say = async (input: TurnInput | string, steps: Step[] = []) => {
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
    const stream = await runTurn({ db, userId: user.userId, chatId, fetcher, model: () => model, input: typeof input === "string" ? { message: input } : input });
    let text = "";
    const outputs: any[] = [];
    for await (const c of stream as unknown as AsyncIterable<UIMessageChunk>) {
      if (c.type === "text-delta") text += c.delta;
      if (c.type === "tool-output-available") outputs.push(c.output);
    }
    return { text, outputs };
  };
  const add: Step = () => ["add_to_cart", { dish_id: dish.id, quantity: 1 }];
  const pending = async () => pendingConfirmation(await loadHistory(db, chatId))?.id ?? null;
  return { ...user, chatId, say, add, prompts, pending };
}
const count = async (userId: string) => (await viewCart(db, userId)).items.length;

describe("a food to avoid that no label lists", () => {
  it.each([["order something, no karela", "karela"], ["kuch mangwa do bina karela", "karela"], ["बिना करेले के कुछ मंगवा दो", "करेले"], ["karele ke bina kuch mangwa do", "karele"], ["करेले के बिना", "करेले"]])(
    "is asked about with no model call: %s", async (message, food) => {
      const u = await shopper();
      const reply = await u.say(message);
      expect(reply.text.toLowerCase().normalize("NFC")).toContain(food.normalize("NFC"));
      expect(reply.text.toLowerCase()).toContain("allergy");
      expect(u.prompts).toHaveLength(0);
    });

  it("blocks nothing, is asked once, and the model is told to avoid it", async () => {
    const u = await shopper();
    await u.say("no karela");
    const after = await u.say("just avoid it, add one", [u.add, "Added."]);
    expect(after.outputs[0].items).toHaveLength(1);
    expect(u.prompts[0]).toContain("rather avoid: karela");
    const again = await u.say("and no karela in anything", ["Sure."]);
    expect(again.text).toBe("Sure.");
    expect(await allergyOffer(db, u.userId, u.chatId)).toBeNull();
  });

  it("becomes an allergy on yes, and the usual rule for an unlabelled one applies", async () => {
    const u = await shopper();
    await u.say("no karela");
    const reply = await u.say("yes", [u.add, "I cannot."]);
    expect(reply.outputs[0].error.code).toBe("allergy_in_chat");
    expect(await count(u.userId)).toBe(0);
    expect(await allergyOffer(db, u.userId, u.chatId)).toEqual({ allergens: [], unknown: ["karela"] });
  });

  it("places nothing when the question follows a preview and the user says yes", async () => {
    const u = await shopper();
    await u.say("add one and show me", [u.add, () => ["preview_order", {}], "Shall I?"]);
    const id = (await u.pending())!;
    await u.say("no karela");
    const reply = await u.say("yes", [() => ["place_order", { confirmation_id: id }], "Not placed."]);
    expect(reply.outputs[0].error).toBeDefined();
    expect(await orderCount(u.userId)).toBe(0);
  });

  it("leaves the Confirm button on the older card working, and Confirm is not read as a yes to it", async () => {
    const u = await shopper();
    await u.say("add one and show me", [u.add, () => ["preview_order", {}], "Shall I?"]);
    const id = (await u.pending())!;
    await u.say("no karela");
    const reply = await u.say({ confirm: id });
    expect(reply.outputs[0].status).toBe("placed");
    expect(await allergyOffer(db, u.userId, u.chatId)).toBeNull();
  });

  it("does not read a yes after Review order as an allergy", async () => {
    const u = await shopper();
    await pressButton(db, u.userId, { chatId: u.chatId, dish_id: dish.id, quantity: 1 });
    await u.say("no karela");
    await pressButton(db, u.userId, { chatId: u.chatId, review: true });
    const id = (await u.pending())!;
    const reply = await u.say("yes", [() => ["place_order", { confirmation_id: id }], "Placed."]);
    expect(reply.outputs[0].status).toBe("placed");
    expect(await allergyOffer(db, u.userId, u.chatId)).toBeNull();
  });

  it("does not forget what was tapped before the question", async () => {
    const u = await shopper();
    await pressButton(db, u.userId, { chatId: u.chatId, dish_id: dish.id, quantity: 1 });
    await u.say("no karela");
    await u.say("just avoid it", ["Okay."]);
    await u.say("make it two", ["Okay."]);
    expect(u.prompts.at(-1)).toContain(`set ${dish.name} (${dish.id}) to 1`);
  });
});

describe("a mapped food named first", () => {
  it.each(["badam ke bina add one", "बादामों के बिना"])("is held in code without a question: %s", async (message) => {
    const u = await shopper();
    const nutty = DISHES.find((d) => d.allergens.includes("tree_nut") && openIn("Pune").some((r) => r.id === d.restaurant_id))!;
    const reply = await u.say(message, [() => ["add_to_cart", { dish_id: nutty.id, quantity: 1 }], "I cannot."]);
    expect(reply.outputs[0].error.code).toBe("allergy_in_chat");
    expect(await count(u.userId)).toBe(0);
  });
});

describe("an order with something to leave out", () => {
  it("asks only about the onion, and the egg dish can still be added", async () => {
    const u = await shopper();
    const eggy = DISHES.find((d) => d.name.startsWith("Egg Fried Rice") && openIn("Pune").some((r) => r.id === d.restaurant_id))!;
    expect(eggy).toBeDefined();
    const asked = await u.say("pyaz ke bina egg fried rice mangwa do");
    expect(asked.text).toContain("pyaz");
    expect(asked.text).not.toContain("egg");
    const reply = await u.say("just avoid it", [() => ["add_to_cart", { dish_id: eggy.id, quantity: 1 }], "Added."]);
    expect(reply.outputs[0].items).toHaveLength(1);
  });
});
