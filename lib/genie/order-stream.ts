/**
 * One short server-sent-events connection for an order. It sends the order when it changes and closes
 * itself after `lifeMs`; the browser reconnects on its own. So no function is held open for minutes,
 * and a dropped connection heals the same way a normal close does.
 */
export const LIFE_MS = 25_000;
export const TICK_MS = 4_000;

export const finished = (status: string) => status === "DELIVERED" || status === "CANCELLED";

type Tracked = { status: string; next_status_in_seconds: number | null };

export function orderStream(
  first: Tracked, read: () => Promise<Tracked>,
  { signal, lifeMs = LIFE_MS, tickMs = TICK_MS }: { signal?: AbortSignal; lifeMs?: number; tickMs?: number } = {},
): ReadableStream<Uint8Array> {
  const text = new TextEncoder();
  let gone = signal?.aborted ?? false;
  let wake = () => {};
  const leave = () => { gone = true; wake(); };
  signal?.addEventListener("abort", leave, { once: true });

  return new ReadableStream({
    async start(controller) {
      const write = (chunk: string) => controller.enqueue(text.encode(chunk));
      const ends = Date.now() + lifeMs;
      let order = first;
      let sent = "";
      try {
        write("retry: 1000\n\n");
        while (!gone) {
          if (order.status !== sent) {
            sent = order.status;
            write(`id: ${order.status}\ndata: ${JSON.stringify(order)}\n\n`);
          }
          // The browser closes on this, so a finished order is never asked about again.
          if (finished(order.status)) { write(`event: done\ndata: ${order.status}\n\n`); break; }
          const next = order.next_status_in_seconds;
          // Waking at the next stage keeps the change prompt; the tick notices a cancel made elsewhere.
          const wait = Math.min(tickMs, next === null ? tickMs : next * 1000 + 100, Math.max(0, ends - Date.now()));
          await new Promise<void>((resolve) => { const timer = setTimeout(resolve, wait); wake = () => { clearTimeout(timer); resolve(); }; });
          if (gone || Date.now() >= ends) break;
          order = await read();
        }
      } catch {
        // A failed read just ends this connection; the browser tries again.
      } finally {
        signal?.removeEventListener("abort", leave);
        if (!gone) controller.close();
      }
    },
    cancel: leave,
  });
}
