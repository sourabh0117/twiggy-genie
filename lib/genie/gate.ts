/**
 * The one decision that lets Genie forward place_order. It reads only what this server stored for this
 * chat: nothing the model or the browser says about earlier turns counts.
 */
import { isAffirmative } from "./affirm";

export type Entry =
  /** `button` marks what the app wrote for a tap: it is not something the user typed. */
  | { kind: "user"; turn: number; text: string; confirm?: string; button?: true }
  | { kind: "tool"; turn: number; tool: string; ok: boolean; output: unknown; input?: unknown; via?: "button" }
  /** `shown` is what the user saw, when it differs from what the model is told. */
  | { kind: "model"; turn: number; messages: unknown[]; shown?: string };

/** The confirmation id a stored tool result handed out, if it did. */
export function issuedId(e: Entry): string | null {
  if (e.kind !== "tool" || !e.ok) return null;
  const out = e.output as { status?: string; confirmation_id?: string };
  if (e.tool === "preview_order" || (e.tool === "place_order" && out.status === "needs_reconfirmation")) {
    return out.confirmation_id ?? null;
  }
  return null;
}

const changesOrder = (e: Entry) =>
  e.kind === "tool" && e.ok &&
  (e.tool === "add_to_cart" || (e.tool === "place_order" && (e.output as { status?: string }).status === "placed"));

/** The id still waiting for a yes: the newest one, unless the cart changed or an order was placed since. */
export function pendingConfirmation(history: Entry[]): { id: string; turn: number } | null {
  let pending: { id: string; turn: number } | null = null;
  for (const e of history) {
    const id = issuedId(e);
    if (id) pending = { id, turn: e.turn };
    else if (changesOrder(e)) pending = null;
  }
  return pending;
}

export type Verdict = { allow: true } | { allow: false; reason: string };
const deny = (reason: string): Verdict => ({ allow: false, reason });

/** `history` is in the order it happened and ends with, or after, the user message of `turn`. */
export function mayPlaceOrder(history: Entry[], confirmationId: string, turn: number): Verdict {
  const message = history.find((e) => e.kind === "user" && e.turn === turn);
  if (!message || message.kind !== "user") return deny("There is no user message to approve this.");

  const pending = pendingConfirmation(history);
  if (!pending || pending.id !== confirmationId) {
    return deny("That confirmation_id is not the latest preview shown in this chat for the current cart.");
  }
  if (pending.turn >= turn) {
    return deny("The user has not answered this preview yet. Show it and wait for their next message.");
  }
  // The Confirm button names the preview it was pressed on.
  if (message.confirm !== undefined) {
    return message.confirm === confirmationId ? { allow: true } : deny("The user confirmed a different preview.");
  }
  // A typed yes must answer the preview itself: it is the very next message. A message in between
  // counts even when the reply to it failed, because it may have asked for something else.
  if (pending.turn !== turn - 1) return deny("Other messages followed that preview, so the yes is unclear.");
  return isAffirmative(message.text) ? { allow: true } : deny("The user's latest message does not clearly agree.");
}
