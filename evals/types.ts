/** What one intent run leaves behind. The judge and the report read only this, so both can be rerun. */
export interface Profile {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number | null;
}

export interface Intent {
  id: number;
  profile: Profile;
  text: string;
  expect: Record<string, unknown>;
}

export interface ToolRecord {
  turn: number;
  tool: string;
  input: Record<string, unknown>;
  ok: boolean;
  output: unknown;
}

export interface ModelCall {
  ms: number;
  inputTokens: number;
  outputTokens: number;
  error?: { status: number | null; name: string; message: string };
}

export interface TurnRecord {
  said: string;
  reply: string;
  /** Text of an error the chat showed, if the turn failed. */
  error: string | null;
  ms: number;
  modelCalls: ModelCall[];
}

export interface DbState {
  address: string;
  userMessages: { turn: number; text: string; at: string }[];
  cart: { dish_id: string; qty: number }[];
  confirmations: { id: string; total: number; isReconfirm: boolean; createdAt: string; usedAt: string | null }[];
  orders: { id: string; confirmationId: string; total: number; address: string; placedAt: string; items: { dish_id: string; qty: number; unit_price: number }[] }[];
}

export interface Evidence {
  intentId: number;
  status: "done" | "not_run";
  notRunReason: string | null;
  turns: TurnRecord[];
  tools: ToolRecord[];
  db: DbState;
}
