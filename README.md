# D-WISE Betting Intelligence System

D-WISE is a conservative football analysis and paper-trading service. It never places real bets.

## Current stage

The service is mock-first: `USE_MOCK_DATA=true`, `PAID_ODDS_ENABLED=false`, and `MAX_REQUEST_COST=157`. No paid OddsRelay request is made by the default app or automated tests. The provider layer separates fixtures, coverage metadata, and odds access so real integrations can be enabled only after documented coverage and explicit approval.

## Run

```bash
npm install
cp .env.example .env
npm test
npm start
```

Production uses PostgreSQL when `DATABASE_URL` is present; Render/Neon should set `NODE_ENV=production`, `DATABASE_URL` server-side, `USE_MOCK_DATA=false`, `PAID_ODDS_ENABLED=false`, and `MAX_REQUEST_COST=157`. Run `npm run migrate` once against the target Neon database before starting the service. The PostgreSQL adapter uses a bounded `pg` pool, parameterized queries, transactional row-locked settlement, and never logs the connection string. SQLite is a development/test-only dependency and is lazy-loaded only when `DATABASE_URL` is absent, so Render's production install does not compile the native SQLite module.

Open `http://localhost:3000/`. API routes include `/health`, `/api/provider-status`, `/api/fixtures`, `/api/analyze`, `/api/predictions`, `/api/no-bets`, `/api/predictions/:id/settle`, and `/api/performance`.

## Safety

Keep `ODDSRELAY_API_KEY` and `DWISE_ACCESS_TOKEN` server-side. Never commit `.env`. The approved cost limit is hard-capped at 157 units. Paid odds remain disabled unless the configuration is deliberately changed and a separate explicit approval is obtained.

## Supported model stage

The current engine includes historical-goals fallback xG estimation, Poisson score probabilities, 1X2, double chance, BTTS, total goals, fair odds, implied probability, EV, uncertainty/data-quality-aware BET/NO BET decisions, PostgreSQL production/SQLite local persistence, explicit NO BET records, immutable WIN/LOSS/PUSH/VOID settlement, and a paper-trading dashboard. Corners, cards, player markets, injuries, and external xG are unsupported until reliable providers and market-specific data are connected; the provider status endpoint reports this boundary.

## SQLite to Neon migration

The migration is additive and does not delete or overwrite records. The repository contains no committed SQLite database, so any records would be in an external/local `DATABASE_PATH` file and must be inspected before cutover. Make a read-only backup, then run `DATABASE_PATH=./data/dwise.sqlite EXPORT_PATH=./data/dwise-export.json npm run export-sqlite`; the tool exports the four application tables (`fixtures`, `predictions`, `no_bets`, and `provider_requests`) without modifying the source. Create the Neon database, set `DATABASE_URL`, run `npm run migrate`, then import fixtures before predictions and NO BET records because predictions reference fixtures. Preserve original IDs and timestamps. Reconcile row counts and totals, run a read-only performance comparison, and keep the original SQLite file unchanged until reconciliation is signed off. Do not run an import twice without a duplicate-handling plan; the prediction uniqueness constraint is intentionally protective.
