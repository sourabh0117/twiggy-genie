# Twiggy Genie

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill it in.
3. `npm run db:migrate && npm run db:seed`
4. `npm test` (no database) and `npm run test:db` (uses `TEST_DATABASE_URL`)
