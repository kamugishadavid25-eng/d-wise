const fs = require('node:fs');
const path = require('node:path');

async function migratePostgres(pool, migrationsDir = path.join(__dirname, '..', 'migrations')) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    const applied = new Set((await client.query('SELECT version FROM schema_migrations')).rows.map(row => row.version));
    const files = fs.readdirSync(migrationsDir).filter(file => /^\d+_.+\.sql$/.test(file)).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
    }
    await client.query('COMMIT');
    return { applied: files.filter(file => !applied.has(file)) };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { migratePostgres };
