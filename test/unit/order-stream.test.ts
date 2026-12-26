import { describe, expect, it } from "vitest";
import { orderStream } from "../../lib/genie/order-stream";

const at = (status: string, next: number | null = 30) => ({ status, next_status_in_seconds: next });
const readAll = (stream: ReadableStream<Uint8Array>) => new Response(stream).text();
const statuses = (body: string) => [...body.matchAll(/^id: (\w+)$/gm)].map((m) => m[1]);
/** Gives the listed states one by one, then repeats the last. */
const reader = (...states: ReturnType<typeof at>[]) => {
  let n = 0;
  return { read: async () => states[Math.min(n++, states.length - 1)]!, calls: () => n };
};

describe("the live order stream", () => {
  it("sends each change once and ends at DELIVERED", async () => {
    const r = reader(at("PLACED"), at("ACCEPTED"), at("DELIVERED", null));
    const body = await readAll(orderStream(at("PLACED"), r.read, { tickMs: 1, lifeMs: 2000 }));
    expect(statuses(body)).toEqual(["PLACED", "ACCEPTED", "DELIVERED"]);
    expect(body).toContain("event: done\ndata: DELIVERED");
  });

  it("notices a cancel made elsewhere and stops", async () => {
    const body = await readAll(orderStream(at("PLACED"), reader(at("CANCELLED", null)).read, { tickMs: 1, lifeMs: 2000 }));
    expect(statuses(body)).toEqual(["PLACED", "CANCELLED"]);
    expect(body).toContain("event: done");
  });

  it("closes itself after its lifetime, without saying done", async () => {
    const started = Date.now();
    const body = await readAll(orderStream(at("PREPARING"), reader(at("PREPARING")).read, { tickMs: 10, lifeMs: 80 }));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(statuses(body)).toEqual(["PREPARING"]);
    expect(body).toContain("retry: 1000");
    expect(body).not.toContain("event: done");
  });

  it("stops reading when the browser goes away", async () => {
    const r = reader(at("PLACED"));
    const abort = new AbortController();
    const stream = orderStream(at("PLACED"), r.read, { signal: abort.signal, tickMs: 5, lifeMs: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    abort.abort();
    const calls = r.calls();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(r.calls()).toBeLessThanOrEqual(calls + 1);
    void stream;
  });

  it("ends quietly when a read fails", async () => {
    const body = await readAll(orderStream(at("PLACED"), async () => { throw new Error("database away"); }, { tickMs: 1 }));
    expect(statuses(body)).toEqual(["PLACED"]);
  });
});
