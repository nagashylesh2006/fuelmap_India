import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

let client: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(env.supabaseUrl && (env.supabaseServiceRoleKey || env.supabaseAnonKey));
}

export function getSupabaseKeyMode(): 'service_role' | 'anon' | 'none' {
  if (env.supabaseServiceRoleKey) return 'service_role';
  if (env.supabaseAnonKey) return 'anon';
  return 'none';
}

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!client) {
    const key = env.supabaseServiceRoleKey || env.supabaseAnonKey;
    client = createClient(env.supabaseUrl, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return client;
}

export interface SupabaseStatus {
  configured: boolean;
  url: string | null;
  keyMode: 'service_role' | 'anon' | 'none';
  reachable: boolean;
  schemaReady: boolean;
  stationCount: number | null;
  error: string | null;
}

export async function checkSupabaseStatus(): Promise<SupabaseStatus> {
  const keyMode = getSupabaseKeyMode();
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      url: null,
      keyMode,
      reachable: false,
      schemaReady: false,
      stationCount: null,
      error: 'SUPABASE_URL and SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are not configured.',
    };
  }

  const supabase = getSupabase()!;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const { count, error } = await supabase
      .from('fuel_stations')
      .select('id', { count: 'exact', head: true })
      .abortSignal(controller.signal);
    clearTimeout(timer);

    if (error) {
      const msg = error.message || String(error);
      const missingTable =
        msg.includes('does not exist') ||
        msg.includes('schema cache') ||
        error.code === '42P01' ||
        error.code === 'PGRST205';
      return {
        configured: true,
        url: env.supabaseUrl,
        keyMode,
        reachable: true,
        schemaReady: !missingTable && false,
        stationCount: null,
        error: missingTable
          ? 'Connected to Supabase, but fuel_stations table does not exist yet. Run database/supabase/001_supabase_schema.sql in Supabase SQL Editor.'
          : msg,
      };
    }

    return {
      configured: true,
      url: env.supabaseUrl,
      keyMode,
      reachable: true,
      schemaReady: true,
      stationCount: count ?? 0,
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      url: env.supabaseUrl,
      keyMode,
      reachable: false,
      schemaReady: false,
      stationCount: null,
      error: err instanceof Error ? err.message : 'Unable to reach Supabase endpoint',
    };
  }
}
