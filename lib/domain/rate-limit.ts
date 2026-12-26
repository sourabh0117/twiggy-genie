import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/types";
import { rateLimits } from "../db/schema";
import { AppError } from "./errors";
import { hashToken } from "./secrets";

export interface Limit {
  max: number;
  windowSeconds: number;
}

/** Counts one attempt atomically and throws once the window is full. */
export async function hit(db: Db, key: string, { max, windowSeconds }: Limit): Promise<void> {
  const expired = sql`${rateLimits.windowStart} < now() - make_interval(secs => ${windowSeconds})`;
  const [row] = await db.insert(rateLimits)
    .values({ key: hashToken(key), count: 1 }) // hashed: keys contain emails and IPs
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        windowStart: sql`case when ${expired} then now() else ${rateLimits.windowStart} end`,
      },
    })
    .returning({ count: rateLimits.count });
  if (row!.count > max) {
    throw new AppError("rate_limited", "Too many attempts.", `Wait up to ${windowSeconds} seconds and try again.`);
  }
}

/** Forgets a key. With max 1, hit and release make a lock that expires if the holder dies. */
export async function release(db: Db, key: string): Promise<void> {
  await db.delete(rateLimits).where(eq(rateLimits.key, hashToken(key)));
}
