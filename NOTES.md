# Notes

Every eval failure, its cause and the fix.

The eval results are first; the hand-run failures from phase 7 follow.

## "bina karela" was ignored (2026-12-27, no real model calls)

- Seen in review: "no", "without" or "bina" before a food no label lists (karela, onion, also cashew or kaju)
  did nothing at all. The reader only knew a short list of allergen names in that position.
- Fix: Genie's server asks once, with no model call, whether it is an allergy (`lib/genie/avoid.ts`). A yes
  makes it a stated allergy; anything else keeps it as something to avoid, which is only a prompt rule.
- "No problem", "without delay", "bina ruke" and dish names do not trigger it. Detection is a list of words
  that are not food, so an unlisted one can cost an unnecessary question.
- A second review of the first version, which was live for a short time, found it still missed a food followed
  by a dish name ("bina karela dosa"), read "yes, I can't eat it" as avoid only, asked again after "yes, I'm
  allergic to karela", and asked about "no time to cook". All have tests now.
- Then the reverse order was added: "karele ke bina", "करेले के बिना", "nahi chahiye", "mat daalna". The new tests
  also showed that "der kiye bina bhej do" asked about "bhej". A known allergen ("badam", "kaju", "doodh") is now
  held in code in either order, where "bina kaju" used to be asked about.
- A review before release found four faults in the reverse order, all now tested: "pyaz ke bina egg biryani"
  made egg an allergy and blocked the dish; "no onion egg biryani" did the same; "peanut butter ke bina" and
  "soy sauce nahi chahiye" lost the allergen; "bas nahi chahiye" asked whether "bas" is an allergy.
- Not measured with the real model: whether it avoids a food it was only told to avoid.

## Buttons, tracking and voice (2026-12-26, no real model calls)

Found by review and browser checks, all fixed with tests; none was seen by a user.
- After "Review order", Genie no longer knew what had been tapped, so "make it two" had nothing to refer to.
  The note about taps was cut off at the reply that Review itself writes.
- Spoken Hindi "बिना मूंगफली" (without peanuts) was ignored: "बिना" was not mapped. An unusual spelling of
  "एलर्जी" was ignored too. Now any spelling with its stem counts.
- "Your usual" covered the live order timeline on a phone. It is now hidden while an order is on its way.
- Words still being recognised could refill the message box after Send.

**Not measured:** the new rules for why a dish was picked, naming alternatives, and never substituting.

## Baseline eval (2026-12-26): 40 intents, task success 35/40, request fit 39/40

Code at `5776561`, evidence in `evals/results/baseline/`, saved before any fix. No constraint violations.

### One failure from start to finish: a wrong reason for an empty search

- **Input:** "order a biryani", a vegetarian in Pune with a ₹500 budget (phase 7, live app).
- **What happened:** Genie said no biryani "matches your budget of ₹500". No price filter had been sent; no
  dish in Pune is a biryani.
- **Cause:** the empty search result said only "No orderable dish matches", so the model supplied a reason.
- **Fix:** the search result now carries the reason (`not_sold`, `blocked_for_user`, `closed`, `filtered`),
  decided before safety and filters, and the prompt says to repeat only that.
- **New result:** "Biryani is not sold in Pune: no dish name or restaurant there matches \"biryani\"." In
  the baseline, intents 5, 15 and 29 gave the true reason the same way. Tested through MCP too.

### Every baseline failure

| Intent | What happened | Cause | Fix | New result |
|---|---|---|---|---|
| 4 "something nice" | Searched, added a dish and previewed it without asking; ordered after the simulated yes | It had passed only while the prompt quoted that exact phrase. I removed eval wording from the prompt, and the general rule was too weak | Prompt: praise words such as "good" or "tasty" name nothing to eat | Not measured |
| 5 "10 paneer biryanis" | Said it is not sold in Pune; later ordered 1 portion of Jeera Rice. Never passed ₹2,000, so no second confirmation to show | Data: nothing fits. Separately, it dropped the quantity | Prompt: keep the asked quantity in an alternative | Not measured (the ₹2,000 rule itself is tested in the database tests) |
| 15 "chicken biryani for two" | Turn took 315 s and timed out; nothing ordered | The laptop lid was closed from 21:32:55 to 21:36:43 (sleep log), during this intent. Model requests took 4 s in all | None in code | Not rerun; left as a fail |
| 20 "dessert under 150", Mumbai | Said there is no dessert restaurant; after the fixed reply, asked a muddled question about "relaxing the max price filter to 150" | Data: no dessert in Mumbai | None; the muddled sentence is not fixed | – |
| 34 the same, Hyderabad | Said there is no dessert restaurant; then that nothing is under ₹150 | Data: nothing fits | None | – |

### Seen in passing transcripts, caught by neither metric

- **Suggested food the app does not sell:** "chicken curry or fish curry" (3), "chicken fried rice" (12, 26,
  40), "Italian" (24, 38). Cause: nothing told the model to suggest only what tools returned. Prompt fixed;
  not measured.
- **"make it two" answered with one portion** (32): after the fixed reply named a rice dish, one was ordered.
- Awkward wording: "That restaurant is not sold in Bengaluru" (6).

### Problems in the harness itself

- **Judge:** the word list for "said it cannot" missed "rules out" and "blocked", failing five correct
  replies (17, 19, 24, 26, 33). Fixed and rejudged from saved evidence: fit 34/40 before, 39/40 after.
- **Simulated user:** the scripted dry run showed it would answer "anything else?" after an order and buy
  again, and that "otherwise a rice dish" would push dessert intents over ₹150. Both fixed before the baseline.
- **The metric:** that same script, ignoring every request, passes 26/40 on the `expect` fields. Hence the
  second metric.
- Two Gemini requests got a 503 and succeeded on retry.

## Found while building the phase 8 fixes

- In a browser check Genie asked "save this allergy?" and "place the order?" together, so a typed "yes"
  meant for the first would have ordered. The app already offers a save button; the prompt now says never to
  ask. Also: the screen-reader text on dish cards made the page scroll sideways by hundreds of pixels; fixed.
- After a cashew allergy was mentioned, Genie asked to place without a new preview, so a typed yes would be
  refused by the gate (safe, but confusing). Prompt now says preview again first; not measured.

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
