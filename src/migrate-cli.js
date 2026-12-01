const { loadConfig } = require('./config');
const { createDatabase } = require('./database');

(async () => {
  const config = loadConfig({ ...process.env, NODE_ENV: 'production' });
  if (!config.DATABASE_URL) throw new Error('DATABASE_URL is required for PostgreSQL migrations');
  const db = createDatabase(config);
  const result = await db.migrate();
  console.log(`Database migrations complete: ${result.applied.length} applied`);
  await db.close();
})().catch(error => { console.error(`Database migration failed: ${error.message}`); process.exitCode = 1; });
