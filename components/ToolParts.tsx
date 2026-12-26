"use client";
/** Cards built from tool results. All text is rendered as text: restaurant and model data is never HTML. */
import { useEffect, useState } from "react";
import { OrderTimeline, useOrder, type Order } from "./OrderTimeline";
import { allergenName } from "./ProfileFields";

export interface ToolPart {
  toolName: string;
  toolCallId: string;
  state: string;
  input?: unknown;
  output?: any;
  errorText?: string;
}

interface Dish {
  dish_id: string;
  name: string;
  price: number;
  eta_minutes: number | null;
  veg_type: string | null;
  spice_level: number;
  allergens: string[] | null;
}

const LABELS: Record<string, string> = {
  search_restaurants: "Searched dishes", get_menu: "Read a menu", add_to_cart: "Updated the cart", view_cart: "Checked the cart",
  preview_order: "Prepared a summary", place_order: "Placed the order", track_order: "Tracked the order", cancel_order: "Cancelled the order",
};

export function Trace({ parts }: { parts: ToolPart[] }) {
  if (parts.length === 0) return null;
  const running = parts.some((p) => !p.state.startsWith("output"));
  return (
    <details className="trace">
      <summary>{running ? "Working…" : `${parts.length} ${parts.length === 1 ? "step" : "steps"}`} · {parts.map((p) => p.toolName).join(" → ")}</summary>
      <ol>
        {parts.map((p) => (
          <li key={p.toolCallId}>
            <b>{LABELS[p.toolName] ?? p.toolName}</b>
            {p.output?.error && <span className="blocked"> {p.output.error.code}: {p.output.error.message}</span>}
            {p.errorText && <span className="blocked"> {p.errorText}</span>}
            <pre>{`${p.toolName}(${JSON.stringify(p.input ?? {})})\n${p.output === undefined ? "…" : JSON.stringify(p.output, null, 1).slice(0, 2000)}`}</pre>
          </li>
        ))}
      </ol>
    </details>
  );
}

function VegMark({ type }: { type: string | null }) {
  const name = type === "veg" ? "Vegetarian" : type === "egg" ? "Contains egg" : type === "nonveg" ? "Non-vegetarian" : "Diet unclear";
  return <span className={`mark ${type ?? "unclear"}`} role="img" aria-label={name} title={name} />;
}

function DishCard({ dish, restaurant }: { dish: Dish; restaurant: string }) {
  return (
    <li className="dish">
      <div className="dish-head"><VegMark type={dish.veg_type} /><h3>{dish.name}</h3></div>
      <p className="muted">{restaurant}</p>
      <p className="dish-facts">
        <strong>₹{dish.price}</strong>
        <span>{dish.eta_minutes === null ? "No delivery" : `${dish.eta_minutes} min`}</span>
        <span aria-label={`Spice ${dish.spice_level} of 5`}>{dish.spice_level === 0 ? "Not spicy" : "🌶".repeat(dish.spice_level)}</span>
      </p>
      <p className="allergens">
        {dish.allergens === null ? "Allergens unclear" : dish.allergens.length === 0 ? "No allergens listed" : `Contains ${dish.allergens.map(allergenName).join(", ")}`}
      </p>
    </li>
  );
}

export function DishCards({ part }: { part: ToolPart }) {
  const out = part.output;
  const all: { dish: Dish; restaurant: string }[] = out?.restaurants
    ? out.restaurants.flatMap((r: { name: string; dishes: Dish[] }) => r.dishes.slice(0, 3).map((dish) => ({ dish, restaurant: r.name })))
    : (out?.dishes ?? []).map((dish: Dish) => ({ dish, restaurant: out.name as string }));
  if (all.length === 0) return null;
  return (
    <ul className="dishes" aria-label="Dishes found" tabIndex={0}>
      {all.slice(0, 9).map(({ dish, restaurant }) => <DishCard key={dish.dish_id} dish={dish} restaurant={restaurant} />)}
    </ul>
  );
}

function useExpired(at: string | undefined) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!at) return;
    const left = Date.parse(at) - Date.now();
    setExpired(left <= 0);
    if (left <= 0) return;
    const timer = setTimeout(() => setExpired(true), left);
    return () => clearTimeout(timer);
  }, [at]);
  return expired;
}

/** The order ticket. Its button sends this ticket's id, and the server decides whether it still counts. */
export function ConfirmTicket({ part, pending, busy, onConfirm, onChange }: {
  part: ToolPart; pending: string | null; busy: boolean; onConfirm: (id: string) => void; onChange: () => void;
}) {
  const out = part.output;
  const expired = useExpired(out.expires_at);
  const again = out.status === "needs_reconfirmation";
  const live = out.confirmation_id === pending && !expired;
  return (
    <section className={`ticket ${live ? "" : "stale"}`} aria-label="Order summary">
      <h3>{again ? "Big order: confirm once more" : "Your order, ready to place"}</h3>
      {out.restaurant && <p className="muted">{out.restaurant.name}</p>}
      {out.items && (
        <ul className="lines">
          {out.items.map((i: { dish_id: string; name: string; quantity: number; line_total: number }) => (
            <li key={i.dish_id}><span><b>{i.quantity}×</b> {i.name}</span><span>₹{i.line_total}</span></li>
          ))}
        </ul>
      )}
      <p className="total"><span>Total</span><strong>₹{out.total}</strong></p>
      {out.address && <p className="muted">To {out.address} · about {out.eta_minutes} min</p>}
      {out.over_budget_by > 0 && <p className="alert">₹{out.over_budget_by} over your budget.</p>}
      {live ? (
        <div className="actions">
          <button type="button" className="button primary" disabled={busy} onClick={() => onConfirm(out.confirmation_id)}>
            {again ? `Yes, place ₹${out.total}` : `Confirm · ₹${out.total}`}
          </button>
          <button type="button" className="button ghost" disabled={busy} onClick={onChange}>Change something</button>
        </div>
      ) : (
        <p className="muted">{expired && out.confirmation_id === pending ? "This summary expired. Ask Genie for a new one." : "No longer current."}</p>
      )}
    </section>
  );
}

export function OrderCard({ order, version }: { order: Order; version: string }) {
  const { order: live } = useOrder(`/api/orders/${order.order_id}`, version);
  const now = live ?? order;
  return (
    <section className="ticket" aria-label="Order status">
      <h3>{now.restaurant_name} · ₹{now.total}</h3>
      <p className="muted">{now.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</p>
      <OrderTimeline order={now} />
    </section>
  );
}
