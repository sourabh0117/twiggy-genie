"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/ui/api";
import { OrderTimeline, useOrder } from "./OrderTimeline";

interface Cart {
  warning: string | null;
  restaurant: { name: string } | null;
  items: { dish_id: string; name: string; quantity: number; line_total: number; blocked: string[] }[];
  total: number;
  budget: number | null;
  over_budget_by: number;
  eta_minutes: number | null;
}

/** Everything here is read from the server, never from what Genie said. `version` changes when a tool ran. */
export function CartPanel({ version }: { version: string }) {
  const [cart, setCart] = useState<Cart>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [open, setOpen] = useState(false);
  const { order } = useOrder("/api/chat/order", version);

  useEffect(() => {
    let stale = false;
    api<Cart>("/api/cart")
      .then((c) => { if (!stale) { setCart(c); setError(""); } })
      .catch((err: Error) => { if (!stale) setError(err.message); });
    return () => { stale = true; };
  }, [version, retry]);

  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  return (
    <aside className={`side ${open ? "open" : ""}`} aria-label="Cart and order">
      <button type="button" className="side-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>Cart · {count} {count === 1 ? "item" : "items"}{order && !["DELIVERED", "CANCELLED"].includes(order.status) ? " · order on" : ""}</span>
        <strong>₹{cart?.total ?? 0}</strong>
      </button>
      <div className="side-body">
        <section className="panel">
          <h2>Your cart</h2>
          {error ? (
            <p className="alert" role="alert">{error} <button type="button" className="link" onClick={() => setRetry(retry + 1)}>Retry</button></p>
          ) : !cart ? (
            <p className="muted">Loading…</p>
          ) : cart.items.length === 0 ? (
            <p className="muted">Nothing yet. Tell Genie what you feel like eating.</p>
          ) : (
            <>
              <p className="muted">{cart.restaurant?.name}{cart.eta_minutes !== null && ` · about ${cart.eta_minutes} min`}</p>
              <ul className="lines">
                {cart.items.map((i) => (
                  <li key={i.dish_id}>
                    <span><b>{i.quantity}×</b> {i.name}{i.blocked.length > 0 && <em className="blocked"> Not safe: {i.blocked.join("; ")}</em>}</span>
                    <span>₹{i.line_total}</span>
                  </li>
                ))}
              </ul>
              <p className="total"><span>Total</span><strong>₹{cart.total}</strong></p>
              {cart.over_budget_by > 0 && <p className="alert">₹{cart.over_budget_by} over your ₹{cart.budget} budget.</p>}
              {cart.warning && <p className="alert">{cart.warning}</p>}
            </>
          )}
        </section>
        {order && (
          <section className="panel">
            <h2>Latest order</h2>
            <p className="muted">{order.restaurant_name} · ₹{order.total}</p>
            <OrderTimeline order={order} />
          </section>
        )}
      </div>
    </aside>
  );
}
