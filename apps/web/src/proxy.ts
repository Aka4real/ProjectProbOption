import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "./lib/supabase/env";

/**
 * Next 16 proxy (formerly middleware): refreshes the Supabase session cookie on every request and
 * routes signed-in users away from the marketing/auth entry pages.
 * Page-level data access is never gated here — trading/wallet rules are enforced in the UI and APIs.
 */
const SIGNED_IN_REDIRECTS = new Set(["/", "/login", "/signup"]);

export async function proxy(request: NextRequest) {
  const env = getSupabaseEnv();
  if (!env) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  let cacheHeaders: Record<string, string> = {};

  const supabase = createServerClient(env.url, env.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        cacheHeaders = headers ?? {};
        for (const [k, v] of Object.entries(cacheHeaders)) response.headers.set(k, v);
      },
    },
  });

  // getClaims() verifies the JWT; never trust getSession() on the server.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  const { pathname, searchParams } = request.nextUrl;
  // If Supabase ever redirects PKCE `?code=` to the root Site URL instead of /auth/callback, hand off to /auth/callback.
  if (pathname === "/" && request.method === "GET" && (searchParams.has("code") || searchParams.has("error"))) {
    const cb = request.nextUrl.clone();
    cb.pathname = "/auth/callback";
    return NextResponse.redirect(cb);
  }
  if (signedIn && SIGNED_IN_REDIRECTS.has(pathname) && request.method === "GET") {
    const url = request.nextUrl.clone();
    url.pathname = "/home";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    for (const [k, v] of Object.entries(cacheHeaders)) redirect.headers.set(k, v);
    return redirect;
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
