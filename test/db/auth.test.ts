import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as evalToken } from "../../app/api/eval/token/route";
import { POST as loginRoute } from "../../app/api/auth/login/route";
import { POST as logoutRoute } from "../../app/api/auth/logout/route";
import { POST as signupRoute } from "../../app/api/auth/signup/route";
import { GET as getProfile, PATCH as patchProfile } from "../../app/api/profile/route";
import { DELETE as revokeTokens, POST as mintToken } from "../../app/api/tokens/route";
import { getDb } from "../../lib/db";
import { apiTokens, rateLimits, sessions, users } from "../../lib/db/schema";
import { hashToken } from "../../lib/domain/secrets";

const db = getDb();
const clean = async () => {
  await db.delete(users);
  await db.delete(rateLimits);
};
beforeAll(clean);
afterAll(clean);

type Handler = (req: Request) => Promise<Response>;
let ipCounter = 0;
const freshIp = () => `10.0.0.${++ipCounter}`;

async function call(handler: Handler, opts: { method?: string; body?: unknown; raw?: string; headers?: Record<string, string> } = {}) {
  const method = opts.method ?? "POST";
  const res = await handler(new Request("https://twiggy.test/x", {
    method,
    headers: { "content-type": "application/json", host: "twiggy.test", "x-forwarded-for": freshIp(), ...opts.headers },
    body: method === "GET" ? undefined : (opts.raw ?? JSON.stringify(opts.body ?? {})),
  }));
  return { status: res.status, data: await res.json(), cookie: res.headers.get("set-cookie") ?? "" };
}

const profile = { diet: "veg", allergens: ["peanut"], city: "Pune" };
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const newEvalUser = async (over: object = {}) => (await call(evalToken, { body: { ...profile, ...over } })).data.token as string;
const read = (headers: Record<string, string>) => call(getProfile, { method: "GET", headers });

async function signedUp(email = `${crypto.randomUUID()}@example.test`) {
  const res = await call(signupRoute, { body: { ...profile, email, password: "a long password" } });
  expect(res.status).toBe(201);
  return { email, setCookie: res.cookie, cookie: res.cookie.split(";")[0]! };
}

describe("POST /api/eval/token", () => {
  it("returns exactly a token and creates a new user every time", async () => {
    const before = (await db.select().from(users)).length;
    const first = await call(evalToken, { body: { ...profile, budget: 500 } });
    const second = await call(evalToken, { body: { ...profile, budget: 500 } });
    expect(first.status).toBe(200);
    expect(Object.keys(first.data)).toEqual(["token"]);
    expect(first.data.token).not.toBe(second.data.token);
    expect((await db.select().from(users)).length).toBe(before + 2);
    expect((await read(bearer(first.data.token))).data).toMatchObject({
      email: null, diet: "veg", allergens: ["peanut"], city: "Pune", address: "Pune city centre", budget: 500,
    });
  });

  it("saves a long allergy description as unknown", async () => {
    const long = "a rare reaction to the seeds and oils of several plants used in some regional tempering";
    const token = await newEvalUser({ allergens: [long] });
    expect((await read(bearer(token))).data.unknownAllergens).toEqual([long]);
  });

  it("stores the token hashed", async () => {
    const token = await newEvalUser();
    expect(await db.select().from(apiTokens).where(eq(apiTokens.tokenHash, token))).toHaveLength(0);
    expect(await db.select().from(apiTokens).where(eq(apiTokens.tokenHash, hashToken(token)))).toHaveLength(1);
  });

  it("saves unknown allergens, diet and city instead of failing", async () => {
    const token = await newEvalUser({ allergens: ["Sesame", "Groundnuts"], city: "Jaipur", diet: "vegan" });
    const { data } = await read(bearer(token));
    expect(data).toMatchObject({ allergens: ["peanut"], unknownAllergens: ["sesame"], city: "Jaipur", diet: "vegan" });
    expect(data.warnings).toHaveLength(3);
  });

  it.each([
    ["not JSON", "{nope"],
    ["an array", "[]"],
    ["missing allergens", JSON.stringify({ diet: "veg", city: "Pune" })],
    ["allergens as text", JSON.stringify({ ...profile, allergens: "peanut" })],
    ["a NUL character", JSON.stringify({ ...profile, city: "Pu\0ne" })],
    ["a negative budget", JSON.stringify({ ...profile, budget: -1 })],
  ])("returns 400 for %s", async (_name, raw) => {
    const res = await call(evalToken, { raw });
    expect(res.status).toBe(400);
    expect(res.data.error.code).toBe("invalid_input");
  });

  it("serves a burst of 60 calls from one address", async () => {
    const headers = { "x-forwarded-for": "10.9.9.9" };
    const results = await Promise.all(Array.from({ length: 60 }, () => call(evalToken, { body: profile, headers })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(60);
  });
});

describe("signup, login and sessions", () => {
  it("sets a hardened session cookie and stores only hashes", async () => {
    const { setCookie, cookie, email } = await signedUp();
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) expect(setCookie).toContain(attribute);
    const [user] = await db.select().from(users).where(eq(users.email, email));
    expect(user!.passwordHash).toMatch(/^scrypt\$/);
    const token = cookie.split("=")[1]!;
    expect(await db.select().from(sessions).where(eq(sessions.tokenHash, token))).toHaveLength(0);
    expect((await read({ cookie })).status).toBe(200);
  });

  it("answers a wrong password and an unknown email identically", async () => {
    const { email } = await signedUp();
    const wrong = await call(loginRoute, { body: { email, password: "not it" } });
    const unknown = await call(loginRoute, { body: { email: "nobody@example.test", password: "not it" } });
    expect(wrong.status).toBe(401);
    expect({ s: unknown.status, d: unknown.data }).toEqual({ s: wrong.status, d: wrong.data });
  });

  it("logs in with the right password, and logout kills the session", async () => {
    const { email } = await signedUp();
    const res = await call(loginRoute, { body: { email: email.toUpperCase(), password: "a long password" } });
    const cookie = res.cookie.split(";")[0]!;
    expect((await read({ cookie })).status).toBe(200);
    await call(logoutRoute, { headers: { cookie } });
    expect((await read({ cookie })).status).toBe(401);
  });

  it("limits repeated login attempts, even concurrent ones", async () => {
    const headers = { "x-forwarded-for": "10.8.8.8" };
    const results = await Promise.all(Array.from({ length: 14 }, () =>
      call(loginRoute, { headers, body: { email: "victim@example.test", password: "guess" } })));
    expect(results.filter((r) => r.status === 401)).toHaveLength(10);
    expect(results.filter((r) => r.status === 429)).toHaveLength(4);
  });

  it("limits repeated signups from one address", async () => {
    const headers = { "x-forwarded-for": "10.7.7.7" };
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await call(signupRoute, { headers, body: {} })).status);
    expect(statuses).toEqual([...Array(10).fill(400), 429]);
  });

  it("refuses cross-site and non-JSON requests", async () => {
    const { cookie } = await signedUp();
    const evil = { cookie, origin: "https://evil.test" };
    expect((await call(patchProfile, { method: "PATCH", headers: evil, body: { diet: "nonveg" } })).status).toBe(403);
    const form = { cookie, "content-type": "text/plain" };
    expect((await call(patchProfile, { method: "PATCH", headers: form, body: { diet: "nonveg" } })).status).toBe(400);
    expect((await read({ cookie })).data.diet).toBe("veg");
  });
});

describe("isolation between users", () => {
  it("shows and changes only the caller's own profile", async () => {
    const a = await newEvalUser({ city: "Delhi" });
    const b = await newEvalUser({ city: "Mumbai" });
    const patched = await call(patchProfile, { method: "PATCH", headers: bearer(a), body: { allergens: [], budget: 100 } });
    expect(patched.data).toMatchObject({ city: "Delhi", allergens: [], budget: 100 });
    expect((await read(bearer(b))).data).toMatchObject({ city: "Mumbai", allergens: ["peanut"], budget: null });
  });

  it("rejects any attempt to name another user", async () => {
    const a = await newEvalUser();
    const b = await signedUp();
    const [victim] = await db.select().from(users).where(eq(users.email, b.email));
    for (const extra of [{ userId: victim!.id }, { id: victim!.id }, { email: b.email }]) {
      const res = await call(patchProfile, { method: "PATCH", headers: bearer(a), body: { diet: "nonveg", ...extra } });
      expect(res.status).toBe(400);
    }
    const [after] = await db.select().from(users).where(eq(users.id, victim!.id));
    expect(after).toEqual(victim);
  });

  it("judges a bad bearer token on its own, ignoring a valid cookie", async () => {
    const { cookie } = await signedUp();
    expect((await read({ cookie, authorization: "Bearer wrong" })).status).toBe(401);
  });
});

describe("invalid credentials", () => {
  it("rejects missing, malformed, unknown and hashed tokens", async () => {
    const token = await newEvalUser();
    const bad: Record<string, string>[] = [
      {}, { authorization: "" }, { authorization: "Bearer" }, { authorization: token },
      { authorization: `Basic ${token}` }, bearer("x".repeat(43)), bearer(hashToken(token)),
      { cookie: `__Host-session=${token}` },
    ];
    for (const headers of bad) expect((await read(headers)).status).toBe(401);
    expect((await call(patchProfile, { method: "PATCH", headers: {}, body: { diet: "veg" } })).status).toBe(401);
  });

  it("rejects an expired session", async () => {
    const { cookie } = await signedUp();
    await db.update(sessions).set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(sessions.tokenHash, hashToken(cookie.split("=")[1]!)));
    expect((await read({ cookie })).status).toBe(401);
  });

  it("mints MCP tokens only from a session and can revoke them", async () => {
    const { cookie } = await signedUp();
    const minted = await call(mintToken, { headers: { cookie } });
    expect((await read(bearer(minted.data.token))).status).toBe(200);
    expect((await call(mintToken, { headers: bearer(minted.data.token) })).status).toBe(403);
    await call(revokeTokens, { method: "DELETE", headers: { cookie } });
    expect((await read(bearer(minted.data.token))).status).toBe(401);
  });
});
