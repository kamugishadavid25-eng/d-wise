const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
function createDatabase(filename) {
  fs.mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.exec(`CREATE TABLE IF NOT EXISTS fixtures (id TEXT PRIMARY KEY, home_team TEXT NOT NULL, away_team TEXT NOT NULL, league TEXT, country TEXT, kickoff TEXT NOT NULL, stats_json TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS predictions (id TEXT PRIMARY KEY, fixture_id TEXT NOT NULL, market TEXT NOT NULL, selection TEXT NOT NULL, odds REAL NOT NULL, model_probability REAL NOT NULL, implied_probability REAL, fair_odds REAL, ev REAL, confidence REAL, data_quality REAL, virtual_stake REAL NOT NULL, decision TEXT NOT NULL, prediction_at TEXT NOT NULL, result TEXT, profit_loss REAL, UNIQUE(fixture_id, market, selection, prediction_at));
    CREATE TABLE IF NOT EXISTS no_bets (id TEXT PRIMARY KEY, fixture_id TEXT, market TEXT, reason TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS provider_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT, request_type TEXT, cost REAL, remaining REAL, status TEXT, created_at TEXT NOT NULL);`);
  return db;
}
function fixtureRepo(db) { return { upsert: f => db.prepare(`INSERT INTO fixtures VALUES (@id,@homeTeam,@awayTeam,@league,@country,@kickoff,@stats,@created) ON CONFLICT(id) DO UPDATE SET stats_json=excluded.stats_json`).run({ ...f, stats: JSON.stringify(f.stats || {}), created: new Date().toISOString() }), list: () => db.prepare('SELECT * FROM fixtures ORDER BY kickoff').all().map(f => ({ ...f, stats: JSON.parse(f.stats_json || '{}') })) }; }
function predictionRepo(db) { return { add: p => db.prepare(`INSERT INTO predictions VALUES (@id,@fixtureId,@market,@selection,@odds,@modelProbability,@impliedProbability,@fairOdds,@ev,@confidence,@dataQuality,@virtualStake,@decision,@predictionAt,NULL,NULL)`).run(p), list: () => db.prepare('SELECT * FROM predictions ORDER BY prediction_at DESC').all(), noBet: n => db.prepare('INSERT INTO no_bets VALUES (@id,@fixtureId,@market,@reason,@createdAt)').run(n), listNoBets: () => db.prepare('SELECT * FROM no_bets ORDER BY created_at DESC').all() }; }
function settle(db, id, result) { const row = db.prepare('SELECT * FROM predictions WHERE id=?').get(id); if (!row) return null; if (row.result) throw new Error('Prediction is already settled'); const profit = result === 'WIN' ? row.virtual_stake * (row.odds - 1) : result === 'PUSH' ? 0 : result === 'LOSS' ? -row.virtual_stake : 0; db.prepare('UPDATE predictions SET result=?, profit_loss=? WHERE id=?').run(result, profit, id); return { ...row, result, profit_loss: profit }; }
function performance(db) { const rows = db.prepare("SELECT * FROM predictions WHERE result IS NOT NULL").all(); const stake = rows.reduce((a, r) => a + r.virtual_stake, 0), profit = rows.reduce((a, r) => a + (r.profit_loss || 0), 0); return { settled: rows.length, stake, profit, roi: stake ? profit / stake : null, officialPredictions: db.prepare("SELECT count(*) n FROM predictions WHERE decision='BET'").get().n, noBets: db.prepare('SELECT count(*) n FROM no_bets').get().n }; }
module.exports = { createDatabase, fixtureRepo, predictionRepo, settle, performance };
