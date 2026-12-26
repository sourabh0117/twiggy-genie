/**
 * What may reach the database. An id that does not have the right shape is answered exactly like an
 * unknown one, so no caller-supplied string can make a query fail.
 */
import { z } from "zod";

export const isDishId = (id: string) => /^D\d{4}$/.test(id);
export const isRestaurantId = (id: string) => /^R\d{3}$/.test(id);
/** Confirmation and order ids. */
export const isUuid = (id: string) => z.guid().safeParse(id).success;

/** Any string: the shape is checked in the domain, which answers "not found". */
export const idInput = (example: string) => z.string().trim().describe(`As returned by Twiggy, for example ${example}`);

/** Free text with control characters turned into spaces. */
export const textInput = (max: number) =>
  z.string().max(max).transform((s) => s.replace(/\p{Cc}+/gu, " ").trim());
