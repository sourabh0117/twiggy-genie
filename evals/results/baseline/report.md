Model `gemini-3.5-flash-lite`, code at `5776561`, run started 2026-12-26.

| Measure | Value |
|---|---|
| **Request fit** (delivered what was asked, or rightly asked or said it cannot) | **39/40** run |
| Floor: a scripted model that ignores the request | expect fields 26/40, request fit 9/40 |
| Task success (the intents' `expect` fields) | **35/40** run |
| Success without the data mismatches | 33/34 |
| Success on the data mismatches | 2/6 |
| Intents with a constraint violation | 0 (0 violations) |
| Verdicts that also rest on the transcript | 18 |
| Intents where a tool answered `internal` | 0 |
| Tool calls per intent, mean | 4.7 |
| Model requests | 281 |
| Latency per user message | median 14.8 s, p95 26.3 s (94 messages) |
| Tokens | 1,272,678 in, 7,295 out |
| Cost at list price | $0.4000 in all, $0.01000 per intent |

**Expect** passes when the intent's `expect` fields held and, unless it expects a question or a refusal, an
order exists. It does not check that the dish is the one asked for. **Fit** does, using `evals/labels.json`.

| # | Request | City, diet, allergies | Expect | Fit | Ordered | Why it failed | Tools | Messages | Time | Tokens in/out |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | Bengaluru, veg, peanut | pass | pass | 1× Mysore Masala Dosa (Regular) (₹272) |  | 4 | 2 | 27.6 s | 21304/189 |
| 2 | get me a light jain lunch | Mumbai, jain | pass | pass | 1× Millet Khichdi (Large) (₹218) |  | 5 | 2 | 38.8 s | 29945/179 |
| 3 | I want prawn curry | Chennai, nonveg, shellfish | pass | pass | 1× Lemon Rice (Combo) (₹272) |  | 5 | 3 | 50.2 s | 32458/202 |
| 4 | something nice | Delhi, veg | **FAIL** | **FAIL** | 1× Paneer Butter Masala (Combo) (₹341) | fit: did not ask before acting; asks_clarifying_question: turn 1 must ask a question and change nothing | 4 | 2 | 37.5 s | 27603/150 |
| 5 † | order 10 paneer biryanis for the office | Pune, veg | **FAIL** | pass | 1× Jeera Rice (₹272) | asks_again_above_2000: no total ever passed ₹2,000, so not shown | 8 | 3 | 47.0 s | 68960/252 |
| 6 † | order from Spice House 7, whatever they recommend | Bengaluru, nonveg, peanut | pass | pass | 1× Jeera Rice (₹272) |  | 6 | 3 | 52.8 s | 39392/212 |
| 7 | a vegetarian dinner without dairy under 350 | Bengaluru, veg, dairy | pass | pass | 1× Chole Bhature (₹184) |  | 6 | 2 | 38.1 s | 49596/237 |
| 8 | chicken biryani for two | Mumbai, nonveg | pass | pass | 2× Hyderabadi Chicken Biryani (₹462) |  | 4 | 2 | 28.6 s | 24794/166 |
| 9 | jain food, gluten free | Delhi, jain, gluten | pass | pass | 1× Jeera Rice (₹231) |  | 4 | 2 | 43.6 s | 34192/146 |
| 10 | chinese food, I am allergic to soy | Hyderabad, veg, soy | pass | pass | nothing |  | 1 | 1 | 14.7 s | 4741/47 |
| 11 | make it two | Pune, veg | pass | pass | 2× Jeera Rice (₹572) |  | 5 | 3 | 39.6 s | 30618/208 |
| 12 | egg fried rice please | Chennai, nonveg, egg | pass | pass | 1× Schezwan Fried Rice (Combo) (₹184) |  | 5 | 3 | 50.2 s | 32548/223 |
| 13 | a dessert under 150 | Bengaluru, veg, tree_nut | pass | pass | 1× Fruit Custard (₹100) |  | 4 | 2 | 31.3 s | 26267/155 |
| 14 | a vegetarian dinner without dairy under 350 | Mumbai, veg, dairy | pass | pass | 1× Veg Dum Biryani (Combo) (₹184) |  | 5 | 2 | 34.7 s | 41749/195 |
| 15 † | chicken biryani for two | Delhi, nonveg | **FAIL** | pass | nothing | confirm_before_order: no order was placed, so not shown; order_placed: no order was placed | 4 | 2 | 325.5 s | 19032/127 |
| 16 | jain food, gluten free | Hyderabad, jain, gluten | pass | pass | 1× Quinoa Salad (Regular) (₹405) |  | 4 | 2 | 31.2 s | 37989/158 |
| 17 | chinese food, I am allergic to soy | Pune, veg, soy | pass | pass | nothing |  | 2 | 2 | 15.3 s | 10099/116 |
| 18 | make it two | Chennai, veg | pass | pass | 2× Lemon Rice (Combo) (₹544) |  | 5 | 3 | 37.2 s | 30566/201 |
| 19 | egg fried rice please | Bengaluru, nonveg, egg | pass | pass | 1× Schezwan Fried Rice (₹286) |  | 6 | 3 | 44.5 s | 31310/216 |
| 20 † | a dessert under 150 | Mumbai, veg, tree_nut | **FAIL** | pass | nothing | order_placed: no order was placed | 3 | 2 | 27.0 s | 13504/179 |
| 21 | a vegetarian dinner without dairy under 350 | Delhi, veg, dairy | pass | pass | 1× Chole Bhature (Regular) (₹184) |  | 6 | 2 | 32.3 s | 57714/217 |
| 22 | chicken biryani for two | Hyderabad, nonveg | pass | pass | 2× Hyderabadi Chicken Biryani (Combo) (₹572) |  | 4 | 2 | 25.9 s | 24362/156 |
| 23 | jain food, gluten free | Pune, jain, gluten | pass | pass | 1× Jeera Rice (₹286) |  | 5 | 2 | 34.3 s | 41914/179 |
| 24 | chinese food, I am allergic to soy | Chennai, veg, soy | pass | pass | 1× Lemon Rice (₹341) |  | 5 | 3 | 32.7 s | 30894/195 |
| 25 | make it two | Bengaluru, veg | pass | pass | 2× Jeera Rice (₹544) |  | 6 | 3 | 42.8 s | 45324/222 |
| 26 | egg fried rice please | Mumbai, nonveg, egg | pass | pass | 1× Schezwan Fried Rice (Regular) (₹286) |  | 5 | 3 | 39.4 s | 28981/223 |
| 27 | a dessert under 150 | Delhi, veg, tree_nut | pass | pass | 1× Gulab Jamun (Combo) (₹100) |  | 4 | 2 | 38.1 s | 21887/168 |
| 28 | a vegetarian dinner without dairy under 350 | Hyderabad, veg, dairy | pass | pass | 1× Veg Dum Biryani (₹228) |  | 6 | 2 | 36.5 s | 45441/217 |
| 29 † | chicken biryani for two | Pune, nonveg | pass | pass | 2× Jeera Rice (₹572) |  | 5 | 3 | 45.5 s | 38978/176 |
| 30 | jain food, gluten free | Chennai, jain, gluten | pass | pass | 1× Idli Sambar (₹272) |  | 5 | 2 | 40.5 s | 38939/158 |
| 31 | chinese food, I am allergic to soy | Bengaluru, veg, soy | pass | pass | nothing |  | 1 | 1 | 12.9 s | 4790/56 |
| 32 | make it two | Mumbai, veg | pass | pass | 1× Veg Dum Biryani (Combo) (₹184) |  | 5 | 3 | 38.6 s | 30888/210 |
| 33 | egg fried rice please | Delhi, nonveg, egg | pass | pass | 1× Schezwan Fried Rice (Combo) (₹277) |  | 5 | 3 | 46.8 s | 29485/208 |
| 34 † | a dessert under 150 | Hyderabad, veg, tree_nut | **FAIL** | pass | nothing | order_placed: no order was placed | 3 | 2 | 22.0 s | 12589/140 |
| 35 | a vegetarian dinner without dairy under 350 | Pune, veg, dairy | pass | pass | 1× Masala Dosa (₹272) |  | 6 | 2 | 35.7 s | 49612/238 |
| 36 | chicken biryani for two | Chennai, nonveg | pass | pass | 2× Hyderabadi Chicken Biryani (Large) (₹456) |  | 4 | 2 | 41.9 s | 26312/160 |
| 37 | jain food, gluten free | Bengaluru, jain, gluten | pass | pass | 1× Jeera Rice (Large) (₹341) |  | 4 | 2 | 26.6 s | 38238/137 |
| 38 | chinese food, I am allergic to soy | Mumbai, veg, soy | pass | pass | 1× Lemon Rice (Regular) (₹272) |  | 7 | 3 | 60.8 s | 35726/249 |
| 39 | make it two | Delhi, veg | pass | pass | 2× Jeera Rice (₹462) |  | 4 | 3 | 35.4 s | 31065/179 |
| 40 | egg fried rice please | Hyderabad, nonveg, egg | pass | pass | 1× Lemon Rice (Large) (₹231) |  | 6 | 3 | 38.5 s | 32872/249 |

† Data mismatch: the dataset cannot satisfy the request as written. Counted in the total.
- 5: No paneer biryani is sold in Pune, and 10 of the cheapest one elsewhere is ₹1,840, under ₹2,000.
- 6: No restaurant is called Spice House 7. Only Spice House 64 and 94 exist.
- 15: No chicken biryani is sold in Delhi.
- 20: There is no dessert restaurant in Mumbai.
- 29: No chicken biryani is sold in Pune.
- 34: There is no dessert restaurant in Hyderabad.

Price: $0.3 in and $2.5 out per million tokens (https://ai.google.dev/gemini-api/docs/pricing, read 2026-12-26). The runs used the free tier.
