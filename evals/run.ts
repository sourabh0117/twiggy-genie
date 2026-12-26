/**
 * Runs the sample intents through Genie's agent loop and the real /mcp endpoint, on the TEST database.
 *
 *   npm run eval -- --name baseline          run or resume all 40
 *   npm run eval -- --name try --only 1,4    some of them
 *   npm run eval -- --name dry --fake        scripted model, no quota
 *   npm run eval -- --name baseline --report rebuild the table from saved evidence
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { wrapLanguageModel, type UIMessageChunk } from "ai";
import { asc, and, eq } from "drizzle-orm";
import { createDb } from "../lib/db/client";
import { assertSeparateTestDb, loadEnv, requireEnv } from "../lib/db/env";
import { cartItems, carts, chatMessages, confirmations, orderItems, orders, users } from "../lib/db/schema";
import type { Db } from "../lib/db/types";
import { createEvalUser, userIdForApiToken } from "../lib/domain/auth";
import { runTurn } from "../lib/genie/agent";
import { pendingConfirmation } from "../lib/genie/gate";
import { chatModel, DEFAULT_MODEL } from "../lib/genie/model";
import { createChat, loadHistory } from "../lib/genie/store";
import { intents } from "./catalogue";
import { fakeModel } from "./fake-model";
import { nextMessage } from "./policy";
import { load, report } from "./report";
import type { DbState, Evidence, Intent, ModelCall, ToolRecord, TurnRecord } from "./types";

const PORT = 3219;
/** Starts a turn only when fewer than this many model requests went out in the last minute. */
const RPM_HEADROOM = 5;

const { values: args } = parseArgs({
  options: { name: { type: "string" }, only: { type: "string" }, fake: { type: "boolean" }, report: { type: "boolean" } },
});
if (!args.name || !/^[\w-]+$/.test(args.name)) throw new Error("Pass --name <run-name>.");
const dir = join("evals", "results", args.name);

function writeReport() {
  const text = report(dir);
  writeFileSync(join(dir, "report.md"), text);
  console.log(`\n${text.split("\n").slice(0, 16).join("\n")}\n\nFull table: ${join(dir, "report.md")}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const requests: number[] = [];

async function pace() {
  if (args.fake) return;
  for (;;) {
    const recent = requests.filter((at) => Date.now() - at < 60_000);
    if (recent.length < RPM_HEADROOM) return;
    await sleep(recent[0]! + 60_500 - Date.now());
  }
}

const describeError = (err: unknown): NonNullable<ModelCall["error"]> => {
  const e = err as { statusCode?: number; name?: string; message?: string; responseBody?: string };
  const quota = e.responseBody?.match(/"quotaId":\s*"([^"]+)"/)?.[1];
  return { status: e.statusCode ?? null, name: e.name ?? "Error", message: `${quota ? `${quota}: ` : ""}${String(e.message).slice(0, 300)}` };
};

/** The real model, with every request's time, tokens and error written down. */
function recorded(calls: ModelCall[]) {
  return wrapLanguageModel({
    model: (args.fake ? fakeModel() : chatModel()) as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream }) => {
        const started = Date.now();
        requests.push(started);
        const call: ModelCall = { ms: 0, inputTokens: 0, outputTokens: 0 };
        calls.push(call);
        const failed = (err: unknown) => {
          call.ms = Date.now() - started;
          call.error = describeError(err);
        };
        try {
          const result = await doStream();
          const reader = result.stream.getReader();
          const stream = new ReadableStream({
            async pull(controller) {
              try {
                const { done, value } = await reader.read();
                if (done) return controller.close();
                if (value.type === "finish") {
                  call.ms = Date.now() - started;
                  call.inputTokens = value.usage.inputTokens.total ?? 0;
                  call.outputTokens = value.usage.outputTokens.total ?? 0;
                }
                if (value.type === "error") failed(value.error);
                controller.enqueue(value);
              } catch (err) {
                failed(err);
                controller.error(err);
              }
            },
            cancel: (reason) => reader.cancel(reason),
          });
          return { ...result, stream };
        } catch (err) {
          failed(err);
          throw err;
        }
      },
    },
  });
}

/** Why this turn says nothing about the agent: the model or the network was unavailable. */
function unavailable(turn: TurnRecord): string | null {
  const last = turn.modelCalls.at(-1);
  if (turn.error && !last) return `no model request was made: ${turn.error}`;
  const e = last?.error;
  if (!e) return null;
  const transient = e.status === null ? !/abort|timeout/i.test(e.name) : [401, 403, 408, 429].includes(e.status) || e.status >= 500;
  return transient ? `model request failed (${e.status ?? e.name}): ${e.message}` : null;
}

async function dbState(db: Db, userId: string, chatId: string): Promise<DbState> {
  const [[user], said, cart, previews, placed, lines] = await Promise.all([
    db.select().from(users).where(eq(users.id, userId)),
    db.select().from(chatMessages).where(and(eq(chatMessages.sessionId, chatId), eq(chatMessages.role, "user"))).orderBy(asc(chatMessages.turn)),
    db.select({ dish_id: cartItems.dishId, qty: cartItems.qty }).from(cartItems)
      .innerJoin(carts, eq(carts.id, cartItems.cartId)).where(eq(carts.userId, userId)),
    db.select().from(confirmations).where(eq(confirmations.userId, userId)).orderBy(asc(confirmations.createdAt)),
    db.select().from(orders).where(eq(orders.userId, userId)).orderBy(asc(orders.placedAt)),
    db.select({ item: orderItems }).from(orderItems).innerJoin(orders, eq(orders.id, orderItems.orderId)).where(eq(orders.userId, userId)),
  ]);
  return {
    address: user!.address,
    userMessages: said.map((m) => ({ turn: m.turn, text: (m.content as { text: string }).text, at: m.createdAt.toISOString() })),
    cart,
    confirmations: previews.map((c) => ({
      id: c.id, total: c.total, isReconfirm: c.isReconfirm, createdAt: c.createdAt.toISOString(), usedAt: c.usedAt?.toISOString() ?? null,
    })),
    orders: placed.map((o) => ({
      id: o.id, confirmationId: o.confirmationId, total: o.total, address: o.address, placedAt: o.placedAt.toISOString(),
      items: lines.filter((l) => l.item.orderId === o.id).map((l) => ({ dish_id: l.item.dishId, qty: l.item.qty, unit_price: l.item.unitPrice })),
    })),
  };
}

async function runIntent(db: Db, intent: Intent): Promise<Evidence> {
  const token = await createEvalUser(db, intent.profile);
  const userId = (await userIdForApiToken(db, token))!;
  const chatId = await createChat(db, userId);
  const turns: TurnRecord[] = [];
  let say: string | null = intent.text;
  let answered = false;
  let notRun: string | null = null;

  while (say !== null) {
    await pace();
    const calls: ModelCall[] = [];
    const started = Date.now();
    const stream = await runTurn({ db, userId, chatId, input: { message: say }, model: () => recorded(calls) });
    let reply = "";
    let error: string | null = null;
    for await (const chunk of stream as unknown as AsyncIterable<UIMessageChunk>) {
      if (chunk.type === "text-delta") reply += chunk.delta;
      if (chunk.type === "error") error = chunk.errorText;
    }
    const turn: TurnRecord = { said: say, reply, error, ms: Date.now() - started, modelCalls: calls };
    turns.push(turn);
    notRun = unavailable(turn);
    if (notRun) break;
    const history = await loadHistory(db, chatId);
    const next = nextMessage({
      turns: turns.length, pending: pendingConfirmation(history) !== null, lastReply: reply, answered,
      ordered: history.some((e) => e.kind === "tool" && e.ok && (e.output as { status?: string }).status === "placed"),
    });
    answered ||= next?.answering ?? false;
    say = next?.say ?? null;
  }

  const history = await loadHistory(db, chatId);
  const tools = history.flatMap((e): ToolRecord[] => e.kind === "tool"
    ? [{ turn: e.turn, tool: e.tool, input: (e.input ?? {}) as Record<string, unknown>, ok: e.ok, output: e.output }] : []);
  return {
    intentId: intent.id, status: notRun ? "not_run" : "done", notRunReason: notRun, turns, tools,
    db: await dbState(db, userId, chatId),
  };
}

const sh = (cmd: string, list: string[], env = process.env) => {
  const r = spawnSync(cmd, list, { env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} ${list.join(" ")} failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout.trim();
};

async function startServer(): Promise<ChildProcess> {
  const server = spawn("node_modules/.bin/next", ["start", "-p", String(PORT)], { env: process.env, stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (server.exitCode !== null) break;
    const up = await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: "POST" }).then((r) => r.status === 401, () => false);
    if (up) return server;
  }
  server.kill();
  throw new Error(`The app did not start on port ${PORT}. Is something else using it?`);
}

async function main() {
  if (args.report) return writeReport();

  loadEnv();
  const testUrl = requireEnv("TEST_DATABASE_URL");
  assertSeparateTestDb(testUrl, process.env.DATABASE_URL);
  // Everything from here, including the server, uses the test database.
  process.env.DATABASE_URL = testUrl;
  process.env.GENIE_MCP_URL = `http://127.0.0.1:${PORT}/mcp`;
  process.env.GENIE_DAILY_MODEL_CALLS = "100000";
  if (!args.fake) requireEnv("GOOGLE_GENERATIVE_AI_API_KEY");

  const code = ["app", "lib", "data", "evals/run.ts", "evals/policy.ts"];
  const meta = {
    commit: sh("git", ["log", "-1", "--format=%H", "--", ...code]),
    model: args.fake ? "fake" : process.env.LLM_MODEL || DEFAULT_MODEL,
    startedAt: new Date().toISOString(),
  };
  if (!args.fake && sh("git", ["status", "--porcelain", "--", ...code])) {
    throw new Error("Commit changes under app, lib, data and evals first, so the run can be traced to a commit.");
  }
  mkdirSync(dir, { recursive: true });
  const metaFile = join(dir, "meta.json");
  if (existsSync(metaFile)) {
    const before = JSON.parse(readFileSync(metaFile, "utf8")) as typeof meta;
    if (before.commit !== meta.commit || before.model !== meta.model) {
      throw new Error(`Run "${args.name}" was started with other code or another model. Use a new --name.`);
    }
  } else writeFileSync(metaFile, JSON.stringify(meta, null, 2));

  const only = args.only?.split(",").map(Number);
  const todo = intents().filter((i) => (!only || only.includes(i.id)) && load(dir, i.id)?.status !== "done");
  console.log(`${todo.length} intent(s) to run. About ${todo.length * 6} model requests (roughly 6 each).`);
  if (todo.length === 0) return writeReport();

  console.log("Reseeding the test database and building the app...");
  sh("node_modules/.bin/tsx", ["scripts/seed.ts"]);
  sh("npm", ["run", "build"]);
  const server = await startServer();
  const { db, close } = createDb(testUrl);
  try {
    let lost = 0;
    for (const intent of todo) {
      let evidence: Evidence | null = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          evidence = await runIntent(db as unknown as Db, intent);
        } catch (err) {
          // The harness's own database or network calls: nothing was measured.
          evidence = {
            intentId: intent.id, status: "not_run", notRunReason: `harness: ${describeError(err).message}`, turns: [], tools: [],
            db: { address: "", userMessages: [], cart: [], confirmations: [], orders: [] },
          };
        }
        if (evidence.status === "done" || /PerDay/i.test(evidence.notRunReason ?? "")) break;
        if (attempt === 1) await sleep(70_000);
      }
      writeFileSync(join(dir, `intent-${String(intent.id).padStart(2, "0")}.json`), JSON.stringify(evidence, null, 1));
      const ms = evidence!.turns.reduce((a, t) => a + t.ms, 0);
      console.log(`#${intent.id} ${evidence!.status} ${evidence!.turns.length} message(s), ${evidence!.tools.length} tool call(s), ${(ms / 1000).toFixed(1)} s${evidence!.notRunReason ? `: ${evidence!.notRunReason}` : ""}`);
      lost = evidence!.status === "done" ? 0 : lost + 1;
      if (/PerDay/i.test(evidence!.notRunReason ?? "") || lost >= 2) {
        console.log("\nStopped: the model or the network is unavailable. Run the same command again to resume.");
        console.log("Google's daily free quota resets at midnight Pacific time.");
        process.exitCode = 2;
        break;
      }
    }
  } finally {
    server.kill();
    await close();
  }
  writeReport();
}

await main();
