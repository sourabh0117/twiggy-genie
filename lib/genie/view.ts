/** Stored history as the chat UI shows it after a reload. */
import type { UIMessage } from "ai";
import type { Entry } from "./gate";

function textOf(messages: unknown[]): string[] {
  return (messages as { role: string; content: unknown }[]).flatMap((m) => {
    if (m.role !== "assistant") return [];
    if (typeof m.content === "string") return [m.content];
    return (m.content as { type: string; text?: string }[]).flatMap((p) => (p.type === "text" && p.text ? [p.text] : []));
  });
}

export function toUIMessages(history: Entry[]): UIMessage[] {
  const messages: UIMessage[] = [];
  const reply = (turn: number) => {
    let last = messages.at(-1);
    if (last?.id !== `a${turn}`) messages.push((last = { id: `a${turn}`, role: "assistant", parts: [] }));
    return last.parts;
  };
  for (const [i, e] of history.entries()) {
    if (e.kind === "user") messages.push({ id: `u${e.turn}`, role: "user", parts: [{ type: "text", text: e.text }] });
    else if (e.kind === "tool") {
      const part = { type: "dynamic-tool" as const, toolName: e.tool, toolCallId: `h${i}`, state: "output-available" as const, input: e.input ?? {}, output: e.output };
      // A cart tap is not part of anyone's reply. It is sent so the page knows older summaries are out.
      if (e.via === "button" && e.tool === "add_to_cart") messages.push({ id: `b${i}`, role: "assistant", metadata: { tap: true }, parts: [part] });
      else reply(e.turn).push(part);
    } else {
      for (const text of e.shown ? [e.shown] : textOf(e.messages)) reply(e.turn).push({ type: "text", text });
    }
  }
  return messages;
}
