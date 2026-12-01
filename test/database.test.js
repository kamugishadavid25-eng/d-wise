const test = require('node:test');
const assert = require('node:assert/strict');
const { newDb } = require('pg-mem');
const { createPostgresDatabase } = require('../src/database');

test('PostgreSQL migrations and repositories preserve paper-trading behavior', async () => {
  const mem = newDb();
  const pg = mem.adapters.createPg();
  const pool = new pg.Pool();
  const db = createPostgresDatabase({ DATABASE_URL: 'mock://pg-mem' }, pool);
  const migration = await db.migrate();
  assert.deepEqual(migration.applied, ['001_initial.sql']);
  await db.fixtures.upsert({ id: 'pg-fixture-1', homeTeam: 'Home FC', awayTeam: 'Away FC', league: 'Test League', country: 'TZ', kickoff: new Date(Date.now() + 86400000).toISOString(), stats: { home: { goalsForPerMatch: 1.5 }, away: { goalsForPerMatch: 1.1 } } });
  const fixtures = await db.fixtures.list();
  assert.equal(fixtures[0].id, 'pg-fixture-1');
  assert.equal(fixtures[0].stats.home.goalsForPerMatch, 1.5);
  await db.predictions.add({ id: 'pg-prediction-1', fixtureId: 'pg-fixture-1', market: '1X2', selection: 'HOME', odds: 2.5, modelProbability: .5, impliedProbability: .4, fairOdds: 2, ev: .25, confidence: .8, dataQuality: .8, virtualStake: 1000, decision: 'BET', predictionAt: new Date().toISOString() });
  await db.predictions.noBet({ id: 'pg-no-bet-1', fixtureId: 'pg-fixture-1', market: 'BTTS', reason: 'Insufficient data', createdAt: new Date().toISOString() });
  const settled = await db.settle('pg-prediction-1', 'WIN');
  assert.equal(Number(settled.profit_loss), 1500);
  await assert.rejects(() => db.settle('pg-prediction-1', 'LOSS'), /already settled/);
  const metrics = await db.performance();
  assert.equal(metrics.settled, 1);
  assert.equal(metrics.profit, 1500);
  assert.equal(metrics.noBets, 1);
  const existingPrediction = (await db.predictions.list())[0];
  await assert.rejects(() => db.predictions.add({ id: 'pg-prediction-2', fixtureId: 'pg-fixture-1', market: '1X2', selection: 'HOME', odds: 2.5, modelProbability: .5, impliedProbability: .4, fairOdds: 2, ev: .25, confidence: .8, dataQuality: .8, virtualStake: 1000, decision: 'BET', predictionAt: existingPrediction.prediction_at }), /duplicate|unique|constraint/i);
  await db.close();
});
