# Architecture

Three pieces in one Next.js app: a commerce API, an MCP server over it, and Genie, a chat agent that is
an ordinary client of that MCP server.

```mermaid
flowchart LR
  B[Browser] -->|session cookie| W[Web routes: /api/chat, /api/cart]
  X[Claude Code, Inspector, any MCP client] -->|bearer token| M[/mcp]
  R[REST clients] -->|bearer token| A[Commerce API: /api/...]
  W --> G[Genie agent: lib/genie]
  G -->|per-request token| M
  G --> L[Gemini]
  M --> D[lib/domain: every business rule]
  A --> D
  W --> D
  D --> P[(Neon Postgres)]
```

## Layout
- `lib/domain`: all business rules. REST routes and MCP tools are thin wrappers, so no path skips a check.
- `lib/mcp`: the eight tools, their input and output schemas.
- `lib/genie`: the agent loop, the confirmation gate, chat allergies, prompt and limits.
- `lib/db`: Drizzle schema, Neon client, seed.
- `evals`: the runner, the simulated user, the judge and the saved results.

## Data model

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ api_tokens : has
  users ||--o| carts : has
  carts ||--o{ cart_items : holds
  users ||--o{ confirmations : previewed
  confirmations ||--o| orders : becomes
  orders ||--o{ order_items : holds
  users ||--o{ chat_sessions : has
  chat_sessions ||--o{ chat_messages : holds
  restaurants ||--o{ dishes : serves
```

- `users` holds the profile: diet, allergens, unrecognised allergens, city, address, budget.
- `confirmations` holds what was shown: user, cart hash, total, address snapshot, expiry, used time.
- `orders.confirmation_id` is unique, so one confirmation can never make two orders.
- `order_items` copies name and unit price. Order status is not stored: it is computed from `placed_at`.
- `chat_messages` stores user messages, tool results and model messages; the gate reads these.
- `rate_limits` holds counters and the one-turn-per-user lock.

## Order flow

```mermaid
sequenceDiagram
  participant U as User
  participant G as Genie server
  participant M as /mcp
  participant DB as Database
  U->>G: "paneer under 300"
  G->>M: search_restaurants, add_to_cart, preview_order
  M->>DB: check diet, allergens, open, city; store confirmation
  G-->>U: summary card
  U->>G: "yes" (a later message, or the Confirm button)
  G->>G: gate: is this a yes to that preview?
  G->>M: place_order(confirmation_id)
  M->>DB: one transaction: recheck everything, consume id, create order
  Note over M,DB: above ₹2,000 the first call returns a new id and no order
```

## Why the confirmation id lives in code
A prompt is a request, not a rule. The model reads text written by strangers (dish and restaurant names)
and by the user, and either can talk it into calling `place_order`. So the order function accepts only an
id that `preview_order` wrote to the database for this user, unexpired, unused, for this exact cart and
address. An agent that skips the preview has nothing valid to send, whichever client it is.

## Decisions

### Neon WebSocket driver
`place_order` needs an interactive transaction, which the HTTP driver does not support.

### Trusting dish labels
Allergen, veg and Jain checks use the restaurant's labels, and the product says "based on restaurant labels".

- Blocked: a label that is missing, unrecognised, or contradicted by the dish name. It is stored as `null`
  and the dish is unsafe for anyone it could affect.
- An empty allergen list means "declared none".
- Not blocked: ingredients a usual recipe might contain but no label or name states (dairy in biryani,
  onion in upma or sambar).

The trade-off: if a label is wrong, an allergic or Jain user can be served that food. A strict mode based on
recipe guesses would have blocked about 60% of Jain-marked dishes, on our assumptions rather than on data.

### User allergens outside the vocabulary
Dishes are labelled for seven allergens only. A user with any other allergy (sesame, fish) cannot be served
safely, so every dish is blocked, with an explanation.

## Commerce rules
- `lib/domain/safety.ts` is the only diet and allergen check. Search, menus, the cart view, adding,
  previewing and placing all call it. No argument relaxes it; search's `diet` can only narrow.
- ETA is the slowest dish's prep time plus travel at 20 km/h, rounded up once. Search shows it per dish.
- Order status is computed from `placed_at` and the database clock. Stage lengths come from env.
- A dish from another city can be added to the cart, which then carries a `warning`; previewing and placing
  refuse it (`wrong_city`). Diet, allergen and closed-restaurant checks still apply when adding.
- Search turns diet, spice, cuisine and course words into filters and looks for the other words in names,
  dish names first. Unknown words are never dropped, so a dish that does not exist is not replaced by another.
- An empty search says why: not sold in the city, blocked for this user, only at closed restaurants, or
  removed by a named filter. "Not sold" is decided before safety and filters, so a blocked dish is never
  called unavailable. The model is told to repeat that reason, after it was seen inventing one.
- Removing a dish is always allowed, even if it has become unsafe or its restaurant has closed.
- Restaurant descriptions are never selected for any response (`restaurantColumns`).

## Ordering safety
`add_to_cart`, `preview_order` and `place_order` first lock the user's row, so one user's writes and
profile edits run one at a time. `place_order` then does all of this in one transaction:

1. Load the confirmation by id **and** user. Refuse if used, expired, or the address changed.
2. Lock the restaurant and dish rows (`FOR SHARE`) and recheck city, open status, diet and allergens.
3. Compare the cart hash (items, then prices) with the previewed one.
4. Consume the confirmation. Above ₹2,000, stop here and return a new id marked as the reconfirmation.
5. Otherwise create the order, empty the cart and retire the user's other unused confirmations.

A failed check rolls everything back. The last step means an older preview cannot order the same cart twice.

`preview_order` flags an over-budget total but `place_order` does not block it: the budget is a
preference, so asking is the agent's job. The ₹2,000 rule is enforced in code.

Genie's rule that the user must say yes in a later message is enforced in Genie's server, which checks the
stored chat history before it forwards `place_order` to MCP. The order functions know nothing about chats,
and no chat turn is accepted as a tool argument. External MCP clients get the confirmation checks only.

## Auth
- Identity comes only from `lib/http/auth.ts`: a bearer API token or the session cookie. No route takes a user id.
  A request with an `Authorization` header never falls back to the cookie.
- Passwords use scrypt (N=2^17, r=8, p=1). Session and API tokens are 256 random bits; only SHA-256 hashes are stored.
- The cookie is `__Host-`, HttpOnly, Secure, SameSite=Lax. Cookie writes also check `Origin`.
- Rate limits live in the `rate_limits` table because serverless instances share no memory. Client IP comes from
  `x-forwarded-for`, which is trustworthy on Vercel but not on a bare server.
- Login gives the same answer for an unknown email and a wrong password. Signup cannot fully hide that an email
  is taken without email verification, which we do not have; it is rate limited and the message is generic.
- `POST /api/eval/token` is public by contract, so anyone can create test users. It is limited per IP only.
- API tokens do not expire. A signed-up user can revoke all of theirs.

## MCP server
`/mcp` is a stateless Streamable HTTP endpoint with eight tools, each a thin wrapper over `lib/domain`.
Identity is the bearer token only; a session cookie is never accepted there. Failures are results with
`isError`, a stable `code` and a next step. Unexpected errors are reduced to `internal`, so no SQL or stack
leaks. Ids are checked for shape before any query, and a badly formed one reads as not found.

## Deployment
Vercel functions in Singapore (`sin1`), next to the Neon database, deployed with the CLI. The only
production variables are `DATABASE_URL`, `GOOGLE_GENERATIVE_AI_API_KEY` and `GENIE_MCP_URL`. The database pool is created once per function instance.

Measured on the live app from India, ten rounds: medians of 138 to 185 ms per tool, slowest 530 ms.
From a laptop against the same database the medians were 221 ms to 1.4 s, almost all of it round trips.

After 45 seconds, 6 minutes and 11 minutes of silence, bursts of ten concurrent calls all succeeded, with no
connection errors in the logs. The first burst after 6 minutes took 1.8 s and after 11 minutes 4.9 s.

## Genie (the chat agent)
`lib/genie` runs one turn: store the message, run the model with the tools listed by `/mcp`, store what
happened. Genie is an ordinary MCP client. It mints a token for that one request, keeps it in the server and
revokes it afterwards. The browser sends only a chat id and the new message, so it cannot rewrite history.

### Why place_order is gated in code
The model can be talked into anything, by the user or by text in the data. So the server forwards
`place_order` only if (`lib/genie/gate.ts`):
- the id came from a stored `preview_order` or `needs_reconfirmation` result of this chat,
- it is the newest one and the cart has not changed since,
- the user's current message is a later one, and
- that message is a press of that card's Confirm button, or a typed yes that is the very next message.

"Typed yes" is a word list (`lib/genie/affirm.ts`), not a judgement by the model: every word must be known,
so "yes but make it two", "do order kar do" or "ok 👎" are not yes. It fails closed; the cost is that an
unusual phrasing has to be repeated or the button used. One `place_order` per user message, so a
reconfirmation always needs a second yes. The Confirm button calls no model, so it works when the model is
rate limited.

### Allergies said in chat
The tools enforce the profile. An allergy only typed in chat would have been protected by the prompt alone,
so Genie's server also reads it from the chat's messages and checks dish labels before `add_to_cart`,
`preview_order` and `place_order`. It can only block more. It recognises phrasings such as "allergic to X",
"X allergy", "no peanuts"; "peanuts make me ill" is not recognised.

A mention it cannot read ("I have an allergy", "allergic to the sauce") holds those three calls until the
user names a food or says there is none. Naming the same unrecognised word again confirms it, and it then
blocks every dish, as on the profile.

The allergy lasts for that chat unless saved. The app offers a button to save it; it only adds, and the
server derives what to add from the stored messages. It is a button because a typed "yes" means "place the
order".

### Asking or acting
This one is the model's judgement, guided by one rule: if the message names no dish, food, cuisine, taste,
meal or price, or refers to something that is not there, ask one question; otherwise act with the profile
defaults. Acting is cheap to undo because nothing is ordered without the gate above.

### Buttons without the model
Add, − / +, Review order and Your usual post to `/api/chat/button` (`lib/genie/buttons.ts`). They call the same
`addToCart` and `previewOrder`, apply the chat-allergy check, take the same one-turn lock, and are recorded in
the chat as tool results. So the gate sees that the cart changed and drops any earlier preview, even if the
change was undone, and the model is told what was tapped, so "make it two" still refers to something. They
send the wanted quantity, not a step, so a double tap changes nothing more. They have their own, wider rate
limit; so does Confirm.

"Your usual" (`lib/domain/usual.ts`) is the restaurant and quantities ordered most often, the latest on a tie,
cancelled orders aside. Every dish is checked before any is added, and a cart holding something else is never
replaced.

### Live tracking
`/api/chat/order/{id}/stream` sends server-sent events (`lib/genie/order-stream.ts`). Each connection closes
itself after 25 s and the browser reconnects, so no function is held open for minutes. It re-reads the order
every 4 s, or at the next stage if sooner, which also catches a cancel made by another client. At DELIVERED or
CANCELLED it says so and the page closes; a later reconnect gets 204. One connection per order is shared by
everything on the page, and after repeated failures the page polls instead. A WebSocket would need a
long-lived server, which this hosting does not give.

### Voice
Speech recognition and speech output are the browser's (`components/Voice.tsx`); no audio reaches our server.
Heard text is put in the message box, never sent by itself. Hindi usually arrives in Devanagari, which the
allergy reader could not read, so the words it needs are mapped to Latin letters (`lib/genie/devanagari.ts`).
An allergy message with a word nobody mapped is treated as unreadable: nothing is ordered until it is answered.

### Choosing a dish
Search order is fixed: a dish-name match before a restaurant match, then restaurant rating, travel time and id;
inside a restaurant, dish rating, then price, then id. The model is asked to say why it picked for a broad
request, using only those real values, to name other dishes, and never to add a substitute for a named dish.
It is given the cuisines this user can actually eat in their city. These are prompt rules, not guarantees.

### Limits
Per message: 8 model steps, 60 s, 1024 output tokens, 500 characters in. Per user: one turn at a time,
15 messages in 10 minutes and 60 a day; also capped per IP. All users together: a daily cap on model calls.

### Model
`gemini-3.5-flash-lite` by default. In one tiny call `gemini-3.8-flash` took 133 s, against about 1.3 s,
and third-party reports put its free quota far lower. Google does not publish those numbers.

## Evals
`evals/run.ts` drives the same `runTurn` the web app calls, over HTTP to a locally built `/mcp`, on the test
database. Each intent gets a fresh user. A fixed simulated user says yes to any waiting preview and answers
one question. Evidence (tool results, replies, and the cart, confirmation and order rows) is saved per
intent; judging is a separate pure function with one rule per `expect` field, checking dish labels from the
raw dataset rather than with the app's own safety code. A model quota or network failure is "not run".

## Trade-offs
| Choice | Gain | Cost |
|---|---|---|
| Trust restaurant labels | Most dishes stay orderable | A wrong label reaches an allergic or Jain user |
| Unknown allergy blocks everything | Never guesses | A sesame-allergic user cannot order at all |
| Gate in Genie's server | Model cannot self-approve | External MCP clients get the confirmation checks only |
| Over-budget is asked, not blocked | The user may choose to spend more | Only Genie asks; other clients just see the flag |
| Typed yes is a word list | Fails closed | An unusual yes has to be repeated |
| Ask or act is the model's call | Handles free text | Not guaranteed; measured by evals, not proven |
| City centre instead of geocoding | No external service | ETA ignores the typed address |
| Short SSE connections | Fits serverless; survives drops | A reconnect every 25 s, one database read every 4 s |
| Browser speech | Free, no audio on our server | Differs by browser; absent in some |
| Search loads a city's dishes into memory | Simple, explains empty results | Would not scale to millions of dishes |
