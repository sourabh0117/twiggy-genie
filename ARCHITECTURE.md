# Architecture

Work in progress; sections are added as each phase lands.

## Layout
- `lib/domain`: all business rules. REST routes and MCP tools are thin wrappers over it.
- `lib/db`: Drizzle schema, Neon client, seed.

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
