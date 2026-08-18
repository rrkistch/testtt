import { join } from 'node:path';
import { createApp } from './app.js';
import { createDatabase } from './db.js';

const port = Number(process.env.PORT || 3001);
const databasePath = process.env.DATABASE_PATH || join(process.cwd(), 'data', 'app.db');
const db = createDatabase(databasePath);
const app = createApp(db);

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`API listening on http://localhost:${port}`);
  console.log('Data source: Excel/local database | Agent parser: local rules');
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
