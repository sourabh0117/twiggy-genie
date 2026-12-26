"use client";
import { useState } from "react";
import { OrderTimeline, useOrder } from "./OrderTimeline";
import { Quantity } from "./Quantity";
import type { useCart } from "./useCart";

/** Everything here is read from the server, never from what Genie said. `version` changes when a tool ran. */
export function CartPanel({ version, state, busy, onSet, onReview }: {
  version: string; state: ReturnType<typeof useCart>; busy: boolean;
  onSet: (dishId: string, quantity: number) => void; onReview: () => void;
}) {
  const { cart, error, retry } = state;
  const [open, setOpen] = useState(false);
  const { order } = useOrder("/api/chat/order", version);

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
            <p className="alert" role="alert">{error} <button type="button" className="link" onClick={retry}>Retry</button></p>
          ) : !cart ? (
            <p className="muted">Loading…</p>
          ) : cart.items.length === 0 ? (
            <p className="muted">Nothing yet. Tell Genie what you feel like eating.</p>
          ) : (
            <>
              <p className="muted">{cart.restaurant?.name}{cart.eta_minutes !== null && ` · about ${cart.eta_minutes} min`}</p>
              <ul className="lines">
                {cart.items.map((i) => (
                  <li key={i.dish_id} className="cart-line">
                    <span>{i.name}{i.blocked.length > 0 && <em className="blocked"> Not safe: {i.blocked.join("; ")}</em>}</span>
                    <span>₹{i.line_total}</span>
                    <Quantity name={i.name} quantity={i.quantity} disabled={busy} onSet={(n) => onSet(i.dish_id, n)} />
                    <button type="button" className="link remove" disabled={busy} onClick={() => onSet(i.dish_id, 0)} aria-label={`Remove ${i.name} from the cart`}>Remove</button>
                  </li>
                ))}
              </ul>
              <p className="total"><span>Total</span><strong>₹{cart.total}</strong></p>
              {cart.over_budget_by > 0 && <p className="alert">₹{cart.over_budget_by} over your ₹{cart.budget} budget.</p>}
              {cart.warning && <p className="alert">{cart.warning.replace(/^NOT DELIVERABLE: /, "").split(" This cart cannot")[0]}</p>}
              <button type="button" className="button primary review" disabled={busy} onClick={() => { setOpen(false); onReview(); }}>Review order</button>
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
