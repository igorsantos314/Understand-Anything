import type { IncomingMessage, ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Shared request guard for the loopback dashboard and viewer.
 *
 * `Host` validation blocks DNS-rebinding pages that resolve an attacker domain
 * to 127.0.0.1. `Origin` validation blocks cross-site credentialed requests
 * from other local pages. Both servers use the same rules so behaviour does
 * not depend on Vite version defaults.
 */

const LOOPBACK_HOST = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;
const LOOPBACK_ORIGIN =
  /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;

export interface RequestGuardFailure {
  statusCode: number;
  message: string;
}

export type RequestGuardResult =
  | { ok: true }
  | { ok: false; failure: RequestGuardFailure };

export function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  return LOOPBACK_HOST.test(hostHeader.trim());
}

export function isAllowedOrigin(
  origin: string | undefined,
  hostHeader: string | undefined,
): boolean {
  if (!origin) return true;
  if (!isLoopbackHost(hostHeader)) return false;
  return LOOPBACK_ORIGIN.test(origin.trim());
}

/**
 * Validate a request before routing. Missing `Host` is rejected because every
 * HTTP/1.1 browser and CLI client sends one, and accepting it would weaken
 * the rebinding check.
 */
export function checkRequestOrigin(req: IncomingMessage): RequestGuardResult {
  const host = req.headers.host;
  if (!isLoopbackHost(host)) {
    return {
      ok: false,
      failure: { statusCode: 403, message: "Forbidden: unexpected Host" },
    };
  }
  const origin = req.headers.origin;
  if (!isAllowedOrigin(origin, host)) {
    return {
      ok: false,
      failure: { statusCode: 403, message: "Forbidden: unexpected Origin" },
    };
  }
  return { ok: true };
}

export const DASHBOARD_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self' ws://127.0.0.1:* ws://localhost:*",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/**
 * Apply the shared security headers. Called on every response (static assets
 * included) so a future route cannot accidentally ship without them.
 */
export function applySecurityHeaders(
  res: ServerResponse,
  options: { csp?: string } = {},
): void {
  res.setHeader("Content-Security-Policy", options.csp ?? DASHBOARD_CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
}

/**
 * Build the CSP. Remote images are blocked by default (strict rendering);
 * `UA_ALLOW_REMOTE_IMAGES=1` restores the previous `https:` image allowance.
 */
export function buildDashboardCsp(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const allowRemoteImages =
    env.UA_ALLOW_REMOTE_IMAGES === "1" || env.UA_ALLOW_REMOTE_IMAGES === "true";
  const imgSrc = allowRemoteImages
    ? "img-src 'self' data: https:"
    : "img-src 'self' data:";
  return DASHBOARD_CSP.replace("img-src 'self' data: https:", imgSrc);
}

const SESSION_COOKIE = "ua_session";

export function createSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function sessionCookie(token: string): string {
  // Loopback HTTP has no TLS, so `Secure` would prevent the cookie from being
  // stored. HttpOnly + SameSite=Strict + loopback binding are the controls.
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`;
}

export function readSessionCookie(
  cookieHeader: string | undefined,
): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=") || null;
  }
  return null;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface AuthorizationOptions {
  accessToken: string;
  sessionToken: string;
  allowQueryToken?: boolean;
}

/**
 * Gate for data endpoints.
 *
 * Browser sessions authenticate with an HttpOnly cookie obtained from
 * `/session`; CLI/agent clients may use `Authorization: Bearer`. A query
 * `?token=` is accepted only when `allowQueryToken` is true, for one-release
 * compatibility and for callers that cannot set headers.
 */
export function isAuthorizedRequest(
  req: IncomingMessage,
  url: URL,
  options: AuthorizationOptions,
): boolean {
  const cookie = readSessionCookie(req.headers.cookie);
  if (cookie && safeEqual(cookie, options.sessionToken)) return true;

  const authorization = req.headers.authorization;
  if (authorization?.startsWith("Bearer ")) {
    const bearer = authorization.slice("Bearer ".length).trim();
    if (safeEqual(bearer, options.sessionToken)) return true;
    if (safeEqual(bearer, options.accessToken)) return true;
  }

  if (options.allowQueryToken) {
    const query = url.searchParams.get("token");
    if (query && safeEqual(query, options.accessToken)) return true;
  }

  return false;
}

export function isSessionExchangeRequest(
  req: IncomingMessage,
  accessToken: string,
): boolean {
  if (req.method !== "POST") return false;
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return false;
  return safeEqual(
    authorization.slice("Bearer ".length).trim(),
    accessToken,
  );
}
