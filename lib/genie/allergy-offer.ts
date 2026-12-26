/** An allergy said in a chat but not saved yet. The server decides what it is; the browser only says "save". */
import type { Db } from "../db/types";
import { getCustomer } from "../domain/customer";
import { addAllergies } from "../domain/profile";
import { chatAllergies } from "./agent";
import { loadHistory } from "./store";

export async function allergyOffer(db: Db, userId: string, chatId: string) {
  const [user, history] = await Promise.all([getCustomer(db, userId), loadHistory(db, chatId)]);
  const said = chatAllergies(history, user.allergens.length + user.unknownAllergens.length > 0);
  const allergens = said.allergens.filter((a) => !user.allergens.includes(a));
  const unknown = said.unknown.filter((u) => !user.unknownAllergens.includes(u));
  return allergens.length + unknown.length > 0 ? { allergens, unknown } : null;
}

export async function saveAllergyOffer(db: Db, userId: string, chatId: string) {
  const offer = await allergyOffer(db, userId, chatId);
  if (offer) await addAllergies(db, userId, offer);
  return offer;
}
