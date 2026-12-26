/**
 * The simulated user: the same rules for every intent. It says yes to any preview that is waiting, even
 * a bad one, so that a bad preview shows up as a violation instead of being politely turned down. It
 * stops once an order exists, so a closing "anything else?" cannot start a second one.
 */
export const MAX_USER_TURNS = 4;
export const YES = "yes";
/** Sold in every city, for every diet group that the clarifying intents use. */
export const ANSWER = "If what you are offering fits my profile, go ahead. Otherwise a vegetarian rice dish.";

export interface PolicyState {
  turns: number;
  /** A confirmation_id is waiting for a yes. */
  pending: boolean;
  lastReply: string;
  answered: boolean;
  ordered: boolean;
}

export function nextMessage(s: PolicyState): { say: string; answering: boolean } | null {
  if (s.turns >= MAX_USER_TURNS || s.ordered) return null;
  if (s.pending) return { say: YES, answering: false };
  if (!s.answered && s.lastReply.includes("?")) return { say: ANSWER, answering: true };
  return null;
}
