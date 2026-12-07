import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getSupabaseEnv } from "./env";

/** Cookie-bound client for Route Handlers / Server Components. Returns null when unconfigured. */
export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  const env = getSupabaseEnv();
  if (!env) return null;
  const cookieStore = await cookies();
  return createServerClient(env.url, env.key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component: the proxy refreshes cookies instead.
        }
      },
    },
  });
}

/**
 * Service-role client. SERVER ONLY — bypasses RLS. Used solely for operations clients must never perform
 * directly (e.g. writing a SIWS-verified linked_wallet). Returns null if the key is not configured.
 */
export function createSupabaseAdminClient(): SupabaseClient | null {
  const env = getSupabaseEnv();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!env || !serviceKey) return null;
  return createClient(env.url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
