# Twiggy Genie

**Live:** https://twiggy-genie-flax-two.vercel.app
**MCP endpoint:** `https://twiggy-genie-flax-two.vercel.app/mcp`

Get a test token (a fresh user each time):

```bash
curl -X POST https://twiggy-genie-flax-two.vercel.app/api/eval/token \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
```

`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. Cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.
Or open the live site and press **Try demo** to chat with Genie (English or Hinglish).

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill it in.
3. `npm run db:migrate && npm run db:seed`
4. `npm test` (no database) and `npm run test:db` (uses `TEST_DATABASE_URL`)
5. For Genie, set `GOOGLE_GENERATIVE_AI_API_KEY` (a free AI Studio key). `npm run dev` then finds its own
   `/mcp` on the local port.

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

## Get a token for MCP or the API

Test user (no account needed):

```bash
curl -X POST "$BASE_URL/api/eval/token" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
```

The response is `{"token":"..."}`. Send it as `Authorization: Bearer <token>`.

Signed-up user: `POST /api/auth/signup` or `/api/auth/login`, then `POST /api/tokens` with the session cookie.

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
