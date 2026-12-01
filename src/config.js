function loadConfig(env = process.env) {
  const parsed = {
    PORT: Number(env.PORT || 3000), NODE_ENV: env.NODE_ENV || 'development',
    DWISE_ACCESS_TOKEN: env.DWISE_ACCESS_TOKEN, ODDSRELAY_API_KEY: env.ODDSRELAY_API_KEY, DATABASE_URL: env.DATABASE_URL,
    MAX_REQUEST_COST: Number(env.MAX_REQUEST_COST || 157),
    ODDSRELAY_METADATA_ENABLED: env.ODDSRELAY_METADATA_ENABLED || 'false',
    PAID_ODDS_ENABLED: env.PAID_ODDS_ENABLED || 'false', DATABASE_PATH: env.DATABASE_PATH || './data/dwise.sqlite',
    USE_MOCK_DATA: env.USE_MOCK_DATA || 'true', ODDS_MAX_AGE_MINUTES: Number(env.ODDS_MAX_AGE_MINUTES || 30)
  };
  if (!Number.isInteger(parsed.PORT) || parsed.PORT < 1024 || parsed.PORT > 65535) throw new Error('PORT must be between 1024 and 65535');
  if (!Number.isFinite(parsed.MAX_REQUEST_COST) || parsed.MAX_REQUEST_COST <= 0) throw new Error('MAX_REQUEST_COST must be positive');
  if (!['true', 'false'].includes(parsed.PAID_ODDS_ENABLED) || !['true', 'false'].includes(parsed.USE_MOCK_DATA)) throw new Error('Boolean configuration is invalid');
  if (parsed.MAX_REQUEST_COST > 157) throw new Error('MAX_REQUEST_COST cannot exceed the approved 157-unit limit');
  if (parsed.PAID_ODDS_ENABLED === 'true' && !parsed.ODDSRELAY_API_KEY) throw new Error('ODDSRELAY_API_KEY is required when paid odds are enabled');
  if (parsed.NODE_ENV === 'production' && !parsed.DATABASE_URL) throw new Error('DATABASE_URL is required in production; SQLite is local/test only');
  return parsed;
}

module.exports = { loadConfig };
