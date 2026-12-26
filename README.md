# Twiggy Genie

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill it in.
3. `npm run db:migrate && npm run db:seed`
4. `npm test` (no database) and `npm run test:db` (uses `TEST_DATABASE_URL`)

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
