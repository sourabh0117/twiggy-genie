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
- Fix: not made yet.
