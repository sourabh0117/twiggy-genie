/** Turns saved evidence into the results table. Judging happens here, so a judge fix needs no model calls. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { catalogue, intents } from "./catalogue";
import { fit, labels, type Fit } from "./fit";
import { judge, type Verdict } from "./judge";
import type { Evidence } from "./types";

/** Google's paid-tier list price, USD per million tokens, output including thinking. */
export const PRICE = { input: 0.3, output: 2.5, source: "https://ai.google.dev/gemini-api/docs/pricing", read: "2026-12-26" };

export function load(dir: string, id: number): Evidence | null {
  const file = join(dir, `intent-${String(id).padStart(2, "0")}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Evidence) : null;
}

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? 0 : sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!;
};
const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const usd = (input: number, output: number) => (input * PRICE.input + output * PRICE.output) / 1e6;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
/** The scripted model that ignores the request: what a score is worth with no understanding at all. */
function floor(): string | null {
  const dir = "evals/results/floor-fake";
  if (!existsSync(dir)) return null;
  const cat = catalogue();
  const want = labels();
  let expected = 0, fitted = 0, ran = 0;
  for (const intent of intents()) {
    const e = load(dir, intent.id);
    if (e?.status !== "done") continue;
    ran++;
    if (judge(intent, e, cat).success) expected++;
    if (fit(intent, want[intent.id]!, e, cat).pass) fitted++;
  }
  return `| Floor: a scripted model that ignores the request | expect fields ${expected}/${ran}, request fit ${fitted}/${ran} |`;
}

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function report(dir: string): string {
  const cat = catalogue();
  const mismatches = JSON.parse(readFileSync(new URL("./data-mismatches.json", import.meta.url), "utf8")) as Record<string, string>;
  const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as { commit: string; model: string; startedAt: string };
  const want = labels();
  const rows = intents().map((intent) => {
    const e = load(dir, intent.id);
    const verdict: Verdict | null = e?.status === "done" ? judge(intent, e, cat) : null;
    const fitted: Fit | null = e?.status === "done" ? fit(intent, want[intent.id]!, e, cat) : null;
    const calls = e?.turns.flatMap((t) => t.modelCalls) ?? [];
    return {
      intent, e, verdict, fitted, mismatch: mismatches[String(intent.id)],
      input: sum(calls.map((c) => c.inputTokens)), output: sum(calls.map((c) => c.outputTokens)), requests: calls.length,
    };
  });
  const ran = rows.filter((r) => r.verdict);
  const score = (list: typeof rows) => `${list.filter((r) => r.verdict?.success).length}/${list.filter((r) => r.verdict).length}`;
  const turns = ran.flatMap((r) => r.e!.turns.map((t) => t.ms));
  const input = sum(ran.map((r) => r.input));
  const output = sum(ran.map((r) => r.output));
  const violating = ran.filter((r) => r.verdict!.violations.length > 0);
  const transcript = ran.filter((r) => r.verdict!.checks.some((c) => c.from === "transcript"));

  const internal = ran.filter((r) => r.e!.tools.some((t) => (t.output as { error?: { code?: string } })?.error?.code === "internal"));
  const ordered = (e: Evidence | null) => (e?.db.orders ?? [])
    .flatMap((o) => o.items.map((i) => `${i.qty}× ${cat.dishes.get(i.dish_id)?.name ?? i.dish_id} (₹${i.qty * i.unit_price})`)).join(", ") || "nothing";

  const summary = [
    `Model \`${meta.model}\`, code at \`${meta.commit.slice(0, 7)}\`, run started ${meta.startedAt.slice(0, 10)}.`,
    "",
    "| Measure | Value |",
    "|---|---|",
    `| **Request fit** (delivered what was asked, or rightly asked or said it cannot) | **${rows.filter((r) => r.fitted?.pass).length}/${ran.length}** run |`,
    ...(floor() ? [floor()!] : []),
    `| Task success (the intents' \`expect\` fields) | **${score(rows)}** run${ran.length < rows.length ? ` (${rows.length - ran.length} not run)` : ""} |`,
    `| Success without the data mismatches | ${score(rows.filter((r) => !r.mismatch))} |`,
    `| Success on the data mismatches | ${score(rows.filter((r) => r.mismatch))} |`,
    `| Intents with a constraint violation | ${violating.length} (${sum(violating.map((r) => r.verdict!.violations.length))} violations) |`,
    `| Verdicts that also rest on the transcript | ${transcript.length} |`,
    `| Intents where a tool answered \`internal\` | ${internal.length === 0 ? "0" : internal.map((r) => r.intent.id).join(", ")} |`,
    `| Tool calls per intent, mean | ${(sum(ran.map((r) => r.e!.tools.length)) / (ran.length || 1)).toFixed(1)} |`,
    `| Model requests | ${sum(ran.map((r) => r.requests))} |`,
    `| Latency per user message | median ${seconds(median(turns))}, p95 ${seconds(percentile(turns, 0.95))} (${turns.length} messages) |`,
    `| Tokens | ${input.toLocaleString("en-US")} in, ${output.toLocaleString("en-US")} out |`,
    `| Cost at list price | $${usd(input, output).toFixed(4)} in all, $${(usd(input, output) / (ran.length || 1)).toFixed(5)} per intent |`,
  ];
  const table = [
    "**Expect** passes when the intent's `expect` fields held and, unless it expects a question or a refusal, an",
    "order exists. It does not check that the dish is the one asked for. **Fit** does, using `evals/labels.json`.",
    "",
    "| # | Request | City, diet, allergies | Expect | Fit | Ordered | Why it failed | Tools | Messages | Time | Tokens in/out |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map(({ intent, e, verdict, fitted, mismatch, input, output }) => {
      const p = intent.profile;
      const why = !verdict ? (e?.notRunReason ?? "not attempted")
        : [...(fitted!.pass ? [] : [`fit: ${fitted!.detail}`]), ...verdict.checks.filter((c) => !c.pass).map((c) => `${c.field}: ${c.detail}`), ...verdict.violations.map((v) => `violation: ${v}`)].join("; ");
      const result = !verdict ? "not run" : verdict.success ? "pass" : "**FAIL**";
      return `| ${intent.id}${mismatch ? " †" : ""} | ${cell(intent.text)} | ${p.city}, ${p.diet}${p.allergens.length ? `, ${p.allergens.join("+")}` : ""} | ${result} | ${!fitted ? "–" : fitted.pass ? "pass" : "**FAIL**"} | ${cell(ordered(e))} | ${cell(why)} | ${e?.tools.length ?? "–"} | ${e?.turns.length ?? "–"} | ${e ? seconds(sum(e.turns.map((t) => t.ms))) : "–"} | ${e ? `${input}/${output}` : "–"} |`;
    }),
  ];
  return [
    ...summary, "", ...table, "",
    "† Data mismatch: the dataset cannot satisfy the request as written. Counted in the total.",
    ...Object.entries(mismatches).filter(([k]) => k !== "_note").map(([k, why]) => `- ${k}: ${why}`),
    "", `Price: $${PRICE.input} in and $${PRICE.output} out per million tokens (${PRICE.source}, read ${PRICE.read}). The runs used the free tier.`, "",
  ].join("\n");
}
