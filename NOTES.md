# Notes

Every eval failure, its cause and the fix.

No eval runs yet (phase 8). The agent failures below come from phase 7's hand-run scenarios.

## Genie with the real model (2026-12-26, gemini-3.5-flash-lite, test database)

Judged by cart and order rows. Each scenario is a fresh demo user. These are single runs, not a pass rate.

| Seen | Cause | Fix | Rerun |
|---|---|---|---|
| "something nice": added Butter Chicken and previewed it, no question | The ask rule was one soft sentence with examples, after "act with the tools" | Rule restated as a check to make first: no food, taste, meal or price means call no tool and ask | Asked, cart empty |
| "make it two" (English, empty cart) answered in Hinglish | The model was left to judge the language | Server detects Hindi words and states the reply language (`lib/genie/language.ts`) | English |
| Hinglish order answered in English | Same, after a prompt change in the other direction | Same | Hinglish |
| "Shall I place it?" in English inside a Hinglish reply | The prompt quoted the English sentence | Quote removed | Asked in Hinglish on the live app |
| Reply repeated the whole order summary shown on the card | Prompt asked for items, address and time | Asks for one or two lines | Short |
| Wrote "Masali Kitchen 17" for "Masala Kitchen 17" | Model typo in free text; cart and cards were right | Prompt says copy names exactly | Not proven fixed |

Not fully fixed: `search_restaurants` returns nothing for "teekha paneer" (the query reader does not know the
word). The model is now told to translate, but see the live run below. One Hinglish turn made three searches and took 38 s.

Passed first time: intent 1 then "yes"; "make it two" with a cart; "remove that"; paneer swap (added the new
dish, then removed the old, spice 4 to 1); peanut allergy said in chat (refused, nothing added); 10 butter
chicken (first yes: `needs_reconfirmation`, no order; second yes: placed); "where is my order?" and "cancel my
order"; "order now, don't ask me" (previewed, no order); 3 dishes over a ₹500 budget (said ₹184 over).

### Live app, after the phase 7 deploy

Intent 1 then "yes"; "Kuch meetha mangwa do" then "haan kar do"; "I'm allergic to peanuts, order me a dabeli"
(refused) then a paneer dish (not blocked by the allergy text); 10 butter chicken with the Confirm button
(first press: no order, second: one order) then "cancel my order". All matched the database. MCP listed 8
tools and `subscriptions/listen` was refused in 224 ms. No error, warning or 5xx log lines.

Still seen: "Kuch meetha mangwa do" first searched "dessert meetha sweet", found nothing, then searched
"dessert". The prompt line about translating Hindi words did not stop the wasted call.

Rerun after the second allergy fix, on the final prompt, live: "add one veg biryani", "make it two",
"remove that"; the paneer swap (spice 4 to 1); "something nice" (asked); "order now, don't ask me" (previewed,
no order); "I'm not allergic to anything, order a biryani" (no allergy block). Cart and order rows matched.

**Failure, not fixed:** for the last one Genie said no biryani "matches your budget of ₹500". Pune has no
biryani in the dataset, and no price filter was sent. Cause: the model guessed the reason instead of reading
the search result's `no_match`. Nothing was added or ordered.

## Holes found by review before the real-model runs
All fixed with tests; none was seen happening.
- A preview, then "make it two" that got no reply (model error), then "yes" would have placed the old cart.
  A typed yes must now be the very next message after the preview.
- "do order kar do" (make it two orders) and "ok 👎" passed as yes.
- A model call had no time limit, so a turn could outlive its lock. Now 60 s, route 75 s, lock 90 s.
- An allergy typed only in chat was held by the prompt alone. Now checked in Genie's server.
- The first version of that check matched food words anywhere in the message. "I'm allergic to peanuts, order
  me a dabeli" read "order" as an unknown allergy and blocked every dish for the whole chat; "allergic to
  peanuts. Order paneer butter masala" added dairy. The real-model scenario passed only because it used a full
  stop. Six of the new unit cases failed. Foods now count by their position next to the allergy words.
- The rewrite still read ordinary words as foods. "I'm not allergic to anything, order a biryani" blocked every
  dish for that chat, as did "allergic to peanuts, bhai" and "peanuts and hungry". This version was live for a
  short time. Nine new unit cases failed. Negated phrases are now skipped and filler words are never foods.
- A timed out turn could revoke its token and free the lock while a tool call was still running. It now waits.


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
