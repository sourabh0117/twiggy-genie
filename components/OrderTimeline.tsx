"use client";
import { useEffect, useState } from "react";
import { STAGES } from "@/lib/domain/lifecycle";
import { api } from "@/lib/ui/api";
import { watchOrder, type Live, type Order } from "@/lib/ui/order-live";

export type { Order };

const NAMES: Record<string, string> = {
  PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered",
};
/** The order as it is now, updating by itself until it is delivered or cancelled. */
export function useOrder(orderId: string | null) {
  const [live, setLive] = useState<Live>({ order: null, error: "" });
  useEffect(() => (orderId ? watchOrder(orderId, setLive) : undefined), [orderId]);
  // Until the new feed answers, never show the previous order's status.
  return live.order && live.order.order_id !== orderId ? { order: null, error: "" } : live;
}

/** Which order is the latest. `version` changes when something may have placed or cancelled one. */
export function useLatestOrder(version: unknown) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    void api<{ order: Order | null }>("/api/chat/order").then((body) => { if (!stop) setId(body.order?.order_id ?? null); }, () => {});
    return () => { stop = true; };
  }, [version]);
  return useOrder(id);
}

export function OrderTimeline({ order }: { order: Order }) {
  if (order.status === "CANCELLED") return <p className="alert">This order was cancelled.</p>;
  const at = STAGES.indexOf(order.status as (typeof STAGES)[number]);
  return (
    <ol className="timeline" aria-label={`Order status: ${NAMES[order.status]}`}>
      {STAGES.map((stage, i) => (
        <li key={stage} className={i < at || order.status === "DELIVERED" ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
          {NAMES[stage]}
        </li>
      ))}
    </ol>
  );
}
