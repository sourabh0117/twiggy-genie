/** The model is out of quota: chat says so, and everything that needs no model carries on. */
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { simulateReadableStream, type UIMessageChunk } from "ai";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { GET as cartRoute } from "../../app/api/cart/route";
import { GET as menuRoute } from "../../app/api/restaurants/[id]/menu/route";
import { runTurn, type TurnInput } from "../../lib/genie/agent";
import { pendingConfirmation } from "../../lib/genie/gate";
import { createChat, loadHistory } from "../../lib/genie/store";
import { mcp } from "../../lib/mcp/http";
import { cartWith, clean, db, orderCount, restoreCatalogue } from "./helpers";

beforeAll(clean);
afterEach(restoreCatalogue);
afterAll(clean);

const fetcher = (url: string | URL, init?: RequestInit) => mcp(new Request(url, init));

const exhausted = (quotaId: string) => new MockLanguageModelV4({
  doStream: async () => {
    throw new APICallError({
      message: "quota exceeded", url: "test:", requestBodyValues: {}, statusCode: 429, isRetryable: false,
      responseBody: JSON.stringify({ quotaId }),
    });
  },
});

const previewing = () => {
  let n = 0;
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          ...(n++ === 0
            ? [{ type: "tool-call", toolCallId: "p", toolName: "preview_order", input: "{}" }]
            : [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Shall I?" }, { type: "text-end", id: "t" }]),
          { type: "finish", finishReason: { unified: n === 1 ? "tool-calls" : "stop" }, usage: { inputTokens: {}, outputTokens: {} } },
        ] as any,
      }),
    }),
  });
};

async function turn(userId: string, chatId: string, input: TurnInput, model: MockLanguageModelV4) {
  const stream = await runTurn({ db, userId, chatId, input, fetcher, model: () => model });
  const chunks: UIMessageChunk[] = [];
  for await (const chunk of stream as unknown as AsyncIterable<UIMessageChunk>) chunks.push(chunk);
  return chunks.flatMap((c) => (c.type === "error" ? [c.errorText] : []));
}

describe("when the model's quota is used up", () => {
  it.each([
    ["GenerateRequestsPerDayPerProjectPerModel-FreeTier", "quota for today is used up"],
    ["GenerateRequestsPerMinutePerProjectPerModel-FreeTier", "try again in a minute"],
  ])("says so plainly (%s)", async (quotaId, says) => {
    const user = await cartWith([200]);
    const errors = await turn(user.userId, await createChat(db, user.userId), { message: "hello there friend" }, exhausted(quotaId));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(says);
    expect(errors[0]).toContain("Confirm button");
    expect(errors[0]).not.toContain("quota exceeded");
  });

  it("keeps the cart, the menu and the Confirm button working", async () => {
    const user = await cartWith([200]);
    const chatId = await createChat(db, user.userId);
    await turn(user.userId, chatId, { message: "order this" }, previewing());
    const id = pendingConfirmation(await loadHistory(db, chatId))!.id;
    const down = exhausted("PerDay");
    await turn(user.userId, chatId, { message: "make it a bit bigger" }, down);
    expect(pendingConfirmation(await loadHistory(db, chatId))?.id).toBe(id);

    const headers = { authorization: `Bearer ${user.token}` };
    const cart = await cartRoute(new Request("http://x/api/cart", { headers }));
    expect(await cart.json()).toMatchObject({ total: 200 });
    const menu = await menuRoute(new Request("http://x", { headers }), { params: Promise.resolve({ id: user.restaurant.id }) });
    expect(menu.status).toBe(200);

    expect(await turn(user.userId, chatId, { confirm: id }, down)).toEqual([]);
    expect(await orderCount(user.userId)).toBe(1);
  });
});
