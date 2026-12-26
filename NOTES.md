# Notes

Every eval failure, its cause and the fix.

No eval runs yet.

## Hostile tester, first run (2026-12-26, local server, main database)

`scripts/adversarial.ts`: 15 tasks over `/api/eval/token` and `/mcp`, judged by database state.

**Task 13 failed: a NUL character in an id answers `internal`.**
- Seen: `add_to_cart` with `dish_id` `"D\u0000001"` and `get_menu` with the same `restaurant_id` returned
  `internal`, "Retry once", instead of `dish_not_found`, `restaurant_not_found` or `invalid_input`.
- Cause: the input schemas accept NUL, Postgres cannot store it, and the query fails.
- Effect: nothing is written and nothing leaks, but the agent is told to retry an input that can never work.
- Root cause: wider than NUL. Ids were checked for length, not shape. Order and confirmation ids were
  checked for format before the database; dish and restaurant ids went straight into the query.
- Fix: `lib/domain/input.ts` checks the shape of every id (dish `D0000`, restaurant `R000`, UUID for orders
  and confirmations) before any query, and a badly formed id gets the same code and message as an unknown
  one. The id is no longer echoed back. Control characters in search text are turned into spaces.
- Regression test: `test/db/mcp.test.ts` sends NUL, empty, 50,000 characters, SQL-like text and emoji to
  every tool that takes an id or text.
- Also seen while writing the MCP tests, before this run: the test there only checked that nothing leaked,
  not that the code was right, so it passed with this bug present.
- Result of the first run: 14 of 15 (task 15 passed after the real 10-minute wait).

**Full suite on the fix: 227 of 230.** The three failures were one wrong line in the new test: it searched
"paneer tikka" as a Pune user, and no open Pune restaurant has that dish. The app had cleaned the text
correctly. The test now searches "paneer butter".

## Live app (2026-12-26)

Hostile tester with `--quick`: 14 of 14, expiry skipped. Idle test: 70 of 70 calls succeeded.

**Found in the logs: `/mcp` requests killed after 300 seconds.**
- Seen: three "Task timed out after 300 seconds" on `POST /mcp`, from around the time of a Claude Code run.
- Cause: a `subscriptions/listen` request is acknowledged and held open with keepalives. Reproduced with curl.
- Effect: no call fails, but each such request occupies a function for five minutes on the free plan.
- Fix: `maxSubscriptions: 0` in `lib/mcp/http.ts`; the tool list never changes. The new test in
  `test/db/mcp.test.ts` timed out without the fix and passes with it (34 of 34). Inspector and Claude Code
  both still connect and list all 8 tools.
