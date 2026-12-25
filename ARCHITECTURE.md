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
