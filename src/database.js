const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { migratePostgres } = require('./migrate');

function normalizeFixtureRow(row) {
  return { ...row, stats: typeof row.stats_json === 'string' ? JSON.parse(row.stats_json || '{}') : (row.stats_json || {}) };
}
function calculateProfit(row, result) {
  return result === 'WIN' ? row.virtual_stake * (row.odds - 1) : result === 'LOSS' ? -row.virtual_stake : 0;
}

function createSqliteDatabase(filename) {
  const Database = require('better-sqlite3');
  fs.mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.exec(`CREATE TABLE IF NOT EXISTS fixtures (id TEXT PRIMARY KEY, home_team TEXT NOT NULL, away_team TEXT NOT NULL, league TEXT, country TEXT, kickoff TEXT NOT NULL, stats_json TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS predictions (id TEXT PRIMARY KEY, fixture_id TEXT NOT NULL, market TEXT NOT NULL, selection TEXT NOT NULL, odds REAL NOT NULL, model_probability REAL NOT NULL, implied_probability REAL, fair_odds REAL, ev REAL, confidence REAL, data_quality REAL, virtual_stake REAL NOT NULL, decision TEXT NOT NULL, prediction_at TEXT NOT NULL, result TEXT, profit_loss REAL, UNIQUE(fixture_id, market, selection, prediction_at));
    CREATE TABLE IF NOT EXISTS no_bets (id TEXT PRIMARY KEY, fixture_id TEXT, market TEXT, reason TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS provider_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT, request_type TEXT, cost REAL, remaining REAL, status TEXT, created_at TEXT NOT NULL);`);
  const fixtures = {
    upsert: async f => db.prepare(`INSERT INTO fixtures (id,home_team,away_team,league,country,kickoff,stats_json,created_at) VALUES (@id,@homeTeam,@awayTeam,@league,@country,@kickoff,@stats,@created) ON CONFLICT(id) DO UPDATE SET home_team=excluded.home_team,away_team=excluded.away_team,league=excluded.league,country=excluded.country,kickoff=excluded.kickoff,stats_json=excluded.stats_json`).run({ id: f.id, homeTeam: f.homeTeam, awayTeam: f.awayTeam, league: f.league || null, country: f.country || null, kickoff: f.kickoff, stats: JSON.stringify(f.stats || {}), created: new Date().toISOString() }),
    list: async () => db.prepare('SELECT * FROM fixtures ORDER BY kickoff').all().map(normalizeFixtureRow)
  };
  const predictions = {
    add: async p => db.prepare(`INSERT INTO predictions (id,fixture_id,market,selection,odds,model_probability,implied_probability,fair_odds,ev,confidence,data_quality,virtual_stake,decision,prediction_at,result,profit_loss) VALUES (@id,@fixtureId,@market,@selection,@odds,@modelProbability,@impliedProbability,@fairOdds,@ev,@confidence,@dataQuality,@virtualStake,@decision,@predictionAt,NULL,NULL)`).run(p),
    list: async () => db.prepare('SELECT * FROM predictions ORDER BY prediction_at DESC').all(),
    noBet: async n => db.prepare('INSERT INTO no_bets (id,fixture_id,market,reason,created_at) VALUES (@id,@fixtureId,@market,@reason,@createdAt)').run(n),
    listNoBets: async () => db.prepare('SELECT * FROM no_bets ORDER BY created_at DESC').all()
  };
  return {
    kind: 'sqlite', fixtures, predictions,
    settle: async (id, result) => { const tx = db.transaction(() => { const row = db.prepare('SELECT * FROM predictions WHERE id=?').get(id); if (!row) return null; if (row.result) throw new Error('Prediction is already settled'); const profit = calculateProfit(row, result); db.prepare('UPDATE predictions SET result=?, profit_loss=? WHERE id=? AND result IS NULL').run(result, profit, id); return { ...row, result, profit_loss: profit }; }); return tx(); },
    performance: async () => { const rows = db.prepare('SELECT * FROM predictions WHERE result IS NOT NULL').all(); const stake = rows.reduce((a, r) => a + r.virtual_stake, 0), profit = rows.reduce((a, r) => a + (r.profit_loss || 0), 0); return { settled: rows.length, stake, profit, roi: stake ? profit / stake : null, officialPredictions: db.prepare("SELECT count(*) n FROM predictions WHERE decision='BET'").get().n, noBets: db.prepare('SELECT count(*) n FROM no_bets').get().n }; },
    close: async () => db.close(), migrate: async () => ({ applied: [] })
  };
}

function createPostgresDatabase({ DATABASE_URL }, injectedPool) {
  const pool = injectedPool || new Pool({ connectionString: DATABASE_URL, max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, keepAlive: true, ssl: { rejectUnauthorized: false } });
  if (!injectedPool) pool.on('error', () => console.error('Database pool error'));
  const fixtures = {
    upsert: async f => { const result = await pool.query(`INSERT INTO fixtures (id,home_team,away_team,league,country,kickoff,stats_json,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) ON CONFLICT(id) DO UPDATE SET home_team=EXCLUDED.home_team,away_team=EXCLUDED.away_team,league=EXCLUDED.league,country=EXCLUDED.country,kickoff=EXCLUDED.kickoff,stats_json=EXCLUDED.stats_json`, [f.id, f.homeTeam, f.awayTeam, f.league || null, f.country || null, f.kickoff, JSON.stringify(f.stats || {}), new Date().toISOString()]); return result.rowCount; },
    list: async () => (await pool.query('SELECT * FROM fixtures ORDER BY kickoff')).rows.map(normalizeFixtureRow)
  };
  const predictions = {
    add: async p => { const result = await pool.query(`INSERT INTO predictions (id,fixture_id,market,selection,odds,model_probability,implied_probability,fair_odds,ev,confidence,data_quality,virtual_stake,decision,prediction_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [p.id,p.fixtureId,p.market,p.selection,p.odds,p.modelProbability,p.impliedProbability,p.fairOdds,p.ev,p.confidence,p.dataQuality,p.virtualStake,p.decision,p.predictionAt]); return result.rowCount; },
    list: async () => (await pool.query('SELECT * FROM predictions ORDER BY prediction_at DESC')).rows,
    noBet: async n => { const result = await pool.query('INSERT INTO no_bets (id,fixture_id,market,reason,created_at) VALUES ($1,$2,$3,$4,$5)', [n.id,n.fixtureId || null,n.market || null,n.reason,n.createdAt]); return result.rowCount; },
    listNoBets: async () => (await pool.query('SELECT * FROM no_bets ORDER BY created_at DESC')).rows
  };
  return {
    kind: 'postgres', fixtures, predictions,
    settle: async (id, result) => { const client = await pool.connect(); try { await client.query('BEGIN'); const found = await client.query('SELECT * FROM predictions WHERE id=$1 FOR UPDATE', [id]); const row = found.rows[0]; if (!row) { await client.query('ROLLBACK'); return null; } if (row.result) { await client.query('ROLLBACK'); throw new Error('Prediction is already settled'); } const profit = calculateProfit(row, result); const updated = await client.query('UPDATE predictions SET result=$1, profit_loss=$2 WHERE id=$3 AND result IS NULL RETURNING *', [result, profit, id]); await client.query('COMMIT'); return updated.rows[0]; } catch (error) { try { await client.query('ROLLBACK'); } catch {} throw error; } finally { client.release(); } },
    performance: async () => { const rows = (await pool.query('SELECT virtual_stake, profit_loss FROM predictions WHERE result IS NOT NULL')).rows; const stake = rows.reduce((a, r) => a + Number(r.virtual_stake), 0), profit = rows.reduce((a, r) => a + Number(r.profit_loss || 0), 0); const official = await pool.query("SELECT count(*)::int AS n FROM predictions WHERE decision='BET'"); const noBets = await pool.query('SELECT count(*)::int AS n FROM no_bets'); return { settled: rows.length, stake, profit, roi: stake ? profit / stake : null, officialPredictions: official.rows[0].n, noBets: noBets.rows[0].n }; },
    close: async () => pool.end(), migrate: async () => migratePostgres(pool)
  };
}

function createDatabase(config, options = {}) { return config.DATABASE_URL ? createPostgresDatabase(config, options.pool) : createSqliteDatabase(config.DATABASE_PATH || config); }
module.exports = { createDatabase, createSqliteDatabase, createPostgresDatabase, calculateProfit };
