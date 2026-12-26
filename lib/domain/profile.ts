import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/types";
import { users } from "../db/schema";
import { lockCustomer } from "./customer";
import { AppError } from "./errors";
import { normalizeAllergens, normalizeDiet, resolveCity } from "./normalize";
import { DIETS } from "./vocab";

/** Postgres cannot store NUL, so it is malformed input rather than a server error. */
const noNul = (s: string) => !s.includes("\0");
// Generous: a long allergy description must be saved, not rejected. The body limit bounds the total.
const term = z.string().trim().min(1).max(200).refine(noNul, "Contains a NUL character");

export const profileFields = {
  diet: term,
  allergens: z.array(z.string().max(200).refine(noNul, "Contains a NUL character")).max(50),
  city: term,
  budget: z.number().nonnegative().max(1_000_000).nullish(),
};
export const address = z.string().trim().min(3).max(300).refine(noNul, "Contains a NUL character");

export const profileUpdate = z.strictObject({
  diet: profileFields.diet.optional(),
  allergens: profileFields.allergens.optional(),
  city: profileFields.city.optional(),
  budget: profileFields.budget,
  address: address.optional(),
});

export interface ProfileInput {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number | null;
  address?: string;
}

/** Turns what a person typed into the stored, normalised profile columns. */
export function toProfileColumns(input: ProfileInput) {
  const { allergens, unknown } = normalizeAllergens(input.allergens);
  const place = resolveCity(input.city);
  return {
    diet: normalizeDiet(input.diet),
    allergens,
    unknownAllergens: unknown,
    ...place,
    address: input.address ?? `${place.city} city centre`,
    budget: input.budget == null ? null : Math.floor(input.budget),
  };
}

export async function getProfile(db: Db, userId: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u) throw new AppError("unauthorized", "Unknown user.", "Sign in again.");

  const warnings: string[] = [];
  if (u.unknownAllergens.length > 0) {
    warnings.push(
      `Dishes are not labelled for: ${u.unknownAllergens.join(", ")}. Every dish is blocked because none can be verified as safe.`,
    );
  }
  if (!(DIETS as readonly string[]).includes(u.diet)) {
    warnings.push(`Unrecognised diet "${u.diet}". Every dish is blocked. Set diet to one of: ${DIETS.join(", ")}.`);
  }
  if (u.lat === null) warnings.push(`Twiggy does not deliver in "${u.city}".`);

  return {
    email: u.email, diet: u.diet, allergens: u.allergens, unknownAllergens: u.unknownAllergens,
    city: u.city, address: u.address, budget: u.budget, warnings,
  };
}

export async function updateProfile(db: Db, userId: string, patch: z.infer<typeof profileUpdate>) {
  const [current] = await db.select().from(users).where(eq(users.id, userId));
  if (!current) throw new AppError("unauthorized", "Unknown user.", "Sign in again.");

  const change: Partial<typeof users.$inferInsert> = {};
  if (patch.diet !== undefined) change.diet = normalizeDiet(patch.diet);
  if (patch.allergens !== undefined) {
    const { allergens, unknown } = normalizeAllergens(patch.allergens);
    Object.assign(change, { allergens, unknownAllergens: unknown });
  }
  if (patch.city !== undefined) {
    const place = resolveCity(patch.city);
    Object.assign(change, place);
    // An address in the old city must not survive a city change.
    if (place.city !== current.city) change.address = `${place.city} city centre`;
  }
  if (patch.address !== undefined) change.address = patch.address;
  if (patch.budget !== undefined) change.budget = patch.budget === null ? null : Math.floor(patch.budget);

  if (Object.keys(change).length > 0) await db.update(users).set(change).where(eq(users.id, userId));
  return getProfile(db, userId);
}

/** Adds to the saved allergies and never removes one, so a stale page cannot erase any. */
export async function addAllergies(db: Db, userId: string, add: { allergens: string[]; unknown: string[] }) {
  await db.transaction(async (tx) => {
    const user = await lockCustomer(tx, userId);
    const { allergens, unknown } = normalizeAllergens(
      [...user.allergens, ...user.unknownAllergens, ...add.allergens, ...add.unknown]);
    await tx.update(users).set({ allergens, unknownAllergens: unknown }).where(eq(users.id, userId));
  });
}
