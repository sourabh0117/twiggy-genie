"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { pendingConfirmation, type Entry } from "@/lib/genie/gate";
import { api, errorText } from "@/lib/ui/api";
import { AllergyOffer } from "./AllergyOffer";
import { CartPanel } from "./CartPanel";
import { ConfirmTicket, DishCards, OrderCard, Trace, type ToolPart } from "./ToolParts";
import { useCart } from "./useCart";

const SUGGESTIONS = ["Something spicy under ₹300", "Kuch meetha mangwa do", "A light dinner in 30 minutes", "Where is my order?"];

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
  const { messages, sendMessage, status, error, clearError } = useChat({ id: chatId, messages: initial, transport });
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";
  const pending = pendingIn(messages);
  const last = messages.at(-1);
  // Changes whenever a tool returns or a turn ends, so the panels read the server again.
  const version = `${messages.flatMap(toolsOf).filter((p) => p.output !== undefined).length}:${status}`;

  const cartState = useCart(version);
  const inCart = new Map(cartState.cart?.items.map((i) => [i.dish_id, i.quantity]));

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  function send(message: string, confirm?: string) {
    if (busy || !message.trim()) return;
    clearError();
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
          {messages.length === 0 && (
            <div className="empty">
              <h1>What are you hungry for?</h1>
              <p className="muted">Type it the way you would say it, in English or Hinglish. Nothing is ordered until you say yes.</p>
              <div className="chips">
                {SUGGESTIONS.map((s) => <button key={s} type="button" className="chip" onClick={() => send(s)}>{s}</button>)}
              </div>
            </div>
          )}
          {messages.map((m) => {
            const tools = toolsOf(m);
            const cards = tools.filter((p) => p.output && !p.output.error);
            const found = cards.findLast((p) => p.toolName === "search_restaurants" || p.toolName === "get_menu");
            const summaries = cards.filter((p) => p.toolName === "preview_order" || p.output.status === "needs_reconfirmation");
            const placed = cards.findLast((p) => p.output.status === "placed" || p.toolName === "track_order" || p.toolName === "cancel_order");
            const said = m.parts.flatMap((p) => (p.type === "text" && p.text.trim() ? [p.text] : []));
            return (
              <article key={m.id} className={`message ${m.role}`} aria-label={m.role === "user" ? "You" : "Genie"}>
                <Trace parts={tools} />
                {found && <DishCards part={found} inCart={inCart} />}
                {said.map((t, i) => <p key={i} className="bubble">{t}</p>)}
                {summaries.length > 0 && (
                  <ConfirmTicket part={summaries.at(-1)!} pending={pending} busy={busy}
                    onConfirm={(id) => send("Yes, place the order.", id)} onChange={() => input.current?.focus()} />
                )}
                {placed && <OrderCard order={placed.output.order ?? placed.output} version={version} />}
              </article>
            );
          })}
          {busy && (status === "submitted" || last?.role === "user") && <p className="typing" role="status">Genie is thinking…</p>}
          {error && <p className="alert" role="alert">{errorText(error.message)}</p>}
          <AllergyOffer chatId={chatId} version={version} onSaved={cartState.retry} />
          <div ref={end} />
        </div>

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
      </main>
      <CartPanel version={version} state={cartState} />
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
