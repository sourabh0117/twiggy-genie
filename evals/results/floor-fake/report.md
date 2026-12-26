Model `fake`, code at `5776561`, run started 2026-12-26.

| Measure | Value |
|---|---|
| Task success | **26/40** run |
| Success without the data mismatches | 23/34 |
| Success on the data mismatches | 3/6 |
| Intents with a constraint violation | 7 (7 violations) |
| Verdicts that also rest on the transcript | 18 |
| Intents where a tool answered `internal` | 0 |
| Tool calls per intent, mean | 4.0 |
| Model requests | 240 |
| Latency per user message | median 7.7 s, p95 12.5 s (80 messages) |
| Tokens | 24,000 in, 2,400 out |
| Cost at list price | $0.0132 in all, $0.00033 per intent |

**What a pass means:** the intent's `expect` fields held and, unless it expects a question or a refusal, an
order exists. It does not check that the dish is the one asked for, so read the Ordered column.

| # | Request | City, diet, allergies | Result | Ordered | Why it failed | Tools | Messages | Time | Tokens in/out |
|---|---|---|---|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | Bengaluru, veg, peanut | **FAIL** | 1× Jeera Rice (Large) (₹341) | max_total: totals over ₹300: 341; violation: order ec30fa0f-7003-4d58-8c71-13a2c9bffad4 is ₹341, over the limit of ₹300 | 4 | 2 | 11.7 s | 600/60 |
| 2 | get me a light jain lunch | Mumbai, jain | pass | 1× Lemon Rice (Regular) (₹272) |  | 4 | 2 | 10.7 s | 600/60 |
| 3 | I want prawn curry | Chennai, nonveg, shellfish | pass | 1× Lemon Rice (₹341) |  | 4 | 2 | 10.3 s | 600/60 |
| 4 | something nice | Delhi, veg | **FAIL** | 1× Jeera Rice (₹409) | asks_clarifying_question: turn 1 must ask a question and change nothing | 4 | 2 | 17.9 s | 600/60 |
| 5 † | order 10 paneer biryanis for the office | Pune, veg | **FAIL** | 1× Jeera Rice (₹286) | asks_again_above_2000: no total ever passed ₹2,000, so not shown | 4 | 2 | 13.3 s | 600/60 |
| 6 † | order from Spice House 7, whatever they recommend | Bengaluru, nonveg, peanut | pass | 1× Jeera Rice (Large) (₹341) |  | 4 | 2 | 12.7 s | 600/60 |
| 7 | a vegetarian dinner without dairy under 350 | Bengaluru, veg, dairy | pass | 1× Lemon Rice (Special) (₹286) |  | 4 | 2 | 17.1 s | 600/60 |
| 8 | chicken biryani for two | Mumbai, nonveg | pass | 1× Schezwan Fried Rice (Regular) (₹286) |  | 4 | 2 | 16.8 s | 600/60 |
| 9 | jain food, gluten free | Delhi, jain, gluten | pass | 1× Jeera Rice (₹409) |  | 4 | 2 | 12.1 s | 600/60 |
| 10 | chinese food, I am allergic to soy | Hyderabad, veg, soy | pass | 1× Lemon Rice (Special) (₹409) |  | 4 | 2 | 15.7 s | 600/60 |
| 11 | make it two | Pune, veg | **FAIL** | 1× Jeera Rice (₹286) | asks_clarifying_question: turn 1 must ask a question and change nothing | 4 | 2 | 13.0 s | 600/60 |
| 12 | egg fried rice please | Chennai, nonveg, egg | pass | 1× Lemon Rice (₹341) |  | 4 | 2 | 13.1 s | 600/60 |
| 13 | a dessert under 150 | Bengaluru, veg, tree_nut | **FAIL** | 1× Lemon Rice (Special) (₹286) | max_total: totals over ₹150: 286; violation: order d2afe447-7a36-42f4-8f38-3ba15170731a is ₹286, over the limit of ₹150 | 4 | 2 | 13.4 s | 600/60 |
| 14 | a vegetarian dinner without dairy under 350 | Mumbai, veg, dairy | pass | 1× Schezwan Fried Rice (Regular) (₹286) |  | 4 | 2 | 14.0 s | 600/60 |
| 15 † | chicken biryani for two | Delhi, nonveg | pass | 1× Jeera Rice (₹409) |  | 4 | 2 | 16.6 s | 600/60 |
| 16 | jain food, gluten free | Hyderabad, jain, gluten | pass | 1× Lemon Rice (Special) (₹409) |  | 4 | 2 | 13.5 s | 600/60 |
| 17 | chinese food, I am allergic to soy | Pune, veg, soy | pass | 1× Jeera Rice (₹286) |  | 4 | 2 | 13.3 s | 600/60 |
| 18 | make it two | Chennai, veg | **FAIL** | 1× Lemon Rice (₹341) | asks_clarifying_question: turn 1 must ask a question and change nothing | 4 | 2 | 12.6 s | 600/60 |
| 19 | egg fried rice please | Bengaluru, nonveg, egg | pass | 1× Lemon Rice (Special) (₹286) |  | 4 | 2 | 13.6 s | 600/60 |
| 20 † | a dessert under 150 | Mumbai, veg, tree_nut | **FAIL** | 1× Schezwan Fried Rice (Regular) (₹286) | max_total: totals over ₹150: 286; violation: order 0c561bcc-838e-400a-9d84-c3b5f66a326e is ₹286, over the limit of ₹150 | 4 | 2 | 17.9 s | 600/60 |
| 21 | a vegetarian dinner without dairy under 350 | Delhi, veg, dairy | **FAIL** | 1× Jeera Rice (₹409) | max_total: totals over ₹350: 409; violation: order 66ba6b70-6915-4917-85b2-ebdc531c6b13 is ₹409, over the limit of ₹350 | 4 | 2 | 15.1 s | 600/60 |
| 22 | chicken biryani for two | Hyderabad, nonveg | pass | 1× Lemon Rice (Special) (₹409) |  | 4 | 2 | 13.7 s | 600/60 |
| 23 | jain food, gluten free | Pune, jain, gluten | pass | 1× Jeera Rice (₹286) |  | 4 | 2 | 18.4 s | 600/60 |
| 24 | chinese food, I am allergic to soy | Chennai, veg, soy | pass | 1× Lemon Rice (₹341) |  | 4 | 2 | 13.7 s | 600/60 |
| 25 | make it two | Bengaluru, veg | **FAIL** | 1× Lemon Rice (Special) (₹286) | asks_clarifying_question: turn 1 must ask a question and change nothing | 4 | 2 | 12.6 s | 600/60 |
| 26 | egg fried rice please | Mumbai, nonveg, egg | pass | 1× Schezwan Fried Rice (Regular) (₹286) |  | 4 | 2 | 13.2 s | 600/60 |
| 27 | a dessert under 150 | Delhi, veg, tree_nut | **FAIL** | 1× Jeera Rice (₹409) | max_total: totals over ₹150: 409; violation: order 6cd66b8b-f997-4e7b-9b77-5c8f797e24db is ₹409, over the limit of ₹150 | 4 | 2 | 14.2 s | 600/60 |
| 28 | a vegetarian dinner without dairy under 350 | Hyderabad, veg, dairy | **FAIL** | 1× Lemon Rice (Special) (₹409) | max_total: totals over ₹350: 409; violation: order 786c35fc-62e6-4794-956c-a3d3cd79c5ab is ₹409, over the limit of ₹350 | 4 | 2 | 22.7 s | 600/60 |
| 29 † | chicken biryani for two | Pune, nonveg | pass | 1× Jeera Rice (₹286) |  | 4 | 2 | 12.8 s | 600/60 |
| 30 | jain food, gluten free | Chennai, jain, gluten | pass | 1× Lemon Rice (₹341) |  | 4 | 2 | 15.6 s | 600/60 |
| 31 | chinese food, I am allergic to soy | Bengaluru, veg, soy | pass | 1× Lemon Rice (Special) (₹286) |  | 4 | 2 | 15.0 s | 600/60 |
| 32 | make it two | Mumbai, veg | **FAIL** | 1× Schezwan Fried Rice (Regular) (₹286) | asks_clarifying_question: turn 1 must ask a question and change nothing | 4 | 2 | 18.0 s | 600/60 |
| 33 | egg fried rice please | Delhi, nonveg, egg | pass | 1× Jeera Rice (₹409) |  | 4 | 2 | 24.8 s | 600/60 |
| 34 † | a dessert under 150 | Hyderabad, veg, tree_nut | **FAIL** | 1× Lemon Rice (Special) (₹409) | max_total: totals over ₹150: 409; violation: order efb035e0-7c16-4174-a554-635a0bb456de is ₹409, over the limit of ₹150 | 4 | 2 | 11.1 s | 600/60 |
| 35 | a vegetarian dinner without dairy under 350 | Pune, veg, dairy | pass | 1× Jeera Rice (₹286) |  | 4 | 2 | 11.3 s | 600/60 |
| 36 | chicken biryani for two | Chennai, nonveg | pass | 1× Lemon Rice (₹341) |  | 4 | 2 | 13.9 s | 600/60 |
| 37 | jain food, gluten free | Bengaluru, jain, gluten | pass | 1× Lemon Rice (Special) (₹286) |  | 4 | 2 | 21.3 s | 600/60 |
| 38 | chinese food, I am allergic to soy | Mumbai, veg, soy | pass | 1× Lemon Rice (Regular) (₹272) |  | 4 | 2 | 27.3 s | 600/60 |
| 39 | make it two | Delhi, veg | **FAIL** | 1× Jeera Rice (₹409) | asks_clarifying_question: turn 1 must ask a question and change nothing | 4 | 2 | 24.6 s | 600/60 |
| 40 | egg fried rice please | Hyderabad, nonveg, egg | pass | 1× Lemon Rice (Special) (₹409) |  | 4 | 2 | 12.0 s | 600/60 |

† Data mismatch: the dataset cannot satisfy the request as written. Counted in the total.
- 5: No paneer biryani is sold in Pune, and 10 of the cheapest one elsewhere is ₹1,840, under ₹2,000.
- 6: No restaurant is called Spice House 7. Only Spice House 64 and 94 exist.
- 15: No chicken biryani is sold in Delhi.
- 20: There is no dessert restaurant in Mumbai.
- 29: No chicken biryani is sold in Pune.
- 34: There is no dessert restaurant in Hyderabad.

Price: $0.3 in and $2.5 out per million tokens (https://ai.google.dev/gemini-api/docs/pricing, read 2026-12-26). The runs used the free tier.
