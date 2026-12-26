import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/types";
import { apiTokens, sessions, users } from "../db/schema";
import { AppError } from "./errors";
import { address, profileFields, toProfileColumns } from "./profile";
import { hashPassword, hashToken, newToken, verifyPassword } from "./secrets";
import { DIETS } from "./vocab";

export const SESSION_SECONDS = 7 * 24 * 60 * 60;

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const signupInput = z.strictObject({
  email,
  password: z.string().min(8).max(128),
  ...profileFields,
  diet: z.enum(DIETS),
  allergens: profileFields.allergens.default([]),
  address: address.optional(),
});
export const loginInput = z.strictObject({ email, password: z.string().min(1).max(128) });
/** The eval contract. Allergens are required so a missing list is never read as "no allergies". */
export const evalProfileInput = z.object(profileFields);

async function startSession(db: Db, userId: string): Promise<string> {
  const token = newToken();
  await db.insert(sessions).values({
    tokenHash: hashToken(token), userId,
    expiresAt: sql`now() + make_interval(secs => ${SESSION_SECONDS})`,
  });
  return token;
}

export async function signup(db: Db, input: z.infer<typeof signupInput>): Promise<string> {
  const { email, password, ...profile } = input;
  const passwordHash = await hashPassword(password);
  const [user] = await db.insert(users)
    .values({ email, passwordHash, ...toProfileColumns(profile) })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });
  if (!user) throw new AppError("signup_failed", "Could not create the account.", "Check the details, or log in.");
  return startSession(db, user.id);
}

let decoyHash: Promise<string> | undefined;

export async function login(db: Db, input: z.infer<typeof loginInput>): Promise<string> {
  const [user] = await db.select({ id: users.id, passwordHash: users.passwordHash })
    .from(users).where(eq(users.email, input.email));
  // Unknown emails still pay for one scrypt, so timing does not reveal which emails exist.
  decoyHash ??= hashPassword(newToken());
  const ok = await verifyPassword(input.password, user?.passwordHash ?? (await decoyHash));
  if (!user || !ok) throw new AppError("invalid_credentials", "Wrong email or password.", "Check both and try again, or sign up.");
  return startSession(db, user.id);
}

export async function logout(db: Db, sessionToken: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(sessionToken)));
}

export async function userIdForSession(db: Db, token: string): Promise<string | null> {
  const [row] = await db.select({ userId: sessions.userId }).from(sessions)
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, sql`now()`)));
  return row?.userId ?? null;
}

export async function userIdForApiToken(db: Db, token: string): Promise<string | null> {
  const [row] = await db.select({ userId: apiTokens.userId }).from(apiTokens)
    .where(eq(apiTokens.tokenHash, hashToken(token)));
  return row?.userId ?? null;
}

export async function createApiToken(db: Db, userId: string): Promise<string> {
  const token = newToken();
  await db.insert(apiTokens).values({ tokenHash: hashToken(token), userId });
  return token;
}

export async function revokeApiToken(db: Db, token: string): Promise<void> {
  await db.delete(apiTokens).where(eq(apiTokens.tokenHash, hashToken(token)));
}

export async function revokeApiTokens(db: Db, userId: string): Promise<void> {
  await db.delete(apiTokens).where(eq(apiTokens.userId, userId));
}

/** Always a new user, with no email or password. */
export async function createEvalUser(db: Db, input: z.infer<typeof evalProfileInput>): Promise<string> {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values(toProfileColumns(input)).returning({ id: users.id });
    return createApiToken(tx as unknown as Db, user!.id);
  });
}

export const demoInput = z.strictObject(profileFields);

/** A throwaway account for the web app: a new user with a session and no email or password. */
export async function createDemoUser(db: Db, input: z.infer<typeof demoInput>): Promise<string> {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values(toProfileColumns(input)).returning({ id: users.id });
    return startSession(tx as unknown as Db, user!.id);
  });
}
