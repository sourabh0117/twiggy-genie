# Twiggy Genie

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill it in.
3. `npm run db:migrate && npm run db:seed`
4. `npm test` (no database) and `npm run test:db` (uses `TEST_DATABASE_URL`)

## Get a token for MCP or the API

Test user (no account needed):

```bash
curl -X POST "$BASE_URL/api/eval/token" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
```

The response is `{"token":"..."}`. Send it as `Authorization: Bearer <token>`.

Signed-up user: `POST /api/auth/signup` or `/api/auth/login`, then `POST /api/tokens` with the session cookie.
