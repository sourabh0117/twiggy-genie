/**
 * One live connection per order, shared by everything on the page that shows it. Server-sent events,
 * with plain polling if the stream cannot be used.
 */
import { api, ApiError } from "./api";

export interface Order {
  order_id: string;
  status: string;
  restaurant_name: string;
  total: number;
  eta_minutes: number;
  items: { dish_id: string; name: string; quantity: number }[];
}
export type Live = { order: Order | null; error: string };

const finished = (status: string) => status === "DELIVERED" || status === "CANCELLED";

interface Feed { live: Live; listeners: Set<(live: Live) => void>; stop: () => void }
const feeds = new Map<string, Feed>();

function open(id: string): Feed {
  const feed: Feed = { live: { order: null, error: "" }, listeners: new Set(), stop: () => {} };
  const publish = (live: Live) => {
    feed.live = live;
    for (const listener of feed.listeners) listener(live);
  };
  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const poll = async () => {
    let again = true;
    try {
      const order = await api<Order>(`/api/orders/${id}`);
      if (stopped) return;
      publish({ order, error: "" });
      again = !finished(order.status);
    } catch (err) {
      if (stopped) return;
      if (err instanceof ApiError && (err.status === 404 || err.status === 401)) again = false;
      else publish({ order: feed.live.order, error: (err as Error).message });
    }
    if (again) timer = setTimeout(poll, 5000);
  };

  if (typeof EventSource === "undefined") void poll();
  else {
    let failures = 0;
    source = new EventSource(`/api/chat/order/${id}/stream`);
    source.onmessage = (event) => {
      failures = 0;
      publish({ order: JSON.parse(event.data) as Order, error: "" });
    };
    source.addEventListener("done", () => source!.close());
    // A normal close lands here too, and the browser reconnects by itself. Only repeated failures
    // with nothing received, or a refusal that closes the source, mean the stream cannot be used.
    source.onerror = () => {
      if (source!.readyState !== EventSource.CLOSED && ++failures < 4) return;
      source!.close();
      if (!stopped && !(feed.live.order && finished(feed.live.order.status))) void poll();
    };
  }
  feed.stop = () => {
    stopped = true;
    source?.close();
    clearTimeout(timer);
  };
  return feed;
}

export function watchOrder(id: string, listener: (live: Live) => void): () => void {
  let feed = feeds.get(id);
  if (!feed) feeds.set(id, (feed = open(id)));
  feed.listeners.add(listener);
  listener(feed.live);
  return () => {
    feed.listeners.delete(listener);
    if (feed.listeners.size === 0) {
      feed.stop();
      feeds.delete(id);
    }
  };
}
