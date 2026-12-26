# Twiggy Genie

A food-ordering backend for six Indian cities, the same actions as MCP tools for any assistant, and Genie, a
chat agent that orders through those tools. Diet and allergy rules, and the need for a confirmation before an
order, are enforced in code. How it works: [ARCHITECTURE.md](ARCHITECTURE.md).

**Live:** https://twiggy-genie-flax-two.vercel.app (press **Try demo**; English or Hinglish)
**MCP endpoint:** `https://twiggy-genie-flax-two.vercel.app/mcp`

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

`test:db` talks to a real database, so its time depends on the distance to it: about 20 minutes from India
to Singapore. It migrates and seeds the test branch itself.

## Evals

```bash
npm run eval -- --name myrun              # all 40 intents; builds the app and reseeds the test database
npm run eval -- --name myrun --only 1,4   # some of them
npm run eval -- --name myrun --report     # rebuild the table from the saved evidence
npm run eval -- --name check --fake       # scripted model, no quota; checks the harness, not Genie
```

Results are saved in `evals/results/<name>/` after every intent. If the model's quota or the network fails,
that intent is "not run", and the same command resumes. A full run is about 250 model requests; do not run
the database tests at the same time.

## Results

RESULTS_PLACEHOLDER

## Known limits

- Allergen, veg and Jain checks trust the restaurant's labels. A wrong label can put unsafe food in a cart.
- Dishes are labelled for seven allergens. A user with any other allergy is blocked from every dish.
- Allergies typed in chat are recognised only in some phrasings, and last for that chat unless saved.
- A typed yes is a word list; an unusual phrasing is refused (the Confirm button always works).
- Outside Genie, MCP clients get the confirmation checks but not the "ask the user first" rule or the
  over-budget question.
- Whether Genie asks or acts depends on the model.
- Delivery time is measured to the city centre. There is no geocoder.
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
