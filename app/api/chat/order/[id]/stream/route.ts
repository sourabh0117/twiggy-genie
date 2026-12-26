import { trackOrder } from "@/lib/domain/orders";
import { finished, orderStream } from "@/lib/genie/order-stream";
import { route } from "@/lib/http/respond";
import { sessionCaller } from "@/lib/http/session";

export const maxDuration = 30;

/** Live order status for the signed-in web app. Only the user's own order is ever read. */
export const GET = route(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { db, userId } = await sessionCaller(req);
  const { id } = await params;
  // A reconnect after the final status: 204 tells the browser to stop.
  if (finished(req.headers.get("last-event-id") ?? "")) return new Response(null, { status: 204 });
  const first = await trackOrder(db, userId, id);
  return new Response(orderStream(first, () => trackOrder(db, userId, id), { signal: req.signal }), {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
  });
});
