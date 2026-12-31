import { getDb, closeDb } from './connection.js';
import { migrate } from './migrate.js';
import { seedIfEmpty } from './seed.js';

const db = getDb();
migrate(db);
seedIfEmpty(db);
console.log('Database migrated and seeded successfully.');
closeDb();
