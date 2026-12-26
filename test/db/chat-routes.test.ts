/** Who may reach the web app's own cart and order routes, and whose data they return. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as signup } from "../../app/api/auth/signup/route";
import { POST as evalToken } from "../../app/api/eval/token/route";
import { POST as button } from "../../app/api/chat/button/route";
import { GET as stream } from "../../app/api/chat/order/[id]/stream/route";
import { GET as suggestions } from "../../app/api/chat/suggestions/route";
import { GET as usual } from "../../app/api/chat/usual/route";
import { userIdForSession } from "../../lib/domain/auth";
import { addToCart, viewCart } from "../../lib/domain/cart";
import { cancelOrder, placeOrder, previewOrder } from "../../lib/domain/orders";
import { createChat } from "../../lib/genie/store";
import { clean, db, DISHES, openIn } from "./helpers";

beforeAll(clean);
afterAll(clean);

const dish = DISHES.find((d) => d.restaurant_id === openIn("Pune")[0]!.id)!;
let n = 0;
const request = (headers: Record<string, string>, body?: unknown) => new Request("https://twiggy.test/x", {
  method: body === undefined ? "GET" : "POST",
  headers: { "content-type": "application/json", host: "twiggy.test", "x-forwarded-for": `10.9.0.${++n}`, ...headers },
  body: body === undefined ? undefined : JSON.stringify(body),
});

async function person(allergens: string[] = []) {
  const res = await signup(request({}, { diet: "nonveg", allergens, city: "Pune", email: `${crypto.randomUUID()}@example.test`, password: "a long password" }));
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  const userId = (await userIdForSession(db, cookie.split("=")[1]!))!;
  return { userId, chatId: await createChat(db, userId), headers: { cookie } };
}
async function ordered(userId: string) {
  await addToCart(db, userId, { dish_id: dish.id, quantity: 1, mode: "add" });
  const placed = await placeOrder(db, userId, (await previewOrder(db, userId)).confirmation_id);
  if (placed.status !== "placed") throw new Error("not placed");
  return placed.order.order_id;
}
const watch = (id: string, headers: Record<string, string>) => stream(request(headers), { params: Promise.resolve({ id }) });
const bearer = async () => {
  const res = await evalToken(request({}, { diet: "veg", allergens: [], city: "Pune", budget: 500 }));
  return { authorization: `Bearer ${(await res.json()).token}` };
};

describe("the live order stream route", () => {
  it("serves only the signed-in owner", async () => {
    const [me, other] = [await person(), await person()];
    const id = await ordered(me.userId);
    const mine = await watch(id, me.headers);
    expect(mine.status).toBe(200);
    expect(mine.headers.get("content-type")).toContain("text/event-stream");
    await mine.body!.cancel();
    expect((await watch(id, other.headers)).status).toBe(404);
    expect((await watch(id, {})).status).toBe(401);
    expect((await watch(id, await bearer())).status).toBe(403);
  });

  it("tells a browser that already saw the end to stop", async () => {
    const me = await person();
    const id = await ordered(me.userId);
    await cancelOrder(db, me.userId, id);
    expect((await watch(id, { ...me.headers, "last-event-id": "CANCELLED" })).status).toBe(204);
  });
});

describe("the button route", () => {
  it("works on the caller's own chat only, from this site only", async () => {
    const [me, other] = [await person(), await person()];
    const tap = (headers: Record<string, string>, chatId: string) => button(request(headers, { chatId, dish_id: dish.id, quantity: 1 }));
    expect((await tap(me.headers, me.chatId)).status).toBe(200);
    expect((await tap(me.headers, other.chatId)).status).toBe(403);
    expect((await tap({}, me.chatId)).status).toBe(401);
    expect((await tap(await bearer(), me.chatId)).status).toBe(403);
    expect((await tap({ ...other.headers, origin: "https://evil.test" }, other.chatId)).status).toBe(403);
    expect((await viewCart(db, other.userId)).items).toEqual([]);
  });
});

describe("usual and suggestions", () => {
  it("need a session and answer for the caller only", async () => {
    const [me, other] = [await person(), await person(["peanut"])];
    await ordered(me.userId);
    for (const route of [usual, suggestions]) {
      expect((await route(request({}))).status).toBe(401);
      expect((await route(request(await bearer()))).status).toBe(403);
    }
    expect((await (await usual(request(me.headers))).json()).usual.items).toEqual([{ name: dish.name, quantity: 1 }]);
    expect((await (await usual(request(other.headers))).json()).usual).toBeNull();
    const offered = (await (await suggestions(request(other.headers))).json()).restaurants.flatMap((r: any) => r.dishes);
    expect(offered.filter((d: any) => d.allergens.includes("peanut"))).toEqual([]);
  });
});
