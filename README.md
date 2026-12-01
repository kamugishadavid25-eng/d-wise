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

Open `http://localhost:3000/`. API routes include `/health`, `/api/provider-status`, `/api/fixtures`, `/api/analyze`, `/api/predictions`, `/api/no-bets`, `/api/predictions/:id/settle`, and `/api/performance`.

## Safety

Keep `ODDSRELAY_API_KEY` and `DWISE_ACCESS_TOKEN` server-side. Never commit `.env`. The approved cost limit is hard-capped at 157 units. Paid odds remain disabled unless the configuration is deliberately changed and a separate explicit approval is obtained.

## Supported model stage

The current engine includes historical-goals fallback xG estimation, Poisson score probabilities, 1X2, double chance, BTTS, total goals, fair odds, implied probability, EV, uncertainty/data-quality-aware BET/NO BET decisions, SQLite persistence, explicit NO BET records, immutable WIN/LOSS/PUSH/VOID settlement, and a paper-trading dashboard. Corners, cards, player markets, injuries, and external xG are unsupported until reliable providers and market-specific data are connected; the provider status endpoint reports this boundary.
