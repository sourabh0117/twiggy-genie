import { eq } from "drizzle-orm";
import type { Db } from "../db/types";
import { users } from "../db/schema";
import { AppError } from "./errors";

export type Customer = typeof users.$inferSelect;

async function found(rows: Promise<Customer[]>): Promise<Customer> {
  const [user] = await rows;
  if (!user) throw new AppError("unauthorized", "Unknown user.", "Sign in again.");
  return user;
}

export const getCustomer = (db: Db, userId: string) =>
  found(db.select().from(users).where(eq(users.id, userId)));

/**
 * Locks the user row for the rest of the transaction. Every cart and order write takes this lock
 * first, so one user's writes (and profile edits) happen one at a time and cannot deadlock.
 */
export const lockCustomer = (tx: Db, userId: string) =>
  found(tx.select().from(users).where(eq(users.id, userId)).for("no key update"));
