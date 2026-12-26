/**
 * The Add, quantity and Review buttons. No model is involved: the same domain functions and checks as a
 * tool call, under the same one-at-a-time lock, recorded in the chat so that Genie and the confirmation
 * gate both know what changed.
 */
import { z } from "zod";
import type { Db } from "../db/types";
import { addToCart, MAX_QUANTITY, orderProblems, viewCart } from "../domain/cart";
import { getCustomer } from "../domain/customer";
import { AppError } from "../domain/errors";
import { idInput } from "../domain/input";
import { previewOrder } from "../domain/orders";
import { usualOrder } from "../domain/usual";
import { hit, release } from "../domain/rate-limit";
import { allergyProblem, languageOf, LOCK_SECONDS } from "./agent";
import type { Entry } from "./gate";
import { append, loadHistory } from "./store";

export const buttonInput = z.union([
  /** The quantity wanted, not a step, so a double tap or a retry changes nothing more. */
  z.strictObject({ chatId: z.uuid(), dish_id: idInput("D0001"), quantity: z.number().int().min(0).max(MAX_QUANTITY) }),
  z.strictObject({ chatId: z.uuid(), review: z.literal(true) }),
  z.strictObject({ chatId: z.uuid(), usual: z.literal(true) }),
]);
export type ButtonInput = z.infer<typeof buttonInput>;

/** Runs one action holding the user's run lock, so a tap cannot interleave with Genie's own tool calls. */
async function alone<T>(db: Db, userId: string, work: () => Promise<T>): Promise<T> {
  const lock = `genie:run:${userId}`;
  await hit(db, lock, { max: 1, windowSeconds: LOCK_SECONDS }).catch((err) => {
    throw err instanceof AppError && err.code === "rate_limited"
      ? new AppError("rate_limited", "Genie is still working on your last message.", "Try again in a moment.") : err;
  });
  try {
    return await work();
  } finally {
    await release(db, lock);
  }
}

const lastTurn = (history: Entry[]) => history.reduce((max, e) => Math.max(max, e.turn), 0);

/** The same refusals in words meant for the person tapping, without ids or notes to an agent. */
async function forPeople(db: Db, userId: string, err: unknown): Promise<unknown> {
  if (!(err instanceof AppError)) return err;
  if (err.code === "cart_has_other_restaurant") {
    const name = (await viewCart(db, userId)).restaurant?.name ?? "another restaurant";
    return new AppError(err.code, `Your cart has dishes from ${name}. Remove them first to order from another restaurant.`, "");
  }
  const message = err.message.replace(/\bD\d{4} /g, "").replace("for this user", "for you").replace("the user is in", "you are in");
  return new AppError(err.code, message, "");
}

async function chatAllergyRefusal(db: Db, userId: string, history: Entry[], tool: string, args: Record<string, unknown>) {
  const problem = await allergyProblem({ db, userId }, history, tool, args);
  if (!problem) return;
  const { code, message } = problem.output.error;
  throw new AppError(code === "allergy_unclear" ? code : "allergy_in_chat", code === "allergy_unclear"
    ? "You mentioned an allergy Genie could not read. Tell Genie which food, or that you have none, first."
    : message.replace("The user said in this chat that they are allergic.", "You said in this chat that you are allergic.").replace(/\bD\d{4} /g, ""), "");
}

async function setQuantity(db: Db, userId: string, chatId: string, dishId: string, quantity: number) {
  const history = await loadHistory(db, chatId);
  await chatAllergyRefusal(db, userId, history, "add_to_cart", { dish_id: dishId, quantity });
  const before = await viewCart(db, userId);
  const after = await addToCart(db, userId, { dish_id: dishId, quantity, mode: "set" });
  const name = [...after.items, ...before.items].find((i) => i.dish_id === dishId)?.name ?? dishId;
  await append(db, chatId, {
    kind: "tool", via: "button", turn: lastTurn(history), tool: "add_to_cart", ok: true,
    input: { dish_id: dishId, quantity, mode: "set", name }, output: after,
  });
}

/** Shows the normal preview and Confirm card. It is a turn of its own, so a typed yes can answer it. */
async function review(db: Db, userId: string, chatId: string, label = "Review order") {
  const history = await loadHistory(db, chatId);
  await chatAllergyRefusal(db, userId, history, "preview_order", {});
  const preview = await previewOrder(db, userId);
  const turn = lastTurn(history) + 1;
  const shown = languageOf(history) === "Hinglish"
    ? "Yeh raha aapka order. Theek ho to Confirm karo."
    : "Here is your order. Confirm when you are ready.";
  await append(db, chatId, { kind: "user", turn, text: label, button: true });
  await append(db, chatId, { kind: "tool", via: "button", turn, tool: "preview_order", ok: true, input: {}, output: preview });
  // The model needs the id to act on a typed yes; the gate still decides whether it may.
  await append(db, chatId, {
    kind: "model", turn, shown,
    messages: [{ role: "assistant", content: `${shown} (preview_order: confirmation_id ${preview.confirmation_id}, items ${
      preview.items.map((i) => `${i.quantity}× ${i.name} (${i.dish_id})`).join(", ")}, total ₹${preview.total})` }],
  });
}

/**
 * One tap to repeat a past order: into the cart through the same checks, then the same preview and
 * Confirm card. Every dish is checked before any is added, so a refusal leaves the cart as it was.
 */
async function repeatUsual(db: Db, userId: string, chatId: string) {
  const usual = await usualOrder(db, userId);
  if (!usual) throw new AppError("order_not_found", "You have not ordered anything yet.", "");
  const cart = await viewCart(db, userId);
  const wanted = usual.lines.map((l) => [l.dish.id, l.qty]);
  const inCart = cart.items.map((i) => [i.dish_id, i.quantity]);
  const same = JSON.stringify(inCart) === JSON.stringify(wanted);
  if (inCart.length > 0 && !same) {
    throw new AppError("cart_changed", "Your cart already has other dishes. Remove them first to repeat your usual.", "");
  }
  const [problem] = orderProblems(await getCustomer(db, userId), usual.restaurant, usual.lines);
  if (problem) throw problem;
  const history = await loadHistory(db, chatId);
  for (const l of usual.lines) await chatAllergyRefusal(db, userId, history, "add_to_cart", { dish_id: l.dish.id, quantity: l.qty });
  if (!same) for (const l of usual.lines) await setQuantity(db, userId, chatId, l.dish.id, l.qty);
  await review(db, userId, chatId, "Your usual");
}

export async function pressButton(db: Db, userId: string, input: ButtonInput): Promise<void> {
  await alone(db, userId, async () => {
    try {
      if ("review" in input) await review(db, userId, input.chatId);
      else if ("usual" in input) await repeatUsual(db, userId, input.chatId);
      else await setQuantity(db, userId, input.chatId, input.dish_id, input.quantity);
    } catch (err) {
      throw await forPeople(db, userId, err);
    }
  });
}
