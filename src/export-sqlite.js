const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const filename = process.env.DATABASE_PATH || './data/dwise.sqlite';
const output = process.env.EXPORT_PATH || './data/dwise-export.json';
if (!fs.existsSync(filename)) throw new Error(`SQLite database not found at ${filename}`);
const db = new Database(filename, { readonly: true });
const tables = ['fixtures', 'predictions', 'no_bets', 'provider_requests'];
const result = { exportedAt: new Date().toISOString(), source: path.resolve(filename), tables: {} };
for (const table of tables) result.tables[table] = db.prepare(`SELECT * FROM ${table}`).all();
db.close();
fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
fs.writeFileSync(output, JSON.stringify(result, null, 2));
console.log(`Exported SQLite records to ${output}`);
