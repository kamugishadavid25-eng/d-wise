const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createApp, createSession, readSession, SESSION_COOKIE } = require('../server');
const { hashPassword, verifyPassword } = require('../src/password-hash');
const { loadConfig } = require('../src/config');

const PASSWORD = 'correct horse battery staple';
const ORIGIN = 'http://localhost:3000';
const ACCESS_TOKEN = 'api-token-for-tests';

function config(overrides = {}) {
  return {
    NODE_ENV: 'test', USE_MOCK_DATA: 'true', PAID_ODDS_ENABLED: 'false', MAX_REQUEST_COST: 157,
    DWISE_ACCESS_TOKEN: ACCESS_TOKEN, DWISE_DASHBOARD_PASSWORD_HASH: hashPassword(PASSWORD),
    DWISE_SESSION_SECRET: 'test-session-secret', DWISE_DASHBOARD_ORIGIN: ORIGIN,
    SESSION_TTL_MS: 8 * 60 * 60 * 1000, ...overrides
  };
}

function fakeDb() {
  const state = { writes: 0 };
  return {
    state,
    kind: 'postgres',
    fixtures: { upsert: async () => { state.writes += 1; return 1; }, list: async () => [] },
    predictions: { add: async row => row, noBet: async row => row, list: async () => [], listNoBets: async () => [] },
    performance: async () => ({ settled: 0, stake: 0, profit: 0, roi: null, officialPredictions: 0, noBets: 0 }),
    settle: async () => null
  };
}

async function start(overrides = {}) {
  const db = fakeDb();
  const server = createApp(config(overrides), db).listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  return { server, db, url: `http://127.0.0.1:${server.address().port}` };
}

function setCookie(response) {
  const values = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [response.headers.get('set-cookie')];
  return values[0].split(';')[0];
}
function requestOptions(cookie, csrfToken, extra = {}) {
  return { headers: { cookie, origin: ORIGIN, ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}), ...(extra.headers || {}) }, ...extra, headers: { cookie, origin: ORIGIN, ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}), ...(extra.headers || {}) } };
}
async function login(url) {
  const response = await fetch(`${url}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) });
  assert.equal(response.status, 200);
  const cookie = setCookie(response);
  const session = await fetch(`${url}/auth/session`, { headers: { cookie } });
  assert.equal(session.status, 200);
  return { cookie, csrfToken: (await session.json()).csrfToken };
}
async function stop(server) { await new Promise(resolve => server.close(resolve)); }

test('scrypt hashes verify and malformed or unsafe hashes are rejected', () => {
  const encoded = hashPassword(PASSWORD);
  assert.match(encoded, /^scrypt\$/);
  assert.equal(verifyPassword(PASSWORD, encoded), true);
  assert.equal(verifyPassword('wrong password', encoded), false);
  assert.equal(verifyPassword(PASSWORD, `${encoded}tampered`), false);
  const parts = encoded.split('$');
  assert.equal(verifyPassword(PASSWORD, ['scrypt', '1048576', '8', '1', parts[4], parts[5]].join('$')), false);
  assert.equal(verifyPassword(PASSWORD, ['scrypt', '16384', '8', '1', 'short', parts[5]].join('$')), false);
});

test('session expiry is enforced server-side at exactly eight hours and expired cookies return 401', async () => {
  const cfg = config();
  const now = 1_700_000_000_000;
  const session = createSession(cfg, now);
  assert.equal(JSON.parse(Buffer.from(session.value.split('.')[0], 'base64url').toString()).exp, now + 8 * 60 * 60 * 1000);
  const { server, url } = await start();
  try {
    const expired = createSession(cfg, Date.now() - cfg.SESSION_TTL_MS - 1);
    const response = await fetch(`${url}/api/performance`, { headers: { cookie: `${SESSION_COOKIE}=${expired.value}` } });
    assert.equal(response.status, 401);
  } finally { await stop(server); }
});

test('login rejects missing, null, and incorrect Origin values', async () => {
  const { server, url } = await start();
  try {
    for (const origin of [undefined, 'null', 'https://evil.example']) {
      const headers = { 'content-type': 'application/json' };
      if (origin !== undefined) headers.origin = origin;
      const response = await fetch(`${url}/auth/login`, { method: 'POST', headers, body: JSON.stringify({ password: PASSWORD }) });
      assert.equal(response.status, 403);
    }
  } finally { await stop(server); }
});

test('dashboard login issues a secure HttpOnly session and exposes only CSRF metadata', async () => {
  const { server, url } = await start();
  try {
    const loginResponse = await fetch(`${url}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) });
    assert.equal(loginResponse.status, 200);
    const cookie = setCookie(loginResponse);
    assert.match(cookie, new RegExp(`^${SESSION_COOKIE}=`));
    const setCookieHeader = loginResponse.headers.get('set-cookie') || loginResponse.headers.getSetCookie().join(';');
    assert.match(setCookieHeader, /HttpOnly/);
    assert.match(setCookieHeader, /Secure/);
    assert.match(setCookieHeader, /SameSite=Lax/);
    const session = await fetch(`${url}/auth/session`, { headers: { cookie } });
    assert.equal(session.status, 200);
    const body = await session.json();
    assert.equal(body.authenticated, true);
    assert.equal(typeof body.csrfToken, 'string');
    assert.equal(JSON.stringify(body).includes(PASSWORD), false);
  } finally { await stop(server); }
});

test('invalid signatures, cookie tampering, and rotated session secrets are rejected', async () => {
  const { server, url } = await start();
  try {
    const { cookie } = await login(url);
    const tampered = `${cookie.slice(0, -1)}${cookie.endsWith('a') ? 'b' : 'a'}`;
    assert.equal((await fetch(`${url}/api/performance`, { headers: { cookie: tampered } })).status, 401);
    const sessionValue = cookie.split('=').slice(1).join('=');
    const req = { get: name => name === 'cookie' ? `${SESSION_COOKIE}=${sessionValue}` : '' };
    assert.equal(readSession(req, config({ DWISE_SESSION_SECRET: 'rotated-secret' })), null);
  } finally { await stop(server); }
});

test('cookie-authenticated state changes require exact Origin and CSRF token', async () => {
  const { server, url } = await start();
  try {
    const { cookie, csrfToken } = await login(url);
    const body = JSON.stringify({ fixture: { id: 'fixture-1', stats: {} }, odds: {} });
    const missingOrigin = await fetch(`${url}/api/analyze`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrfToken }, body });
    assert.equal(missingOrigin.status, 403);
    const wrongOrigin = await fetch(`${url}/api/analyze`, { method: 'POST', headers: { cookie, origin: 'https://evil.example', 'content-type': 'application/json', 'x-csrf-token': csrfToken }, body });
    assert.equal(wrongOrigin.status, 403);
    const missingCsrf = await fetch(`${url}/api/analyze`, { method: 'POST', headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' }, body });
    assert.equal(missingCsrf.status, 403);
    const wrongCsrf = await fetch(`${url}/api/analyze`, { method: 'POST', headers: { cookie, origin: ORIGIN, 'content-type': 'application/json', 'x-csrf-token': 'wrong' }, body });
    assert.equal(wrongCsrf.status, 403);
    const valid = await fetch(`${url}/api/analyze`, { method: 'POST', headers: { cookie, origin: ORIGIN, 'content-type': 'application/json', 'x-csrf-token': csrfToken }, body });
    assert.equal(valid.status, 200);
  } finally { await stop(server); }
});

test('all cookie-authenticated state-changing endpoints require CSRF', async () => {
  const { server, url } = await start();
  try {
    const { cookie } = await login(url);
    const requests = [
      ['/auth/logout', {}],
      ['/api/fixtures/refresh', {}],
      ['/api/analyze', { fixture: { id: 'f', stats: {} } }],
      ['/api/predictions', { fixtureId: 'f', market: '1X2', selection: 'HOME', odds: 2, modelProbability: .6, virtualStake: 1 }],
      ['/api/no-bets', { fixtureId: 'f', reason: 'Insufficient evidence' }],
      ['/api/predictions/id/settle', { result: 'WIN' }]
    ];
    for (const [path, payload] of requests) {
      const response = await fetch(`${url}${path}`, { method: 'POST', headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      assert.equal(response.status, 403, path);
    }
  } finally { await stop(server); }
});

test('GET fixtures is read-only and POST refresh requires valid authentication, Origin, and CSRF', async () => {
  const { server, db, url } = await start();
  try {
    const { cookie, csrfToken } = await login(url);
    const read = await fetch(`${url}/api/fixtures`, { headers: { cookie } });
    assert.equal(read.status, 200);
    assert.equal(db.state.writes, 0);
    const noOrigin = await fetch(`${url}/api/fixtures/refresh`, { method: 'POST', headers: { cookie } });
    assert.equal(noOrigin.status, 403);
    const wrongCsrf = await fetch(`${url}/api/fixtures/refresh`, { method: 'POST', headers: { cookie, origin: ORIGIN, 'x-csrf-token': 'wrong' } });
    assert.equal(wrongCsrf.status, 403);
    const valid = await fetch(`${url}/api/fixtures/refresh`, { method: 'POST', headers: { cookie, origin: ORIGIN, 'x-csrf-token': csrfToken } });
    assert.equal(valid.status, 200);
    assert.ok(db.state.writes > 0);
    const unauthenticated = await fetch(`${url}/api/fixtures/refresh`, { method: 'POST' });
    assert.equal(unauthenticated.status, 401);
  } finally { await stop(server); }
});

test('logout clears the browser session and requires CSRF protection', async () => {
  const { server, url } = await start();
  try {
    const { cookie, csrfToken } = await login(url);
    const denied = await fetch(`${url}/auth/logout`, { method: 'POST', headers: { cookie, origin: ORIGIN } });
    assert.equal(denied.status, 403);
    const logout = await fetch(`${url}/auth/logout`, { method: 'POST', headers: { cookie, origin: ORIGIN, 'x-csrf-token': csrfToken } });
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get('set-cookie') || logout.headers.getSetCookie().join(';'), /Max-Age=0/);
    assert.equal((await fetch(`${url}/auth/session`)).status, 401);
    assert.equal((await fetch(`${url}/auth/session`, { headers: { cookie } })).status, 200);
  } finally { await stop(server); }
});

test('Bearer API authentication remains compatible without CSRF headers', async () => {
  const { server, url } = await start();
  try {
    assert.equal((await fetch(`${url}/api/provider-status`, { headers: { authorization: `Bearer ${ACCESS_TOKEN}` } })).status, 200);
    assert.equal((await fetch(`${url}/api/fixtures/refresh`, { method: 'POST', headers: { authorization: `Bearer ${ACCESS_TOKEN}` } })).status, 200);
  } finally { await stop(server); }
});

test('failed dashboard logins are rate limited per client IP', async () => {
  const { server, url } = await start({ DWISE_ACCESS_TOKEN: undefined });
  try {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await fetch(`${url}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ password: 'wrong password value' }) });
      assert.equal(response.status, 401);
    }
    const blocked = await fetch(`${url}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) });
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get('retry-after'));
  } finally { await stop(server); }
});

test('production rejects weak session secrets, malformed hashes, and unsafe origins', () => {
  const base = { NODE_ENV: 'production', DATABASE_URL: 'postgres://placeholder', DWISE_DASHBOARD_PASSWORD_HASH: hashPassword(PASSWORD), DWISE_SESSION_SECRET: crypto.randomBytes(32).toString('base64url'), DWISE_DASHBOARD_ORIGIN: 'https://d-wise.onrender.com' };
  assert.throws(() => loadConfig({ ...base, DWISE_SESSION_SECRET: 'weak' }), /32 bytes/);
  assert.throws(() => loadConfig({ ...base, DWISE_DASHBOARD_PASSWORD_HASH: 'scrypt$16384$8$1$bad$bad' }), /malformed/);
  assert.throws(() => loadConfig({ ...base, DWISE_DASHBOARD_ORIGIN: 'https://user:pass@d-wise.onrender.com/path?x=1' }), /normalized origin/);
});
