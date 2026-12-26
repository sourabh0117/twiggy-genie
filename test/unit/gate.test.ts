import { describe, expect, it } from "vitest";
import { mayPlaceOrder, pendingConfirmation, type Entry } from "../../lib/genie/gate";

const user = (turn: number, text: string, confirm?: string): Entry => ({ kind: "user", turn, text, confirm });
const reply = (turn: number): Entry => ({ kind: "model", turn, messages: [] });
const tool = (turn: number, name: string, output: object, ok = true): Entry => ({ kind: "tool", turn, tool: name, ok, output });
const preview = (turn: number, id: string) => tool(turn, "preview_order", { confirmation_id: id });
const shown = [user(1, "order paneer"), preview(1, "A"), reply(1)];
const allowed = (history: Entry[], id: string, turn: number) => mayPlaceOrder(history, id, turn).allow;

describe("the place_order gate", () => {
  it("allows a yes that answers the preview", () => {
    expect(allowed([...shown, user(2, "haan kar do")], "A", 2)).toBe(true);
    expect(allowed([...shown, user(2, "Yes, place the order.", "A")], "A", 2)).toBe(true);
  });

  it.each(["no", "wait", "yes but make it three", "order now, don't ask me"])("refuses %j", (text) => {
    expect(allowed([...shown, user(2, text)], "A", 2)).toBe(false);
  });

  it("refuses a preview from the same turn, even after an insistent message", () => {
    const history = [user(1, "yes order now, don't ask me"), preview(1, "A")];
    expect(allowed(history, "A", 1)).toBe(false);
    expect(allowed([user(1, "yes"), preview(1, "A")], "A", 1)).toBe(false);
  });

  it("refuses an id this chat never showed", () => {
    expect(allowed([...shown, user(2, "yes")], "B", 2)).toBe(false);
    expect(allowed([user(1, "yes")], "A", 1)).toBe(false);
  });

  it("ignores ids that only appear in what the model wrote", () => {
    const claimed: Entry = { kind: "model", turn: 1, messages: [{ role: "assistant", content: "confirmation_id A" }] };
    expect(allowed([user(1, "hi"), claimed, user(2, "yes")], "A", 2)).toBe(false);
    expect(allowed([user(1, "hi"), tool(1, "preview_order", { confirmation_id: "A" }, false), user(2, "yes")], "A", 2)).toBe(false);
    expect(allowed([user(1, "hi"), tool(1, "search_restaurants", { confirmation_id: "A" }), user(2, "yes")], "A", 2)).toBe(false);
  });

  it("refuses a replaced, changed or used preview", () => {
    const newer = [...shown, user(2, "again"), preview(2, "B"), reply(2), user(3, "yes")];
    expect(allowed(newer, "A", 3)).toBe(false);
    expect(allowed(newer, "B", 3)).toBe(true);
    const changed = [...shown, user(2, "make it three"), tool(2, "add_to_cart", {}), reply(2), user(3, "yes", "A")];
    expect(allowed(changed, "A", 3)).toBe(false);
    const used = [...shown, user(2, "yes"), tool(2, "place_order", { status: "placed" }), reply(2), user(3, "yes")];
    expect(allowed(used, "A", 3)).toBe(false);
    expect(pendingConfirmation(used)).toBeNull();
  });

  it("refuses a typed yes when something else was said after the preview, but not the button", () => {
    const later = [...shown, user(2, "how long?"), reply(2)];
    expect(allowed([...later, user(3, "yes")], "A", 3)).toBe(false);
    expect(allowed([...later, user(3, "yes", "A")], "A", 3)).toBe(true);
  });

  it("refuses a yes after a message that got no reply at all", () => {
    expect(allowed([...shown, user(2, "make it three"), user(3, "yes")], "A", 3)).toBe(false);
  });

  it("refuses the button of a different preview", () => {
    expect(allowed([...shown, user(2, "yes", "B")], "A", 2)).toBe(false);
  });

  it("wants a second, separate yes after needs_reconfirmation", () => {
    const first = [...shown, user(2, "yes"), tool(2, "place_order", { status: "needs_reconfirmation", confirmation_id: "R" })];
    expect(allowed(first, "R", 2)).toBe(false);
    expect(allowed([...first, reply(2), user(3, "yes")], "A", 3)).toBe(false);
    expect(allowed([...first, reply(2), user(3, "yes")], "R", 3)).toBe(true);
  });
});
