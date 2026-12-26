/**
 * What each tool returns. The published JSON schema forbids extra properties and clients check it,
 * so these must list every field the domain produces.
 */
import { z } from "zod";

const int = z.number().int();
const text = z.string();
const nullableText = z.string().nullable();

const restaurantHeader = { restaurant_id: text, name: text, cuisine: text, rating: z.number() };

const dish = z.object({
  dish_id: text,
  name: text,
  price: int.describe("Rupees, for one"),
  spice_level: int.describe("0 (none) to 5"),
  rating: z.number(),
  veg_type: nullableText.describe("veg, egg or nonveg; null when unclear"),
  jain_friendly: z.boolean().nullable(),
  allergens: z.array(text).nullable().describe("As labelled by the restaurant; [] means none declared, null means unclear"),
  eta_minutes: int.nullable().describe("Preparation plus travel; null when it cannot be delivered to the user"),
});

export const searchOutput = z.object({
  restaurants: z.array(z.object({
    ...restaurantHeader,
    is_open: z.boolean(),
    matching_dishes: int,
    dishes: z.array(dish.extend({
      matched_by: z.enum(["dish", "restaurant"]).describe("restaurant: only the restaurant matched the query words, a looser match"),
    })),
  })),
  closed_restaurants: z.array(z.object({ ...restaurantHeader, is_open: z.boolean(), message: text, matching_dishes: int })),
  total_restaurants: int,
  total_dishes: int,
  truncated: z.boolean(),
  query_read_as: nullableText.describe("How words in the query were turned into filters"),
  match_note: nullableText.describe("Set when results are looser than what was asked; tell the user"),
  budget: int.nullable().describe("The user's budget for the whole order; null if none"),
  note: text,
  no_match: z.object({
    reason: z.enum(["no_delivery", "not_sold", "blocked_for_user", "closed", "filtered"])
      .describe("The true cause. Tell the user this one and no other"),
    message: text,
    removed_by: z.array(z.object({ filter: text, dishes_without_it: int })),
  }).nullable(),
});

export const menuOutput = z.object({
  ...restaurantHeader,
  city: text,
  open_hours: text,
  is_open: z.boolean(),
  orderable: z.boolean(),
  problems: z.array(text),
  budget: int.nullable().describe("The user's budget for the whole order; null if none"),
  dishes: z.array(dish),
  hidden_for_you: z.object({ count: int, reasons: z.array(text) }),
  note: text,
});

const restaurantRef = z.object({ restaurant_id: text, name: text, is_open: z.boolean() });
const line = { dish_id: text, name: text, unit_price: int, quantity: int };

export const cartOutput = z.object({
  warning: nullableText.describe("Set when the cart cannot be delivered to the user"),
  restaurant: restaurantRef.nullable(),
  items: z.array(z.object({ ...line, line_total: int, blocked: z.array(text) })),
  total: int,
  budget: int.nullable(),
  over_budget: z.boolean(),
  over_budget_by: int,
  needs_reconfirmation_above: int,
  eta_minutes: int.nullable(),
  can_checkout: z.boolean(),
  problems: z.array(z.object({ code: text, message: text, hint: text })),
  note: text,
});

export const previewOutput = z.object({
  confirmation_id: text,
  expires_at: text,
  restaurant: restaurantRef,
  items: z.array(z.object({ ...line, line_total: int })),
  total: int,
  address: text,
  eta_minutes: int,
  budget: int.nullable(),
  over_budget: z.boolean(),
  over_budget_by: int,
  requires_reconfirmation: z.boolean(),
  next_step: text,
  note: text,
});

export const orderOutput = z.object({
  order_id: text,
  status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  restaurant_id: text,
  restaurant_name: text,
  items: z.array(z.object(line)),
  total: int,
  address: text,
  eta_minutes: int,
  placed_at: text,
  cancelled_at: nullableText,
  cancellable: z.boolean(),
  next_status_in_seconds: int.nullable(),
});

/** One flat object: a union at the root is not portable across clients. */
export const placeOutput = z.object({
  status: z.enum(["placed", "needs_reconfirmation"]),
  order: orderOutput.optional().describe("Present when status is placed"),
  confirmation_id: text.optional().describe("Present when status is needs_reconfirmation: a new id, only after the user agrees again"),
  expires_at: text.optional(),
  total: int.optional(),
  over_budget_by: int.optional(),
  next_step: text.optional(),
});
