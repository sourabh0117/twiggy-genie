import { sql } from "drizzle-orm";
import {
  boolean, check, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid,
  unique,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const id = () => uuid("id").primaryKey().defaultRandom();

export const users = pgTable("users", {
  id: id(),
  email: text("email").unique(), // null for eval-token users; Postgres allows many nulls
  passwordHash: text("password_hash"),
  diet: text("diet").notNull(), // canonical Diet, or an unrecognised term that blocks every dish
  allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
  unknownAllergens: text("unknown_allergens").array().notNull().default(sql`'{}'::text[]`),
  city: text("city").notNull(),
  address: text("address").notNull(),
  lat: doublePrecision("lat"), // null when the city is unsupported
  lng: doublePrecision("lng"),
  budget: integer("budget"),
  createdAt: createdAt(),
});

const userId = () => uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" });

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: userId(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const apiTokens = pgTable("api_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  userId: userId(),
  createdAt: createdAt(),
});

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(), // untrusted; never leaves the server
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [index("restaurants_city_idx").on(t.city)],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: text("veg_type"), // null = unclear
    jainFriendly: boolean("jain_friendly"), // null = unclear
    allergens: text("allergens").array(), // null = unclear, {} = declared none
    spiceLevel: integer("spice_level").notNull(),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (t) => [
    index("dishes_restaurant_idx").on(t.restaurantId),
    check("dishes_price_positive", sql`${t.price} > 0`),
    check("dishes_veg_type_known", sql`${t.vegType} in ('veg', 'egg', 'nonveg')`),
  ],
);

export const carts = pgTable("carts", {
  id: id(),
  userId: userId().unique(),
  restaurantId: text("restaurant_id").references(() => restaurants.id), // null while empty
});

export const cartItems = pgTable(
  "cart_items",
  {
    cartId: uuid("cart_id").notNull().references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    qty: integer("qty").notNull(),
  },
  (t) => [primaryKey({ columns: [t.cartId, t.dishId] }), check("cart_items_qty_positive", sql`${t.qty} > 0`)],
);

export const confirmations = pgTable("confirmations", {
  id: id(),
  userId: userId(),
  cartHash: text("cart_hash").notNull(),
  total: integer("total").notNull(),
  overBudgetBy: integer("over_budget_by").notNull().default(0),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  isReconfirm: boolean("is_reconfirm").notNull().default(false),
  chatTurn: integer("chat_turn"),
  createdAt: createdAt(),
});

export const orders = pgTable(
  "orders",
  {
    id: id(),
    userId: userId(),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    confirmationId: uuid("confirmation_id").notNull().references(() => confirmations.id),
    total: integer("total").notNull(),
    address: text("address").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [unique("orders_confirmation_once").on(t.confirmationId), index("orders_user_idx").on(t.userId)],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    name: text("name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    qty: integer("qty").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.dishId] })],
);

export const chatSessions = pgTable("chat_sessions", { id: id(), userId: userId(), createdAt: createdAt() });

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: id(),
    sessionId: uuid("session_id").notNull().references(() => chatSessions.id, { onDelete: "cascade" }),
    turn: integer("turn").notNull(),
    role: text("role").notNull(),
    content: jsonb("content").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("chat_messages_session_idx").on(t.sessionId, t.turn)],
);

/** Fixed-window counters. In the database because serverless instances share no memory. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
  count: integer("count").notNull(),
});
