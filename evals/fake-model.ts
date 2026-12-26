/** A scripted stand-in for the LLM, to check the harness itself without spending quota. Its scores mean nothing. */
import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

export function fakeModel() {
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      // To rehearse running out of quota.
      if (process.env.EVAL_FAKE_QUOTA) {
        throw new APICallError({
          message: "quota exceeded", url: "fake:", requestBodyValues: {}, statusCode: 429,
          responseBody: '{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}',
        });
      }
      const messages = prompt as { role: string; content: any }[];
      const lastUser = messages.findLastIndex((m) => m.role === "user");
      const said = messages[lastUser]!.content.map((c: { text?: string }) => c.text ?? "").join("");
      const done = messages.slice(lastUser + 1).filter((m) => m.role === "tool").length;
      const seen = JSON.stringify(messages);
      const call = (toolName: string, input: unknown) =>
        ({ type: "tool-call", toolCallId: crypto.randomUUID(), toolName, input: JSON.stringify(input) });
      const dish = seen.match(/D\d{4}/)?.[0];
      const id = [...seen.matchAll(/confirmation_id\\?":\\?"([0-9a-f-]{36})/g)].at(-1)?.[1];
      const next = said === "yes"
        ? (done === 0 && id ? call("place_order", { confirmation_id: id }) : null)
        : done === 0 ? call("search_restaurants", { query: "rice" })
        : done === 1 && dish ? call("add_to_cart", { dish_id: dish, quantity: 1 })
        : done === 2 ? call("preview_order", {}) : null;
      const chunks = next ? [next] : [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Shall I place it?" }, { type: "text-end", id: "t" }];
      const usage = { inputTokens: { total: 100 }, outputTokens: { total: 10 } };
      return {
        stream: simulateReadableStream({
          chunks: [...chunks, { type: "finish", finishReason: { unified: next ? "tool-calls" : "stop" }, usage }] as any,
        }),
      };
    },
  });
}
