"use client";
/** Cards built from tool results. All text is rendered as text: restaurant and model data is never HTML. */
import { useEffect, useRef, useState } from "react";
import { OrderTimeline, useOrder, type Order } from "./OrderTimeline";
import { Quantity } from "./Quantity";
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

/** Spice 0 and 1 and desserts get no chilli at all. 2 matches what search calls mild. */
const SPICE: Record<number, string> = { 2: "Mild", 3: "Medium", 4: "Hot", 5: "Very hot" };

function Spice({ level, cuisine }: { level: number; cuisine: string }) {
  const label = SPICE[level];
  if (!label || cuisine === "Desserts") return null;
  return (
    <span className="spice" title={`Spice level ${level} of 5`}>
      <span aria-hidden="true">{"🌶".repeat(level - 1)} </span>{label}<span className="sr-only"> spicy, level {level} of 5</span>
    </span>
  );
}

interface Found {
  dish: Dish;
  restaurant: string;
  cuisine: string;
}

export interface CartControls {
  inCart: Map<string, number>;
  busy: boolean;
  onSet: (dishId: string, quantity: number) => void;
}

function DishCard({ dish, restaurant, cuisine, controls }: Found & { controls: CartControls }) {
  const inCart = controls.inCart.get(dish.dish_id) ?? 0;
  return (
    <li className={`dish ${inCart > 0 ? "picked" : ""}`}>
      <div className="dish-head"><VegMark type={dish.veg_type} /><h3>{dish.name}</h3></div>
      <p className="muted">{restaurant}</p>
      <p className="dish-facts">
        <strong>₹{dish.price}</strong>
        <span>{dish.eta_minutes === null ? "No delivery" : `${dish.eta_minutes} min`}</span>
        <Spice level={dish.spice_level} cuisine={cuisine} />
      </p>
      <p className="allergens">
        {dish.allergens === null ? "Allergens unclear" : dish.allergens.length === 0 ? "No allergens listed" : `Contains ${dish.allergens.map(allergenName).join(", ")}`}
      </p>
      <div className="dish-actions">
        {inCart > 0 && <span className="in-cart">✓ In cart</span>}
        <Quantity name={dish.name} quantity={inCart} disabled={controls.busy} onSet={(n) => controls.onSet(dish.dish_id, n)} />
      </div>
    </li>
  );
}

/** Says that a row goes on: a count and two arrows, shown only when the cards do not all fit. */
function useScrollRow(count: number) {
  const ref = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ overflow: false, start: true, end: false });
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const measure = () => setEdges({
      overflow: row.scrollWidth > row.clientWidth + 1,
      start: row.scrollLeft <= 1,
      end: row.scrollLeft + row.clientWidth >= row.scrollWidth - 1,
    });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(row);
    row.addEventListener("scroll", measure, { passive: true });
    return () => {
      watch.disconnect();
      row.removeEventListener("scroll", measure);
    };
  }, [count]);
  const move = (direction: 1 | -1) => ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.8, behavior: "smooth" });
  return { ref, ...edges, move };
}

export function DishCards({ part, controls }: { part: ToolPart; controls: CartControls }) {
  const { inCart } = controls;
  const out = part.output;
  const every: Found[] = out?.restaurants
    ? out.restaurants.flatMap((r: { name: string; cuisine: string; dishes: Dish[] }) => r.dishes.map((dish) => ({ dish, restaurant: r.name, cuisine: r.cuisine })))
    : (out?.dishes ?? []).map((dish: Dish) => ({ dish, restaurant: out.name as string, cuisine: out.cuisine as string }));
  // Up to three per restaurant and nine in all, but never hiding a dish that is in the cart.
  const per = new Map<string, number>();
  const picked = every.filter((f) => inCart.has(f.dish.dish_id));
  for (const f of every) {
    const n = per.get(f.restaurant) ?? 0;
    if (picked.length >= 9 || picked.includes(f) || (out?.restaurants && n >= 3)) continue;
    picked.push(f);
    per.set(f.restaurant, n + 1);
  }
  const shown = every.filter((f) => picked.includes(f));
  const row = useScrollRow(shown.length);
  if (shown.length === 0) return null;
  return (
    <div className={`dish-row ${row.overflow && !row.end ? "more" : ""}`}>
      <ul ref={row.ref} className="dishes" aria-label="Dishes found" tabIndex={0}>
        {shown.map((f) => <DishCard key={f.dish.dish_id} {...f} controls={controls} />)}
      </ul>
      {row.overflow && (
        <div className="dish-scroll">
          <span className="muted">{shown.length} dishes, scroll for more</span>
          <button type="button" aria-label="Previous dishes" disabled={row.start} onClick={() => row.move(-1)}>‹</button>
          <button type="button" aria-label="Next dishes" disabled={row.end} onClick={() => row.move(1)}>›</button>
        </div>
      )}
    </div>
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
export function ConfirmTicket({ part, pending, placed, busy, onConfirm, onChange }: {
  part: ToolPart; pending: string | null; placed: Set<string>; busy: boolean; onConfirm: (id: string) => void; onChange: () => void;
}) {
  const out = part.output;
  const expired = useExpired(out.expires_at);
  const again = out.status === "needs_reconfirmation";
  const done = placed.has(out.confirmation_id);
  const live = !done && out.confirmation_id === pending && !expired;
  return (
    <section className={`ticket ${live || done ? "" : "stale"}`} aria-label="Order summary">
      <h3>{done ? "Your order" : again ? "Big order: confirm once more" : "Your order, ready to place"}</h3>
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
      {done ? (
        <p className="ok">✓ Order placed</p>
      ) : live ? (
        <div className="actions">
          <button type="button" className="button primary" disabled={busy} onClick={() => onConfirm(out.confirmation_id)}>
            {again ? `Yes, place ₹${out.total}` : `Confirm · ₹${out.total}`}
          </button>
          <button type="button" className="button ghost" disabled={busy} onClick={onChange}>Change something</button>
        </div>
      ) : (
        <p className="muted">{expired && out.confirmation_id === pending ? "This summary expired. Review the order again." : "No longer current: the cart or the summary changed."}</p>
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
