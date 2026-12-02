const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const crypto = require('node:crypto');
const path = require('node:path');
const { loadConfig } = require('./src/config');
const { createProvider } = require('./src/providers');
const { createDatabase } = require('./src/database');
const { estimateXg, marketSelections, decide } = require('./src/analysis');
const { verifyPassword } = require('./src/password-hash');

const SESSION_COOKIE = '__Host-dwise_session';
const SESSION_ALGORITHM = 'sha256';
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function encode(value) { return Buffer.from(value).toString('base64url'); }
function decode(value) { return Buffer.from(value, 'base64url').toString('utf8'); }
function signSession(payload, secret) { return crypto.createHmac(SESSION_ALGORITHM, secret).update(payload).digest('base64url'); }

function createSession(config, now = Date.now()) {
  const payload = JSON.stringify({
    sid: crypto.randomBytes(16).toString('hex'),
    csrf: crypto.randomBytes(32).toString('base64url'),
    iat: now,
    exp: now + config.SESSION_TTL_MS
  });
  const encoded = encode(payload);
  return { value: `${encoded}.${signSession(encoded, config.DWISE_SESSION_SECRET)}`, csrfToken: JSON.parse(payload).csrf };
}

function readCookie(req, name) {
  const raw = req.get('cookie') || '';
  for (const part of raw.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    if (key === name) return part.slice(separator + 1).trim();
  }
  return null;
}

function readSession(req, config, now = Date.now()) {
  if (!config.DWISE_SESSION_SECRET) return null;
  const value = readCookie(req, SESSION_COOKIE);
  if (!value) return null;
  const separator = value.lastIndexOf('.');
  if (separator < 1) return null;
  const encoded = value.slice(0, separator);
  const suppliedSignature = value.slice(separator + 1);
  const expectedSignature = signSession(encoded, config.DWISE_SESSION_SECRET);
  if (!safeEqual(suppliedSignature, expectedSignature)) return null;
  try {
    const session = JSON.parse(decode(encoded));
    if (!session || typeof session.sid !== 'string' || typeof session.csrf !== 'string' || !Number.isInteger(session.exp) || now >= session.exp) return null;
    return session;
  } catch {
    return null;
  }
}

function cookieHeader(value, maxAgeSeconds) {
  const parts = [`${SESSION_COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax'];
  if (maxAgeSeconds === 0) parts.push('Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  else parts.push(`Max-Age=${maxAgeSeconds}`);
  return parts.join('; ');
}

function setSessionCookie(res, config, session) {
  res.setHeader('Set-Cookie', cookieHeader(session.value, Math.floor(config.SESSION_TTL_MS / 1000)));
}
function clearSessionCookie(res) { res.setHeader('Set-Cookie', cookieHeader('', 0)); }

function validOrigin(req, config) {
  const supplied = req.get('origin');
  return Boolean(config.DWISE_DASHBOARD_ORIGIN && supplied && supplied === config.DWISE_DASHBOARD_ORIGIN);
}

function authorizeBearer(req, config) {
  if (!config.DWISE_ACCESS_TOKEN) return false;
  const supplied = req.get('authorization') || '';
  const expected = `Bearer ${config.DWISE_ACCESS_TOKEN}`;
  return safeEqual(supplied, expected);
}

function authorized(config) {
  return (req, res, next) => {
    if (authorizeBearer(req, config)) { req.authType = 'bearer'; return next(); }
    const session = readSession(req, config);
    if (session) { req.authType = 'cookie'; req.session = session; return next(); }
    if (!config.DWISE_ACCESS_TOKEN && !config.DWISE_DASHBOARD_PASSWORD_HASH) { req.authType = 'none'; return next(); }
    return res.status(401).json({ error: 'Unauthorized' });
  };
}

function csrfProtected(config) {
  return (req, res, next) => {
    if (!STATE_CHANGING_METHODS.has(req.method) || req.authType !== 'cookie') return next();
    if (!validOrigin(req, config)) return res.status(403).json({ error: 'Forbidden' });
    const supplied = req.get('x-csrf-token') || '';
    if (!safeEqual(supplied, req.session.csrf)) return res.status(403).json({ error: 'Forbidden' });
    return next();
  };
}

function loginOrigin(config) {
  return (req, res, next) => {
    if (config.DWISE_DASHBOARD_PASSWORD_HASH && !validOrigin(req, config)) return res.status(403).json({ error: 'Forbidden' });
    next();
  };
}

function asyncRoute(handler) { return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next); }

function createApp(config, db) {
  const provider = createProvider(config), fixtures = db.fixtures, predictions = db.predictions;
  const app = express();
  app.set('trust proxy', config.NODE_ENV === 'production' ? 1 : false);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(express.json({ limit: '100kb' }));
  app.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));
  const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, skipSuccessfulRequests: true, message: { error: 'Too many login attempts' } });

  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'd-wise', mode: config.USE_MOCK_DATA === 'true' ? 'mock' : 'provider', database: db.kind, paidOddsEnabled: config.PAID_ODDS_ENABLED === 'true' }));
  app.post('/auth/login', loginLimiter, loginOrigin(config), (req, res) => {
    if (!config.DWISE_DASHBOARD_PASSWORD_HASH || !config.DWISE_SESSION_SECRET) return res.status(503).json({ error: 'Dashboard authentication is not configured' });
    if (!verifyPassword(req.body && req.body.password, config.DWISE_DASHBOARD_PASSWORD_HASH)) return res.status(401).json({ error: 'Invalid dashboard credentials' });
    const session = createSession(config);
    setSessionCookie(res, config, session);
    res.json({ authenticated: true });
  });
  app.post('/auth/logout', authorized(config), csrfProtected(config), (req, res) => { clearSessionCookie(res); res.json({ authenticated: false }); });
  app.get('/auth/session', authorized(config), (req, res) => res.json({ authenticated: true, authType: req.authType, csrfToken: req.authType === 'cookie' ? req.session.csrf : null }));

  app.get('/quote', authorized(config), (_req, res) => res.status(403).json({ status: 'DISABLED', reason: 'Paid OddsRelay quote calls are disabled until explicit approval', max_allowed_cost: config.MAX_REQUEST_COST, odds_fetched: false }));
  app.get('/check-cost', authorized(config), (_req, res) => res.json({ status: 'NOT_FETCHED', reason: 'No OddsRelay request made; metadata/coverage must be verified first', max_allowed_cost: config.MAX_REQUEST_COST, odds_fetched: false }));
  app.get('/odds', authorized(config), (req, res) => res.status(403).json({ status: 'WAITING_FOR_APPROVAL', message: 'Explicit approval and PAID_ODDS_ENABLED=true are required before any paid request', confirm_received: req.query.confirm === 'yes', max_allowed_cost: config.MAX_REQUEST_COST, odds_fetched: false }));
  app.get('/api/provider-status', authorized(config), asyncRoute(async (_req, res) => res.json(await provider.getCoverage())));
  app.get('/api/fixtures', authorized(config), asyncRoute(async (_req, res) => res.json({ fixtures: await fixtures.list(), source: provider.name })));
  app.post('/api/fixtures/refresh', authorized(config), csrfProtected(config), asyncRoute(async (_req, res) => { const fresh = await provider.getFixtures(); await Promise.all(fresh.map(f => fixtures.upsert(f))); res.json({ refreshed: fresh.length, fixtures: await fixtures.list(), source: provider.name }); }));
  app.post('/api/analyze', authorized(config), csrfProtected(config), (req, res) => { const f = req.body.fixture; const odds = req.body.odds || {}; if (!f || !f.id || !f.stats) return res.status(400).json({ error: 'fixture with id and stats is required' }); const xg = estimateXg(f.stats); const selections = marketSelections(xg).map(s => { const odd = Number(odds[`${s.market}:${s.selection}`]); const result = Number.isFinite(odd) ? decide({ probability: s.probability, odds: odd, dataQuality: xg.quality, uncertainty: 0.02 }) : { decision: 'NO BET', reason: 'No bookmaker odds supplied', fairOdds: s.fairOdds, impliedProbability: null, ev: null }; return { ...s, odds: Number.isFinite(odd) ? odd : null, ...result }; }); res.json({ fixture: f, xg, selections }); });
  app.post('/api/predictions', authorized(config), csrfProtected(config), asyncRoute(async (req, res) => { const p = req.body; if (!p.fixtureId || !p.market || !p.selection || !(p.odds > 1) || !(p.modelProbability > 0) || !(p.virtualStake > 0)) return res.status(400).json({ error: 'fixtureId, market, selection, odds, modelProbability and virtualStake are required' }); const row = { id: crypto.randomUUID(), fixtureId: p.fixtureId, market: p.market, selection: p.selection, odds: p.odds, modelProbability: p.modelProbability, impliedProbability: p.impliedProbability || 1 / p.odds, fairOdds: p.fairOdds || 1 / p.modelProbability, ev: p.ev ?? p.modelProbability * p.odds - 1, confidence: p.confidence ?? 0, dataQuality: p.dataQuality ?? 0, virtualStake: p.virtualStake, decision: 'BET', predictionAt: new Date().toISOString() }; try { await predictions.add(row); res.status(201).json(row); } catch { res.status(409).json({ error: 'Duplicate prediction' }); } }));
  app.post('/api/no-bets', authorized(config), csrfProtected(config), asyncRoute(async (req, res) => { const n = req.body; if (!n.fixtureId || !n.reason) return res.status(400).json({ error: 'fixtureId and reason are required' }); const row = { id: crypto.randomUUID(), fixtureId: n.fixtureId, market: n.market || 'UNSPECIFIED', reason: String(n.reason).slice(0, 500), createdAt: new Date().toISOString() }; await predictions.noBet(row); res.status(201).json(row); }));
  app.post('/api/predictions/:id/settle', authorized(config), csrfProtected(config), asyncRoute(async (req, res) => { if (!['WIN', 'LOSS', 'PUSH', 'VOID'].includes(req.body.result)) return res.status(400).json({ error: 'result must be WIN, LOSS, PUSH or VOID' }); try { const row = await db.settle(req.params.id, req.body.result); if (!row) return res.status(404).json({ error: 'Prediction not found' }); res.json(row); } catch (error) { res.status(409).json({ error: error.message }); } }));
  app.get('/api/predictions', authorized(config), asyncRoute(async (_req, res) => res.json({ predictions: await predictions.list(), noBets: await predictions.listNoBets() })));
  app.get('/api/performance', authorized(config), asyncRoute(async (_req, res) => res.json(await db.performance())));
  app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use((err, _req, res, _next) => { console.error(JSON.stringify({ error: err.message, time: new Date().toISOString() })); res.status(500).json({ error: 'Internal server error' }); });
  return app;
}

const config = loadConfig();
const db = createDatabase(config);
const app = createApp(config, db);
async function bootstrap() { await db.migrate(); const server = app.listen(config.PORT, () => console.log(`D-WISE listening on ${config.PORT}`)); const shutdown = async () => { server.close(async () => { await db.close(); process.exit(0); }); }; process.once('SIGTERM', shutdown); process.once('SIGINT', shutdown); return server; }
if (require.main === module) bootstrap().catch(error => { console.error(`D-WISE startup failed: ${error.message}`); process.exitCode = 1; });
module.exports = { app, config, db, createApp, bootstrap, createSession, readSession, authorized, csrfProtected, SESSION_COOKIE };
