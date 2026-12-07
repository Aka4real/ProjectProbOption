/** Only allow same-origin relative redirects (prevents open-redirect via `?next=`). */
export function safeNextPath(raw: string | null | undefined, fallback = "/home"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  if (/[\r\n]/.test(raw)) return fallback;
  return raw;
}

export const AUTH_NEXT_COOKIE = "po_auth_next";

const VALID_HOST_RE = /^[a-z0-9.-]+(?::\d+)?$/i;

/**
 * Resolve the public origin for Route Handler redirects. Uses `x-forwarded-host` when running
 * behind a reverse proxy/load balancer in production, while ignoring malformed values.
 */
export function resolveRequestOrigin(
  requestUrl: string,
  headers: Pick<Headers, "get">,
  isDevelopment = process.env.NODE_ENV === "development",
): string {
  const url = new URL(requestUrl);
  if (isDevelopment) return url.origin;

  const forwardedHost = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = headers.get("host")?.split(",")[0]?.trim();
  const isInternalOrigin =
    url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "0.0.0.0";

  if (forwardedHost && VALID_HOST_RE.test(forwardedHost) && (isInternalOrigin || forwardedHost === hostHeader)) {
    const rawProto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto = rawProto === "http" || rawProto === "https" ? rawProto : "https";
    return `${proto}://${forwardedHost}`;
  }
  return url.origin;
}
