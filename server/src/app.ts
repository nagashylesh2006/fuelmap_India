import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { checkSupabaseStatus, isSupabaseConfigured, getSupabaseKeyMode } from './db/supabase.js';
import { rateLimit } from './middleware/rateLimit.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/authRoutes.js';
import { vehicleRouter } from './routes/vehicleRoutes.js';
import { stationRouter } from './routes/stationRoutes.js';
import { expenseRouter } from './routes/expenseRoutes.js';
import { aiRouter } from './routes/aiRoutes.js';
import { emergencyRouter } from './routes/emergencyRoutes.js';
import { fleetRouter } from './routes/fleetRoutes.js';
import { operatorRouter } from './routes/operatorRoutes.js';
import { crmRouter } from './routes/crmRoutes.js';
import { adminRouter } from './routes/adminRoutes.js';

export function createApp() {
  const app = express();

  const allowedOrigins = env.corsOrigin
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const clean = origin.replace(/\/+$/, '');
        if (
          allowedOrigins.includes('*') ||
          allowedOrigins.includes(clean) ||
          clean === 'http://localhost:5173' ||
          clean === 'http://127.0.0.1:5173' ||
          clean.endsWith('.vercel.app')
        ) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(rateLimit(60_000, 300));

  app.get('/api/health', async (_req, res) => {
    const supabase = await checkSupabaseStatus();
    res.json({
      status: 'ok',
      service: 'FUELMAP INDIA API',
      dbEngine: supabase.schemaReady
        ? 'supabase (connected & schema ready)'
        : 'node:sqlite active fallback (Supabase configured — run schema SQL & add service_role key to switch live)',
      dbClientConfigured: env.dbClient,
      supabase,
      aiProvider: env.aiProvider,
      liveRouting: env.enableLiveRouting,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/supabase/status', (_req, res) => {
    res.json({
      configured: isSupabaseConfigured(),
      url: env.supabaseUrl || null,
      keyMode: getSupabaseKeyMode(),
      schemaSqlPath: 'database/supabase/001_supabase_schema.sql',
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/vehicles', vehicleRouter);
  app.use('/api/stations', stationRouter);
  app.use('/api/expenses', expenseRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/emergency', emergencyRouter);
  app.use('/api/fleet', fleetRouter);
  app.use('/api/operator', operatorRouter);
  app.use('/api/crm', crmRouter);
  app.use('/api/admin', adminRouter);

  app.use(errorHandler);
  return app;
}
