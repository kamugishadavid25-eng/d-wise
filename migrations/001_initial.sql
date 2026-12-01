CREATE TABLE IF NOT EXISTS fixtures (
  id TEXT PRIMARY KEY,
  home_team TEXT NOT NULL,
  away_team TEXT NOT NULL,
  league TEXT,
  country TEXT,
  kickoff TIMESTAMPTZ NOT NULL,
  stats_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS predictions (
  id TEXT PRIMARY KEY,
  fixture_id TEXT NOT NULL REFERENCES fixtures(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  market TEXT NOT NULL,
  selection TEXT NOT NULL,
  odds DOUBLE PRECISION NOT NULL CHECK (odds > 1),
  model_probability DOUBLE PRECISION NOT NULL CHECK (model_probability > 0 AND model_probability <= 1),
  implied_probability DOUBLE PRECISION CHECK (implied_probability IS NULL OR (implied_probability > 0 AND implied_probability <= 1)),
  fair_odds DOUBLE PRECISION CHECK (fair_odds IS NULL OR fair_odds > 0),
  ev DOUBLE PRECISION,
  confidence DOUBLE PRECISION CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  data_quality DOUBLE PRECISION CHECK (data_quality IS NULL OR (data_quality >= 0 AND data_quality <= 1)),
  virtual_stake DOUBLE PRECISION NOT NULL CHECK (virtual_stake > 0),
  decision TEXT NOT NULL CHECK (decision IN ('BET', 'NO BET')),
  prediction_at TIMESTAMPTZ NOT NULL,
  result TEXT CHECK (result IS NULL OR result IN ('WIN', 'LOSS', 'PUSH', 'VOID')),
  profit_loss DOUBLE PRECISION,
  UNIQUE (fixture_id, market, selection, prediction_at)
);

CREATE TABLE IF NOT EXISTS no_bets (
  id TEXT PRIMARY KEY,
  fixture_id TEXT REFERENCES fixtures(id) ON UPDATE CASCADE ON DELETE SET NULL,
  market TEXT,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS provider_requests (
  id BIGSERIAL PRIMARY KEY,
  provider TEXT,
  request_type TEXT,
  cost DOUBLE PRECISION,
  remaining DOUBLE PRECISION,
  status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_fixtures_kickoff ON fixtures (kickoff);
CREATE INDEX IF NOT EXISTS idx_predictions_prediction_at ON predictions (prediction_at DESC);
CREATE INDEX IF NOT EXISTS idx_predictions_result ON predictions (result);
CREATE INDEX IF NOT EXISTS idx_predictions_decision ON predictions (decision);
CREATE INDEX IF NOT EXISTS idx_no_bets_created_at ON no_bets (created_at DESC);
