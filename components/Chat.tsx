"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState, type FormEvent, useMemo } from "react";
import { pendingConfirmation, type Entry } from "@/lib/genie/gate";
import { api, errorText } from "@/lib/ui/api";
import { AllergyOffer } from "./AllergyOffer";
import { CartPanel } from "./CartPanel";
import { Usual } from "./Usual";
import { useLatestOrder } from "./OrderTimeline";
import { Suggestions } from "./Suggestions";
import { Voice } from "./Voice";
import { ConfirmTicket, DishCards, OrderCard, Trace, type ToolPart } from "./ToolParts";
import { useCart } from "./useCart";

const SUGGESTIONS = ["Something spicy under ₹300", "Kuch meetha mangwa do", "A light dinner in 30 minutes", "Paneer for two"];

const toolsOf = (m: UIMessage) => m.parts.filter((p) => p.type === "dynamic-tool") as unknown as ToolPart[];

/** Which summary is still open, by the same rule the server applies. The server has the last word. */
function pendingIn(messages: UIMessage[]) {
  const entries: Entry[] = messages.flatMap((m, turn) => toolsOf(m).flatMap((p): Entry[] =>
    p.output === undefined ? [] : [{ kind: "tool", turn, tool: p.toolName, ok: !p.output?.error, output: p.output }]));
  return pendingConfirmation(entries)?.id ?? null;
}

const transport = new DefaultChatTransport({
  api: "/api/chat",
  // Only the new message goes up. The server keeps the history, so the browser cannot rewrite it.
  prepareSendMessagesRequest({ messages, body }) {
    const text = messages.at(-1)?.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("") ?? "";
    return { body: body?.confirm ? { chatId: body.chatId, confirm: body.confirm } : { chatId: body?.chatId, message: text } };
  },
});

function Conversation({ chatId, initial, onNewChat }: { chatId: string; initial: UIMessage[]; onNewChat: () => void }) {
  const { messages, setMessages, sendMessage, status, error, clearError } = useChat({ id: chatId, messages: initial, transport });
  const [tapping, setTapping] = useState(false);
  const [refused, setRefused] = useState("");
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const streaming = status === "submitted" || status === "streaming";
  const busy = streaming || tapping;
  const pending = pendingIn(messages);
  const last = messages.at(-1);
  // Which summaries became orders, so their cards can say so after a reload too.
  const placedIds = new Set(messages.flatMap(toolsOf).flatMap((p) =>
    p.toolName === "place_order" && p.output?.status === "placed" ? [(p.input as { confirmation_id: string }).confirmation_id] : []));
  // Changes whenever a tool returns or a turn ends, so the panels read the server again.
  const version = `${messages.flatMap(toolsOf).filter((p) => p.output !== undefined).length}:${status}`;

  const cartState = useCart(version);
  const inCart = new Map(cartState.cart?.items.map((i) => [i.dish_id, i.quantity]));

  /** A tap: no model. The server answers with the chat as it now stands, or says why not. */
  async function press(action: { dish_id: string; quantity: number } | { review: true } | { usual: true }) {
    if (busy) return;
    setTapping(true);
    setRefused("");
    clearError();
    try {
      const next = await api<{ messages: UIMessage[] }>("/api/chat/button", "POST", { chatId, ...action });
      setMessages(next.messages);
    } catch (err) {
      setRefused((err as Error).message.trim());
      cartState.retry();
    } finally {
      setTapping(false);
    }
  }
  const onSet = (dish_id: string, quantity: number) => void press({ dish_id, quantity });

  // Only a finished reply is read aloud.
  const replyText = !streaming && last?.role === "assistant" ? last.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(" ").trim() : "";
  const reply = useMemo(() => (replyText ? { id: `${last!.id}:${replyText}`, text: replyText } : null), [last?.id, replyText]);
  // While an order is on its way the screen belongs to following it.
  const latest = useLatestOrder(version).order;
  const orderActive = latest !== null && !["DELIVERED", "CANCELLED"].includes(latest.status);
  const toEnd = useCallback(() => end.current?.scrollIntoView({ block: "end" }), []);
  const lastShown = messages.findLast((m) => !(m.metadata as { tap?: true } | undefined)?.tap)?.id;
  // A tap on a card must not throw the reader to the bottom of the chat; a new reply should.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [lastShown, status, refused]);

  function send(message: string, confirm?: string) {
    if (busy || !message.trim()) return;
    clearError();
    setRefused("");
    void sendMessage({ text: message.trim() }, { body: { chatId, confirm } });
    setText("");
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    send(text);
  }

  return (
    <div className="chat-layout">
      <main className="chat">
        <div className="log" role="log" aria-live="polite" aria-busy={busy}>
          {messages.every((m) => (m.metadata as { tap?: true } | undefined)?.tap) && (
            <div className="empty">
              <h1>What are you hungry for?</h1>
              <p className="muted">Say what you want in English or Hinglish. Genie finds it and shows the total, and nothing is ordered until you say yes.</p>
              <div className="chips">
                {SUGGESTIONS.map((s) => <button key={s} type="button" className="chip" onClick={() => send(s)}>{s}</button>)}
              </div>
              <Suggestions controls={{ inCart, busy, onSet }} />
            </div>
          )}
          {messages.map((m) => {
            if ((m.metadata as { tap?: true } | undefined)?.tap) return null;
            const tools = toolsOf(m);
            const cards = tools.filter((p) => p.output && !p.output.error);
            const found = cards.findLast((p) => p.toolName === "search_restaurants" || p.toolName === "get_menu");
            const summaries = cards.filter((p) => p.toolName === "preview_order" || p.output.status === "needs_reconfirmation");
            const placed = cards.findLast((p) => p.output.status === "placed" || p.toolName === "track_order" || p.toolName === "cancel_order");
            const said = m.parts.flatMap((p) => (p.type === "text" && p.text.trim() ? [p.text] : []));
            return (
              <article key={m.id} className={`message ${m.role}`} aria-label={m.role === "user" ? "You" : "Genie"}>
                <Trace parts={tools} />
                {found && <DishCards part={found} controls={{ inCart, busy, onSet }} />}
                {said.map((t, i) => <p key={i} className="bubble">{t}</p>)}
                {summaries.length > 0 && (
                  <ConfirmTicket part={summaries.at(-1)!} pending={pending} placed={placedIds} busy={busy}
                    onConfirm={(id) => send("Yes, place the order.", id)} onChange={() => input.current?.focus()} />
                )}
                {placed && <OrderCard order={placed.output.order ?? placed.output} />}
              </article>
            );
          })}
          {streaming && (status === "submitted" || last?.role === "user") && <p className="typing" role="status">Genie is thinking…</p>}
          {error && <p className="alert" role="alert">{errorText(error.message)}</p>}
          {refused && <p className="alert" role="alert">{refused}</p>}
          <AllergyOffer chatId={chatId} version={version} onSaved={cartState.retry} />
          <div ref={end} />
        </div>

        <Usual version={version} hidden={pending !== null || orderActive || (cartState.cart?.items.length ?? 1) > 0} onShow={toEnd} disabled={busy} onRepeat={() => void press({ usual: true })} />
        <form className="composer" onSubmit={submit}>
          <label className="sr-only" htmlFor="say">Message Genie</label>
          <textarea id="say" ref={input} rows={1} maxLength={500} value={text} autoFocus
            placeholder={pending ? "Say yes to order, or ask for a change" : "e.g. paneer under ₹300, no peanuts"}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(text);
              }
            }} />
          <button className="button primary" disabled={busy || !text.trim()}>Send</button>
          <button type="button" className="button ghost" disabled={busy} onClick={onNewChat}>New chat</button>
        </form>
        <Voice disabled={busy} reply={reply} onHeard={setText} />
      </main>
      <CartPanel version={version} state={cartState} busy={busy} onSet={onSet} onReview={() => void press({ review: true })} />
    </div>
  );
}

export function Chat() {
  const [chat, setChat] = useState<{ chatId: string; messages: UIMessage[] }>();
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    api<{ chatId: string; messages: UIMessage[] }>("/api/chat").then(setChat).catch((err: Error) => setError(err.message));
  }, []);
  useEffect(load, [load]);

  async function newChat() {
    try {
      const { chatId } = await api<{ chatId: string }>("/api/chat/new", "POST", {});
      setChat({ chatId, messages: [] });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (error) {
    return <div className="card narrow"><p className="alert" role="alert">{error}</p><button type="button" className="button primary" onClick={load}>Try again</button></div>;
  }
  if (!chat) return <p className="muted center" role="status">Opening your chat…</p>;
  return <Conversation key={chat.chatId} chatId={chat.chatId} initial={chat.messages} onNewChat={newChat} />;
}
