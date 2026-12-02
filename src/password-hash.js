const crypto = require('node:crypto');

const SCRYPT_PREFIX = 'scrypt';
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };
const KEY_LENGTH = 64;
const MIN_SALT_LENGTH = 16;
const MIN_N = 16384;
const MAX_N = 32768;
const MAX_R = 8;
const MAX_P = 2;

function validParams(n, r, p) {
  return Number.isInteger(n) && Number.isInteger(r) && Number.isInteger(p)
    && n >= MIN_N && n <= MAX_N && (n & (n - 1)) === 0
    && r >= 1 && r <= MAX_R && p >= 1 && p <= MAX_P;
}

function parseHash(encoded) {
  if (typeof encoded !== 'string') return null;
  const parts = encoded.split('$');
  if (parts.length !== 6 || parts[0] !== SCRYPT_PREFIX) return null;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!validParams(n, r, p) || !/^[A-Za-z0-9_-]+$/.test(parts[4]) || !/^[A-Za-z0-9_-]+$/.test(parts[5])) return null;
  try {
    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    if (salt.length < MIN_SALT_LENGTH || salt.length > 64 || expected.length !== KEY_LENGTH) return null;
    return { n, r, p, salt, expected };
  } catch {
    return null;
  }
}

function validatePasswordHash(encoded) { return parseHash(encoded) !== null; }

function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12) throw new Error('Dashboard password must be at least 12 characters');
  const salt = crypto.randomBytes(MIN_SALT_LENGTH);
  const key = crypto.scryptSync(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return [SCRYPT_PREFIX, SCRYPT_OPTIONS.N, SCRYPT_OPTIONS.r, SCRYPT_OPTIONS.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

function verifyPassword(password, encoded) {
  if (typeof password !== 'string') return false;
  const parsed = parseHash(encoded);
  if (!parsed) return false;
  try {
    const actual = crypto.scryptSync(password, parsed.salt, parsed.expected.length, { N: parsed.n, r: parsed.r, p: parsed.p });
    return crypto.timingSafeEqual(actual, parsed.expected);
  } catch {
    return false;
  }
}

function readPasswordFromStdin() {
  if (!process.stdin.isTTY) {
    const chunks = [];
    process.stdin.setEncoding('utf8');
    return new Promise(resolve => { process.stdin.on('data', chunk => chunks.push(chunk)); process.stdin.on('end', () => resolve(chunks.join('').trimEnd())); });
  }
  return new Promise(resolve => {
    const stdin = process.stdin;
    let password = '';
    process.stderr.write('Dashboard password (input hidden): ');
    stdin.setRawMode(true);
    stdin.resume();
    const onData = chunk => {
      for (const char of chunk.toString()) {
        if (char === '\u0003') { stdin.setRawMode(false); process.stderr.write('\n'); process.exit(130); }
        if (char === '\r' || char === '\n') { stdin.setRawMode(false); stdin.removeListener('data', onData); process.stderr.write('\n'); resolve(password); return; }
        if (char === '\u007f') password = password.slice(0, -1);
        else password += char;
      }
    };
    stdin.on('data', onData);
  });
}

if (require.main === module) {
  readPasswordFromStdin().then(password => {
    try { process.stdout.write(`${hashPassword(password)}\n`); } catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
  });
}

module.exports = { hashPassword, verifyPassword, validatePasswordHash, parseHash, MIN_N, MAX_N, MAX_R, MAX_P, KEY_LENGTH, MIN_SALT_LENGTH };
