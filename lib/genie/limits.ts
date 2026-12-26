/** The site is public and the model key is the owner's, so messages and demo accounts are capped. */
import type { Db } from "../db/types";
import { AppError } from "../domain/errors";
import { hit, type Limit } from "../domain/rate-limit";

async function capped(db: Db, key: string, limit: Limit, message: string, hint: string) {
  await hit(db, key, limit).catch((err) => {
    throw err instanceof AppError && err.code === "rate_limited" ? new AppError("rate_limited", message, hint) : err;
  });
}

const HOUR = 3600;
const DAY = 24 * HOUR;

export async function limitMessages(db: Db, userId: string, ip: string) {
  const slow = "You are sending messages very quickly.";
  await capped(db, `genie:msg:${userId}`, { max: 15, windowSeconds: 600 }, slow, "Wait a few minutes. Your cart is safe.");
  await capped(db, `genie:msg-day:${userId}`, { max: 60, windowSeconds: DAY }, "You have reached today's message limit.", "Come back tomorrow.");
  await capped(db, `genie:msg-ip:${ip}`, { max: 60, windowSeconds: HOUR }, slow, "Wait a while. Your cart is safe.");
  await capped(db, `genie:msg-ip-day:${ip}`, { max: 150, windowSeconds: DAY }, "This network has reached today's message limit.", "Come back tomorrow.");
}

/** Buttons call no model, so they have their own, wider limit: tapping + must not use up chat messages. */
export async function limitButtons(db: Db, userId: string, ip: string) {
  const slow = "That is a lot of taps.";
  await capped(db, `genie:tap:${userId}`, { max: 120, windowSeconds: 600 }, slow, "Wait a few minutes. Your cart is safe.");
  await capped(db, `genie:tap-ip:${ip}`, { max: 600, windowSeconds: HOUR }, slow, "Wait a while. Your cart is safe.");
}

export async function limitDemoUsers(db: Db, ip: string) {
  await capped(db, `demo:${ip}`, { max: 40, windowSeconds: HOUR }, "Too many demo accounts from this network.", "Try again in an hour, or sign up.");
}
