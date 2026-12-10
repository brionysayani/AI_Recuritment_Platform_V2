import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
const SUPABASE_REACHABILITY_TIMEOUT_MS = 7000;
const fallbackSupabaseUrl = 'https://example.supabase.co';
const fallbackSupabaseAnonKey = 'placeholder-anon-key';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
// When no Supabase keys are present the app intentionally runs in local demo mode.
export const isDemoMode = !isSupabaseConfigured;

if (!isSupabaseConfigured) {
  console.warn(
    'Supabase environment variables are not configured. Auth and data features will be unavailable until VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set.'
  );
}

export async function canReachSupabaseAuth() {
  if (!isSupabaseConfigured) return false;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), SUPABASE_REACHABILITY_TIMEOUT_MS);

  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/settings`, {
      headers: {
        apikey: supabaseAnonKey,
      },
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export const supabase = createClient(supabaseUrl || fallbackSupabaseUrl, supabaseAnonKey || fallbackSupabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export function clearSupabaseAuthSession() {
  if (typeof window === 'undefined') return;

  const resolvedSupabaseUrl = supabaseUrl || fallbackSupabaseUrl;
  const projectRef = new URL(resolvedSupabaseUrl).hostname.split('.')[0];
  const authKeyPattern = /^sb-.+-auth-token$/;

  for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
    const key = window.localStorage.key(index);
    if (!key) continue;

    if (key === `sb-${projectRef}-auth-token` || authKeyPattern.test(key)) {
      window.localStorage.removeItem(key);
    }
  }
}
