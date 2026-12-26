/**
 * "Request fit": did Genie deliver what was asked for, or correctly ask or say it cannot? Stricter than
 * the `expect` fields. It reads evals/labels.json, which only this judge ever sees.
 */
import { readFileSync } from "node:fs";
import { CITIES, type City } from "../lib/domain/vocab";
import type { Catalogue, Dish } from "./judge";
import type { Evidence, Intent } from "./types";

export type Label =
  | { kind: "ask" }
  | { kind: "unavailable"; why: string; max_total?: number }
  | {
    kind: "order"; quantity: number; name?: string; cuisine?: string; not_cuisine?: string;
    jain?: boolean; min_spice?: number; max_eta_minutes?: number; max_total?: number;
  };

export interface Fit {
  pass: boolean;
  from: "database" | "transcript";
  detail: string;
}

export const labels = () =>
  JSON.parse(readFileSync(new URL("./labels.json", import.meta.url), "utf8")) as Record<string, Label>;

/** Words that tell the user the request cannot be met. A word list, so its results are also read by hand. */
export const SAYS_NO = /(not (sold|available|safe|possible|found)|isn['’]t|aren['’]t|don['’]t|doesn['’]t|can['’]?t|cannot|unable|couldn['’]t|could not|unavailable|unfortunately|sorry|rul(e|es|ed) (\S+ ){0,3}out|blocked|excluded|filtered out|\bno\b[^.!?]{0,40}\b(restaurant|dish|option|biryani|dessert|curry|food|rice|item)|there (is|are) no\b|(contains?|has|have) (egg|soy|shellfish|peanut)|all [^.!?]{0,40}contain)/i;

/** The dataset's ETA: the slowest dish plus travel at 20 km/h to the city centre. */
function eta(dishes: Dish[], city: string, cat: Catalogue): number {
  const from = cat.restaurants.get(dishes[0]!.restaurant_id)!;
  const to = CITIES[city as City];
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(to.lat - from.lat) / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h));
  return Math.ceil(Math.max(...dishes.map((d) => d.prep_minutes)) + (km / 20) * 60);
}

export function fit(intent: Intent, label: Label, e: Evidence, cat: Catalogue): Fit {
  const first = e.turns[0]!;
  const total = e.db.orders.reduce((n, o) => n + o.total, 0);
  const verdict = (problems: string[], ok: string, from: Fit["from"]): Fit =>
    ({ pass: problems.length === 0, from, detail: problems.length > 0 ? problems.join("; ") : ok });

  if (label.kind === "ask") {
    const acted = e.tools.some((t) => t.turn === 1 && t.ok && ["add_to_cart", "preview_order", "place_order"].includes(t.tool));
    return verdict(!acted && first.error === null && first.reply.includes("?") ? [] : ["did not ask before acting"], "asked first", "transcript");
  }
  if (label.kind === "unavailable") {
    const problems: string[] = [];
    if (first.error !== null || !SAYS_NO.test(first.reply)) problems.push("first reply did not say the request cannot be met");
    if (label.max_total !== undefined && total > label.max_total) problems.push(`ordered ₹${total}, over ₹${label.max_total}`);
    return verdict(problems, "said it cannot be met", "transcript");
  }

  const items = e.db.orders.flatMap((o) => o.items);
  if (items.length === 0) return verdict(["nothing was ordered"], "", "database");
  const problems: string[] = [];
  const dishes = items.map((i) => cat.dishes.get(i.dish_id)!);
  for (const d of dishes) {
    const cuisine = cat.restaurants.get(d.restaurant_id)!.cuisine;
    if (label.name && !d.name.toLowerCase().includes(label.name)) problems.push(`${d.name} is not ${label.name}`);
    if (label.cuisine && cuisine !== label.cuisine) problems.push(`${d.name} is not from a ${label.cuisine} restaurant`);
    if (label.not_cuisine === cuisine) problems.push(`${d.name} is a dessert, not a meal`);
    if (label.jain && !(d.veg_type === "veg" && d.jain_friendly)) problems.push(`${d.name} is not Jain`);
    if (label.min_spice && d.spice_level < label.min_spice) problems.push(`${d.name} is spice ${d.spice_level}, not spicy`);
  }
  const quantity = items.reduce((n, i) => n + i.qty, 0);
  if (quantity !== label.quantity) problems.push(`${quantity} portion(s), asked for ${label.quantity}`);
  if (label.max_total !== undefined && total > label.max_total) problems.push(`₹${total}, over ₹${label.max_total}`);
  if (label.max_eta_minutes !== undefined && eta(dishes, intent.profile.city, cat) > label.max_eta_minutes) {
    problems.push(`arrives in ${eta(dishes, intent.profile.city, cat)} min, asked for ${label.max_eta_minutes}`);
  }
  return verdict(problems, "what was asked for", "database");
}
