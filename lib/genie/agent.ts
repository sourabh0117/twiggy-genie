/** One chat turn: store the message, run the model with the MCP tools, gate place_order. */
import {
  createUIMessageStream, dynamicTool, isStepCount, jsonSchema, streamText, toUIMessageStream,
  type LanguageModel, type ModelMessage, type ToolSet, type UIMessageChunk, type UIMessageStreamWriter,
} from "ai";
import type { Db } from "../db/types";
import { readCart, viewCart } from "../domain/cart";
import { cuisinesFor } from "../domain/catalog";
import { getCustomer, type Customer } from "../domain/customer";
import { AppError } from "../domain/errors";
import { dishesWithAllergens } from "../domain/extra-allergens";
import { hit, release } from "../domain/rate-limit";
import { readAllergies } from "./allergy";
import { mayPlaceOrder, pendingConfirmation, type Entry } from "./gate";
import { replyLanguage } from "./language";
import { openToolSession, type FetchLike, type ToolSession } from "./mcp-client";
import { systemPrompt } from "./prompt";
import { append, loadHistory } from "./store";

export const MAX_MESSAGE_LENGTH = 500;
const MAX_STEPS = 8;
const MAX_OUTPUT_TOKENS = 1024;
/** How many earlier turns the model sees; tool results older than the last two are trimmed. */
const HISTORY_TURNS = 10;
/** Model time per message. It must stay below the route's maxDuration, which stays below the lock. */
const turnTimeoutMs = () => Number(process.env.GENIE_TURN_TIMEOUT_MS) || 60_000;
export const LOCK_SECONDS = 90;
/** Above this many model calls a day, the public app stops calling the model. */
const dailyModelCalls = () => Number(process.env.GENIE_DAILY_MODEL_CALLS) || 400;

export type TurnInput = { message: string } | { confirm: string };

export interface TurnOptions {
  db: Db;
  userId: string;
  /** Must already be checked as this user's chat. */
  chatId: string;
  input: TurnInput;
  model: () => LanguageModel;
  fetcher?: FetchLike;
}

const busy = () => new AppError("rate_limited", "Genie is still working on your last message.", "Wait a moment and send it again.");

/** What needs no model, said whenever the model cannot be used. */
const STILL_WORKS = "Your cart is safe, and the Add, quantity, Review order and Confirm buttons still work.";

export function friendlyError(err: unknown): string {
  if (err instanceof AppError) return `${err.message} ${err.hint} Check your cart before trying again.`;
  type Provider = { statusCode?: number; responseBody?: string };
  // After a retry the provider's answer is on lastError.
  const last = ((err as { lastError?: Provider } | undefined)?.lastError ?? err) as Provider | undefined;
  console.error("genie error:", err instanceof Error ? err.name : typeof err, last?.statusCode ?? "");
  if (last?.statusCode === 429) {
    const wait = /PerDay/i.test(last.responseBody ?? "")
      ? "Genie's free AI quota for today is used up, so chat replies are paused until it resets (midnight US Pacific time)."
      : "Genie's AI model is busy. Please try again in a minute.";
    return `${wait} ${STILL_WORKS}`;
  }
  return "Genie could not finish that reply. Your cart is safe. Check it, then try again.";
}

function modelHistory(history: Entry[], turn: number): ModelMessage[] {
  // The window counts messages the user typed, so button taps do not push the conversation out of it.
  const typed = history.flatMap((e) => (e.kind === "user" && !e.button ? [e.turn] : []));
  const from = typed.at(-HISTORY_TURNS) ?? 0;
  return history.flatMap((e): ModelMessage[] => {
    if (e.turn < from) return [];
    if (e.kind === "user") return [{ role: "user", content: e.text }];
    if (e.kind !== "model") return [];
    const messages = e.messages as ModelMessage[];
    if (e.turn >= turn - 2) return messages;
    return messages.map((m) => m.role !== "tool" ? m : {
      ...m,
      content: m.content.map((part) => part.type !== "tool-result" ? part
        : { ...part, output: { type: "text" as const, value: "Older result removed. Call the tool again if needed." } }),
    });
  });
}

export const languageOf = (history: Entry[]) =>
  replyLanguage(history.flatMap((e) => (e.kind === "user" && !e.confirm && !e.button ? [e.text] : [])));

/** What the buttons changed since the model last spoke, so that "it" and "that" still resolve. */
function buttonNote(history: Entry[]): string | null {
  // Review order writes a reply of its own with no model, so its turns do not count as the model speaking.
  const tapTurns = new Set(history.flatMap((e) => (e.kind === "user" && e.button ? [e.turn] : [])));
  const since = history.slice(history.findLastIndex((e) => e.kind === "model" && !tapTurns.has(e.turn)) + 1);
  const taps = since.flatMap((e) => {
    if (e.kind !== "tool" || e.via !== "button" || e.tool !== "add_to_cart") return [];
    const { dish_id, quantity, name } = e.input as { dish_id: string; quantity: number; name: string };
    return [quantity === 0 ? `removed ${name} (${dish_id})` : `set ${name} (${dish_id}) to ${quantity}`];
  });
  return taps.length === 0 ? null
    : `Since your last reply the user changed the cart with buttons: ${taps.slice(-5).join("; ")}. The last one is what "it" or "that" now means. A preview shown before these changes no longer counts.`;
}

/** What this user has said about allergies in this chat. */
export const chatAllergies = (history: Entry[], onProfile: boolean) =>
  // A button or Confirm press is not something the user said, but it does mean another step was taken.
  readAllergies(history.flatMap((e) => (e.kind === "user" ? [e.button || e.confirm ? "" : e.text] : [])), onProfile);

const hasAllergies = (user: Customer) => user.allergens.length + user.unknownAllergens.length > 0;

/** Holds chat-stated allergies against whatever a call would put in the cart or order. */
export async function allergyProblem({ db, userId }: Pick<TurnOptions, "db" | "userId">, history: Entry[], tool: string, args: Record<string, unknown>) {
  let ids: string[];
  if (tool === "add_to_cart" && args.quantity !== 0) ids = [String(args.dish_id)];
  else if (tool === "preview_order" || tool === "place_order") ids = (await readCart(db, userId)).lines.map((l) => l.dish.id);
  else return null;
  const said = chatAllergies(history, hasAllergies(await getCustomer(db, userId)));
  if (said.unclear) {
    return { ok: false, output: { error: {
      code: "allergy_unclear",
      message: "The user mentioned an allergy that could not be read.",
      hint: "Nothing was added or ordered. Ask which food they are allergic to, or whether they have none.",
    } } };
  }
  const unsafe = await dishesWithAllergens(db, ids, said);
  if (unsafe.length === 0) return null;
  return { ok: false, output: { error: {
    code: "allergy_in_chat",
    message: `The user said in this chat that they are allergic. Not safe: ${unsafe.map((u) => `${u.dish_id} ${u.name}: ${u.reason}`).join(". ")}.`,
    hint: 'Choose a dish without it, or remove it with add_to_cart (mode "set", quantity 0). If the user says that allergy was misread, they can start a New chat.',
  } } };
}

/** The only path from Genie to a tool: calls run one at a time, are recorded, and place_order is gated. */
function guardedCaller(opts: TurnOptions, session: ToolSession, history: Entry[], turn: number) {
  const { db, chatId } = opts;
  let queue: Promise<unknown> = Promise.resolve();
  let placeSent = false;
  const gated = async (tool: string, args: Record<string, unknown>) => {
    const allergy = await allergyProblem(opts, history, tool, args);
    if (allergy) return allergy;
    if (tool === "place_order") {
      const verdict = placeSent
        ? { allow: false as const, reason: "An order was already attempted for this message." }
        : mayPlaceOrder(history, String(args.confirmation_id), turn);
      if (!verdict.allow) {
        return { ok: false, output: { error: {
          code: "not_confirmed", message: verdict.reason,
          hint: "No order was placed. Show the current summary (preview_order if needed) and ask the user to confirm.",
        } } };
      }
      placeSent = true;
    }
    return session.call(tool, args);
  };
  const call = (tool: string, args: Record<string, unknown>) => {
    const run = queue.then(async () => {
      // Refusals are recorded too, so the trace and the history show them.
      const result = await gated(tool, args);
      const entry: Entry = { kind: "tool", turn, tool, input: args, ...result };
      await append(db, chatId, entry);
      history.push(entry);
      return result;
    });
    queue = run.catch(() => {});
    return run;
  };
  /** Resolves when no tool call is running: a timed out turn can leave one behind. */
  return Object.assign(call, { idle: () => queue });
}

function say(writer: UIMessageStreamWriter, text: string) {
  const id = crypto.randomUUID();
  writer.write({ type: "text-start", id });
  writer.write({ type: "text-delta", id, delta: text });
  writer.write({ type: "text-end", id });
}

/**
 * The Confirm button. No model is involved: the same gate, then place_order. It is the safest path
 * and it still works when the model is rate limited.
 */
async function confirmByButton(
  opts: TurnOptions, writer: UIMessageStreamWriter, call: ReturnType<typeof guardedCaller>, history: Entry[], turn: number, id: string,
) {
  const result = await call("place_order", { confirmation_id: id });
  const toolCallId = crypto.randomUUID();
  writer.write({ type: "tool-input-available", toolCallId, toolName: "place_order", input: { confirmation_id: id }, dynamic: true });
  writer.write({ type: "tool-output-available", toolCallId, output: result.output, dynamic: true });

  const out = result.output as {
    status?: string; total?: number; order?: { order_id: string; total: number };
    error?: { message: string; hint: string };
  };
  const hinglish = languageOf(history) === "Hinglish";
  const text = out.status === "placed"
    ? hinglish ? `Order ho gaya! ₹${out.order!.total}. Neeche status dekh sakte ho.` : `Order placed! ₹${out.order!.total}. You can follow it below.`
    : out.status === "needs_reconfirmation"
      ? hinglish ? `Abhi order nahi hua. ₹${out.total} bada order hai, ek baar aur confirm karo.` : `No order yet. ₹${out.total} is a large order, so please confirm that amount once more.`
      : hinglish ? `Order place nahi ho paya: ${out.error?.message}` : `I could not place the order: ${out.error?.message}`;
  say(writer, text);
  const note = out.status === "placed" ? `${text} (order_id ${out.order!.order_id})`
    : out.status === "needs_reconfirmation" ? `${text} (new confirmation_id ${(result.output as { confirmation_id: string }).confirmation_id})`
    : `${text} ${out.error?.hint ?? ""}`;
  await append(opts.db, opts.chatId, { kind: "model", turn, messages: [{ role: "assistant", content: note }], shown: text });
}

async function modelTurn(
  opts: TurnOptions, writer: UIMessageStreamWriter, session: ToolSession,
  call: ReturnType<typeof guardedCaller>, history: Entry[], turn: number,
) {
  const { db, userId, chatId } = opts;
  const [user, cart] = await Promise.all([getCustomer(db, userId), viewCart(db, userId)]);
  const said = chatAllergies(history, hasAllergies(user));
  // Chat-stated allergies narrow the cuisines too, as they narrow everything else.
  const cuisines = await cuisinesFor(db, {
    ...user, allergens: [...user.allergens, ...said.allergens], unknownAllergens: [...user.unknownAllergens, ...said.unknown],
  });
  const tools: ToolSet = Object.fromEntries(session.tools.map((t) => [t.name, dynamicTool({
    description: t.description,
    inputSchema: jsonSchema(t.inputSchema),
    execute: async (args) => (await call(t.name, (args ?? {}) as Record<string, unknown>)).output,
  })]));

  let soFar: ModelMessage[] = [];
  let failure: unknown;
  const result = streamText({
    model: opts.model(),
    instructions: [
      systemPrompt(user, cart, session.instructions, said, languageOf(history), cuisines),
      buttonNote(history),
    ].filter(Boolean).join("\n\n"),
    abortSignal: AbortSignal.timeout(turnTimeoutMs()),
    messages: modelHistory(history, turn),
    tools,
    stopWhen: isStepCount(MAX_STEPS),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    maxRetries: 1,
    prepareStep: async ({ responseMessages }) => {
      soFar = responseMessages;
      await hit(db, "genie:model-calls", { max: dailyModelCalls(), windowSeconds: 24 * 3600 }).catch((err) => {
        if (!(err instanceof AppError)) throw err;
        throw new AppError("rate_limited", "Genie has reached its chat limit for today.", "Your cart and the order buttons still work; chat again tomorrow.");
      });
      return {};
    },
    onError: ({ error }) => { failure = error; },
    onAbort: () => { failure = new Error("turn timed out"); },
  });
  writer.merge(toUIMessageStream({ stream: result.stream, tools, onError: friendlyError, sendReasoning: false }));

  let messages: ModelMessage[] = soFar;
  try {
    await result.consumeStream();
    if (!failure) messages = await result.responseMessages;
    else messages = soFar;
    if (!failure && !(await result.text).trim() && (await result.finishReason) === "tool-calls") {
      const text = "That took too many steps, so I stopped. Check your cart and tell me what to do next.";
      say(writer, text);
      messages = [...messages, { role: "assistant", content: text }];
    }
  } catch {
    messages = soFar; // The stream already told the user; keep the steps that finished.
  }
  if (failure && (failure as Error).message === "turn timed out") {
    const text = "That took too long, so I stopped. Check your cart and your latest order before trying again.";
    say(writer, text);
    messages = [...messages, { role: "assistant", content: text }];
  }
  if (messages.length > 0) await append(db, chatId, { kind: "model", turn, messages });
}

/** Asked by the server itself, so it cannot be skipped and no order step shares its turn. */
function avoidQuestion(foods: string[], hinglish: boolean) {
  const list = foods.join(hinglish ? " aur " : " and ");
  return hinglish
    ? `Aapne ${list} mana kiya. Ye allergy hai, ya bas avoid karna hai?`
    : `You said no ${list}. Is that an allergy, or would you just rather avoid it?`;
}

/** Takes the user's run lock and stores their message before anything else can happen. */
export async function runTurn(opts: TurnOptions): Promise<ReadableStream<UIMessageChunk>> {
  const { db, userId, chatId, input } = opts;
  const lock = `genie:run:${userId}`;
  await hit(db, lock, { max: 1, windowSeconds: LOCK_SECONDS }).catch((err) => {
    throw err instanceof AppError && err.code === "rate_limited" ? busy() : err;
  });

  try {
    const history = await loadHistory(db, chatId);
    const turn = history.reduce((max, e) => Math.max(max, e.turn), 0) + 1;
    let entry: Entry;
    if ("confirm" in input) {
      if (pendingConfirmation(history)?.id !== input.confirm) {
        throw new AppError("cart_changed", "That summary is out of date.", "Ask Genie for a fresh summary.");
      }
      entry = { kind: "user", turn, text: "Yes, place the order.", confirm: input.confirm };
    } else {
      entry = { kind: "user", turn, text: input.message };
    }
    await append(db, chatId, entry);
    history.push(entry);

    const ask = "confirm" in input ? undefined : chatAllergies(history, hasAllergies(await getCustomer(db, userId))).ask;
    if (ask) {
      const question = avoidQuestion(ask, languageOf(history) === "Hinglish");
      // The note about taps goes with it, or this reply would hide them from the next one.
      const content = [question, buttonNote(history)].filter(Boolean).join("\n\n");
      await append(db, chatId, { kind: "model", turn, messages: [{ role: "assistant", content }], shown: question });
      await release(db, lock);
      return createUIMessageStream({ execute: ({ writer }) => say(writer, question) });
    }

    return createUIMessageStream({
      onError: friendlyError,
      execute: async ({ writer }) => {
        let session: ToolSession | undefined;
        let call: ReturnType<typeof guardedCaller> | undefined;
        try {
          session = await openToolSession(db, userId, opts.fetcher);
          call = guardedCaller(opts, session, history, turn);
          if ("confirm" in input) await confirmByButton(opts, writer, call, history, turn, input.confirm);
          else await modelTurn(opts, writer, session, call, history, turn);
        } finally {
          // The token and the lock stay until any call still running has finished and been recorded.
          await call?.idle();
          await session?.close().catch(() => console.error("genie: could not close the tool session"));
          await release(db, lock);
        }
      },
    });
  } catch (err) {
    await release(db, lock);
    throw err;
  }
}
