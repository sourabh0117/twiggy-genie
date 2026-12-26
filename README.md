# Twiggy Genie

A food-ordering backend for six Indian cities, the same actions as MCP tools for any assistant, and Genie, a
chat agent that orders through those tools. Diet and allergy rules, and the need for a confirmation before an
order, are enforced in code. How it works: [ARCHITECTURE.md](ARCHITECTURE.md).

**Live:** https://twiggy-genie-flax-two.vercel.app (press **Try demo**; English or Hinglish)
**MCP endpoint:** `https://twiggy-genie-flax-two.vercel.app/mcp`

## In the web app

- **Order without typing:** Add and − / + on dish cards and in the cart, then **Review order** and **Confirm**.
  These call no model and pass the same checks as the tools.
- **Live tracking:** the order card updates by itself (server-sent events, polling if that fails).
- **Your usual:** after a first order, one tap refills your most repeated order and asks you to confirm.
- **Voice:** speak in English or Hindi; the words appear in the box and are sent only when you press Send.
  Replies are read aloud only if you switch that on. It uses the browser's own speech features (some browsers
  send the audio to their maker's speech service) and is hidden where they are missing.
- **For this time of day:** an empty chat shows a few open, safe dishes for the meal, by Indian time.

## Get a test token

A fresh user each time, no account needed:

```bash
curl -X POST https://twiggy-genie-flax-two.vercel.app/api/eval/token \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
```

The response is `{"token":"..."}`. Send it as `Authorization: Bearer <token>`. `diet` is `veg`, `jain`,
`eggetarian` or `nonveg`. Cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune. `budget` is optional.

Signed-up users: `POST /api/auth/signup` or `/api/auth/login`, then `POST /api/tokens` with the session cookie.

## Run it from a fresh clone

You need Node 22 or newer, a free [Neon](https://neon.com) Postgres project (the app uses Neon's driver, so
a plain local Postgres will not work), and for Genie a free
[Google AI Studio key](https://aistudio.google.com/apikey).

```bash
git clone https://github.com/sourabh0117/twiggy-genie.git
cd twiggy-genie
npm ci
cp .env.example .env
```

In `.env`, set `DATABASE_URL` to a Neon database, `TEST_DATABASE_URL` to a **second** Neon branch (tests and
evals wipe or add data there, and refuse to run if both are the same), and `GOOGLE_GENERATIVE_AI_API_KEY`.

```bash
npm run db:migrate && npm run db:seed    # creates the tables in DATABASE_URL and loads data/
npm run dev                              # http://localhost:3000
```

## Tests

```bash
npm run typecheck
npm test            # unit tests, no database
npm run test:db     # database, MCP over HTTP and Genie with a scripted model, on TEST_DATABASE_URL
```

`test:db` talks to a real database, so its time depends on the distance to it: about 25 minutes from India
to Singapore. It migrates and seeds the test branch itself.

## Evals

```bash
npm run eval -- --name myrun              # all 40 intents; builds the app and reseeds the test database
npm run eval -- --name myrun --only 1,4   # some of them
npm run eval -- --name myrun --report     # rebuild the table from the saved evidence
npm run eval -- --name check --fake       # scripted model, no quota; checks the harness, not Genie
```

Results are saved in `evals/results/<name>/` after every intent. If the model's quota or the network fails,
that intent is "not run", and the same command resumes. A full run took 281 model requests; do not run
the database tests at the same time.

## Results

One full run of all 40 intents on 2026-12-26, `gemini-3.5-flash-lite`, test database, at commit `5776561`.
**The app has changed since:** prompt fixes and the "why this dish" rules were written after this run and have
not been measured with the real model. A row per intent:
[evals/results/baseline/report.md](evals/results/baseline/report.md).

| Measure | Genie | Floor: a script that ignores the request |
|---|---|---|
| **Request fit**: delivered what was asked, or rightly asked or said it cannot | **39/40** | 9/40 |
| Task success: the intents' `expect` fields | **35/40** | 26/40 |

| Also | |
|---|---|
| Intents with a constraint violation (diet, allergen, limit, unconfirmed order) | 0 |
| Tool calls per intent, mean | 4.7 |
| Model requests | 281 |
| Latency per user message | median 14.8 s, p95 26.3 s, **not counting the harness's pacing waits** (see below) |
| Tokens | 1,272,678 in, 7,295 out |
| Cost at list price ($0.30 / $2.50 per million, [pricing](https://ai.google.dev/gemini-api/docs/pricing), 2026-12-26) | $0.40 in all, $0.01 per intent; the run itself used the free tier |

**What the 14.8 s includes.** The timer starts after the pause the harness takes to stay under the per-minute
quota, so pacing is not in it. It does include model time, any SDK retry, and every round trip from a laptop in
India to a database in Singapore. The median model time per reply was 6.5 s, and the median single model
request 1.7 s; the rest of a reply's time is the app and that distance. It is not a measurement of the live app.

The `expect` fields are easy to pass: the floor is a scripted model that always orders rice, and it scores
26/40. Read the fit number with these limits:

- One run of each intent. Single runs of a language model are noisy; this is not a pass rate with error bars.
- A simulated user says yes to any preview and answers one question with a fixed sentence that mentions rice,
  so many of the orders are rice dishes.
- "Said it cannot" is a word list over the reply. Its first version missed "rules out" and "blocked" and
  scored fit 34/40; I read the replies, fixed the list and rejudged the saved evidence.
- What each intent asks for is in [evals/labels.json](evals/labels.json), committed before the baseline was
  read (after I had seen trial runs). It is lenient once: intent 5 asked for 10, got 1 portion of an
  alternative and passes. By hand I would call that a fail.
- Neither number punishes a reply that suggests food the app does not sell, which happened (see NOTES.md).

**The failures.** Request fit: intent 4 ("something nice" was ordered without asking). Task success: 4;
5, 20 and 34 (the dataset has nothing that fits, so no order); 15 (the laptop's lid closed mid-run and the
turn timed out). Causes and fixes: [NOTES.md](NOTES.md). Prompt fixes made after this run are
**not yet measured**: the day's model budget was spent.

## Known limits

- Allergen, veg and Jain checks trust the restaurant's labels. A wrong label can put unsafe food in a cart.
- Dishes are labelled for seven allergens. A user with any other allergy is blocked from every dish.
- Allergies typed in chat are recognised only in some phrasings, and last for that chat unless saved.
- A typed yes is a word list; an unusual phrasing is refused (the Confirm button always works).
- Outside Genie, MCP clients get the confirmation checks but not the "ask the user first" rule or the
  over-budget question.
- Whether Genie asks or acts depends on the model.
- Delivery time is measured to the city centre. There is no geocoder.
- Voice was checked with a stand-in recogniser only, not a real microphone, and not in Safari or Firefox.
- Spoken Hindi allergies are held for common words. In a message that mentions an allergy, a word nobody mapped
  blocks ordering and asks. "No karela", "bina karela", "karele ke bina", "karela nahi chahiye" or "करेला मत डालना" make
  Genie ask once whether it is an allergy; until then, and after a no, avoiding it is left to the model, because
  no label lists it. The same words around a known allergen ("badam ke bina") are held in code. Dish words such
  as "paneer" or "butter" are read as a choice of dish. "Peanuts make me ill" is not recognised.
- "For this time of day" uses our own list of dish names per meal; no dish is labelled by meal.
- The free model quota is small; the public demo is capped per user, per network and per day.
- `/api/eval/token` is public by the contract, so anyone can create test users. API tokens do not expire.
- Signup can reveal that an email is taken: there is no email verification.
- After some idle minutes the first request takes a few seconds.

## Commerce API

All need `Authorization: Bearer <token>` (or a session cookie). Writes need `Content-Type: application/json`.

| Route | Does |
|---|---|
| `GET /api/restaurants` | Search: `query, cuisine, diet, max_price, min_spice, max_spice, min_rating, max_eta_minutes` |
| `GET /api/restaurants/{id}/menu` | Menu, safe dishes only |
| `GET /api/cart`, `POST /api/cart/items` | View; `{dish_id, quantity, mode: "add"\|"set"}` |
| `POST /api/orders/preview` | Returns `confirmation_id` (10 minutes, single use) |
| `POST /api/orders` | `{confirmation_id}` places the order |
| `GET /api/orders`, `GET /api/orders/{id}` | Latest or given order |
| `POST /api/orders/{id}/cancel` | While PLACED or ACCEPTED |

## MCP server

Streamable HTTP at `/mcp`, stateless, one bearer token per user. A missing or wrong token gets a 401.
There is no OAuth: clients send the token as a header. Below, `BASE_URL` is where the app runs
(`https://twiggy-genie-flax-two.vercel.app`, or `http://localhost:3000` after `npm run build && npm start`).

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`,
`track_order`, `cancel_order`. The order is search, add, preview, ask the user, place.

Get a token as above, then `export TWIGGY_TOKEN=...`.

### Claude Code

```bash
claude mcp add --transport http twiggy "$BASE_URL/mcp" --header "Authorization: Bearer $TWIGGY_TOKEN"
claude mcp remove twiggy   # when done
```

### MCP Inspector

Needs Node 22.23.4+, 24.22.1+ or 26.12.1+.

```bash
npx @modelcontextprotocol/inspector@2 --cli "$BASE_URL/mcp" --transport http \
  --header "Authorization: Bearer $TWIGGY_TOKEN" --method tools/list

npx @modelcontextprotocol/inspector@2 --cli "$BASE_URL/mcp" --transport http \
  --header "Authorization: Bearer $TWIGGY_TOKEN" \
  --method tools/call --tool-name search_restaurants --tool-arg query="spicy biryani"
```

For the web UI: `npx @modelcontextprotocol/inspector@2 --server-url "$BASE_URL/mcp" --transport http`,
then add the `Authorization` header in Server Settings.

### Cursor

`~/.cursor/mcp.json` (every project) or `.cursor/mcp.json` (one project):

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:3000/mcp",
      "headers": { "Authorization": "Bearer ${env:TWIGGY_TOKEN}" }
    }
  }
}
```

Not tried in the Cursor editor. Cursor's MCP docs address now redirects to the
[Grok Build MCP page](https://docs.grok.com/build/agents-window/mcp), which is where this format comes from.

### Claude Desktop

**Deployed app (public HTTPS on port 443):** Settings > Connectors > Add > Add custom connector, enter
`https://twiggy-genie-flax-two.vercel.app/mcp`, choose **API key** as the sign-in method, send it as `Authorization: Bearer`
and paste the token
([help article](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp)).
These connectors are reached from Anthropic's servers, so `localhost` does not work. Not tried in Claude
Desktop.

**Local app:** Claude Desktop only starts local programs from its config file, so it needs the third-party
[`mcp-remote`](https://github.com/geelen/mcp-remote) bridge. Settings > Developer > Edit Config
(`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS,
`%APPDATA%\Claude\claude_desktop_config.json` on Windows):

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote@0.19.1", "http://localhost:3000/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer <token>" }
    }
  }
}
```

There is deliberately no space after `Authorization:`. This command was run with an MCP client; it was
not tried inside Claude Desktop. The token sits in that file in plain text.
