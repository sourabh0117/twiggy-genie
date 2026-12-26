"use client";
import { useEffect, useState } from "react";
import { STAGES } from "@/lib/domain/lifecycle";
import { api, ApiError } from "@/lib/ui/api";

export interface Order {
  order_id: string;
  status: string;
  restaurant_name: string;
  total: number;
  eta_minutes: number;
  items: { dish_id: string; name: string; quantity: number }[];
}

const NAMES: Record<string, string> = {
  PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered",
};
const finished = (status: string) => status === "DELIVERED" || status === "CANCELLED";

/** Reads the order from the server every few seconds until it is over. `version` forces a fresh read. */
export function useOrder(path: string | null, version: unknown) {
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!path) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      let again = true;
      try {
        // One order by id, or `{ order }` for the latest, which may be null.
        const body = await api<Order | { order: Order | null }>(path);
        if (stop) return;
        const next = "order" in body ? body.order : body;
        setOrder(next);
        setError("");
        again = next !== null && !finished(next.status);
      } catch (err) {
        if (stop) return;
        if (err instanceof ApiError && err.status === 404) again = false;
        else setError((err as Error).message);
      }
      if (again) timer = setTimeout(read, 5000);
    };
    void read();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [path, version]);
  return { order, error };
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
