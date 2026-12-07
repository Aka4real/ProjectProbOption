import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "../../../lib/supabase/server";
import { AUTH_NEXT_COOKIE, resolveRequestOrigin, safeNextPath } from "../../../lib/auth/safe-redirect";

export const dynamic = "force-dynamic";

/** OAuth (Google) + PKCE magic-link / email-confirmation landing point. */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = resolveRequestOrigin(request.url, request.headers);
  const rawNext = searchParams.get("next") ?? request.cookies.get(AUTH_NEXT_COOKIE)?.value;
  const next = safeNextPath(rawNext);
  const code = searchParams.get("code");
  const providerError = searchParams.get("error_description") ?? searchParams.get("error");

  const redirectWithCleanup = (target: string) => {
    const res = NextResponse.redirect(target);
    if (request.cookies.has(AUTH_NEXT_COOKIE)) res.cookies.delete(AUTH_NEXT_COOKIE);
    return res;
  };

  if (providerError) {
    return redirectWithCleanup(`${origin}/login?error=${encodeURIComponent(providerError)}`);
  }
  if (code) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) return redirectWithCleanup(`${origin}${next}`);
      return redirectWithCleanup(`${origin}/login?error=${encodeURIComponent(error.message)}`);
    }
  }
  return redirectWithCleanup(`${origin}/login?error=${encodeURIComponent("Sign-in link is invalid or has expired.")}`);
}
