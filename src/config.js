const { validatePasswordHash } = require('./password-hash');

function normalizeDashboardOrigin(value, production) {
  if (!value) return value;
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error('DWISE_DASHBOARD_ORIGIN must be a valid origin'); }
  if (production && parsed.protocol !== 'https:') throw new Error('DWISE_DASHBOARD_ORIGIN must use HTTPS in production');
  if (parsed.username || parsed.password || !['', '/'].includes(parsed.pathname) || parsed.search || parsed.hash || parsed.origin !== value.replace(/\/$/, '')) throw new Error('DWISE_DASHBOARD_ORIGIN must be a normalized origin without credentials, path, query or fragment');
  return parsed.origin;
}

function strongSessionSecret(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, 'base64url').length >= 32;
}

function loadConfig(env = process.env) {
  const parsed = {
    PORT: Number(env.PORT || 3000), NODE_ENV: env.NODE_ENV || 'development',
    DWISE_ACCESS_TOKEN: env.DWISE_ACCESS_TOKEN, DWISE_DASHBOARD_PASSWORD_HASH: env.DWISE_DASHBOARD_PASSWORD_HASH,
    DWISE_SESSION_SECRET: env.DWISE_SESSION_SECRET, DWISE_DASHBOARD_ORIGIN: env.DWISE_DASHBOARD_ORIGIN,
    ODDSRELAY_API_KEY: env.ODDSRELAY_API_KEY, DATABASE_URL: env.DATABASE_URL,
    MAX_REQUEST_COST: Number(env.MAX_REQUEST_COST || 157),
    ODDSRELAY_METADATA_ENABLED: env.ODDSRELAY_METADATA_ENABLED || 'false',
    PAID_ODDS_ENABLED: env.PAID_ODDS_ENABLED || 'false', DATABASE_PATH: env.DATABASE_PATH || './data/dwise.sqlite',
    USE_MOCK_DATA: env.USE_MOCK_DATA || 'true', ODDS_MAX_AGE_MINUTES: Number(env.ODDS_MAX_AGE_MINUTES || 30),
    SESSION_TTL_MS: 8 * 60 * 60 * 1000
  };
  if (!Number.isInteger(parsed.PORT) || parsed.PORT < 1024 || parsed.PORT > 65535) throw new Error('PORT must be between 1024 and 65535');
  if (!Number.isFinite(parsed.MAX_REQUEST_COST) || parsed.MAX_REQUEST_COST <= 0) throw new Error('MAX_REQUEST_COST must be positive');
  if (!['true', 'false'].includes(parsed.PAID_ODDS_ENABLED) || !['true', 'false'].includes(parsed.USE_MOCK_DATA)) throw new Error('Boolean configuration is invalid');
  if (parsed.MAX_REQUEST_COST > 157) throw new Error('MAX_REQUEST_COST cannot exceed the approved 157-unit limit');
  if (parsed.PAID_ODDS_ENABLED === 'true' && !parsed.ODDSRELAY_API_KEY) throw new Error('ODDSRELAY_API_KEY is required when paid odds are enabled');
  if (parsed.NODE_ENV === 'production' && !parsed.DATABASE_URL) throw new Error('DATABASE_URL is required in production; SQLite is local/test only');
  if (parsed.NODE_ENV === 'production' && env.DWISE_DASHBOARD_PASSWORD) throw new Error('Plaintext DWISE_DASHBOARD_PASSWORD is not accepted in production; use DWISE_DASHBOARD_PASSWORD_HASH');
  if (parsed.NODE_ENV === 'production' && (!parsed.DWISE_DASHBOARD_PASSWORD_HASH || !parsed.DWISE_SESSION_SECRET || !parsed.DWISE_DASHBOARD_ORIGIN)) throw new Error('DWISE_DASHBOARD_PASSWORD_HASH, DWISE_SESSION_SECRET and DWISE_DASHBOARD_ORIGIN are required in production');
  if (parsed.NODE_ENV === 'production' && !strongSessionSecret(parsed.DWISE_SESSION_SECRET)) throw new Error('DWISE_SESSION_SECRET must be at least 32 bytes of base64url random material');
  if (parsed.NODE_ENV === 'production' && !validatePasswordHash(parsed.DWISE_DASHBOARD_PASSWORD_HASH)) throw new Error('DWISE_DASHBOARD_PASSWORD_HASH is malformed or uses unsafe parameters');
  parsed.DWISE_DASHBOARD_ORIGIN = normalizeDashboardOrigin(parsed.DWISE_DASHBOARD_ORIGIN, parsed.NODE_ENV === 'production');
  return parsed;
}

module.exports = { loadConfig, normalizeDashboardOrigin, strongSessionSecret };
