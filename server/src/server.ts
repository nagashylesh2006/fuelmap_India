import { env } from './config/env.js';
import { getDb } from './db/connection.js';
import { migrate } from './db/migrate.js';
import { seedIfEmpty } from './db/seed.js';
import { checkSupabaseStatus } from './db/supabase.js';
import { createApp } from './app.js';

const db = getDb();
migrate(db);
seedIfEmpty(db);

const app = createApp();
app.listen(env.port, async () => {
  console.log(`FUELMAP INDIA API running at http://localhost:${env.port}`);
  const sb = await checkSupabaseStatus();
  if (sb.configured) {
    console.log(
      `Supabase (${sb.url}) | keyMode=${sb.keyMode} | reachable=${sb.reachable} | schemaReady=${sb.schemaReady}${sb.error ? ` | note=${sb.error}` : ''}`
    );
  }
});
