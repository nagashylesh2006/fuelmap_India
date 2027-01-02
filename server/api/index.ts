import { getDb } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { seedIfEmpty } from '../src/db/seed.js';
import { createApp } from '../src/app.js';

const db = getDb();
migrate(db);
seedIfEmpty(db);

const app = createApp();
export default app;
