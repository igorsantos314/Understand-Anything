/**
 * Token transport helpers for the dashboard.
 *
 * The bootstrap token is read from the URL once, then removed from the address
 * bar. Data requests authenticate with the HttpOnly cookie set by `/session`,
 * so the token never appears in subsequent URLs or referrers.
 */

export function tokenFromSearch(search: string): string | null {
  return new URLSearchParams(search).get("token");
}

/**
 * Remove `token` from a location while preserving other query parameters and
 * the hash. Returns the path to pass to `history.replaceState`.
 */
export function stripTokenFromLocation(
  pathname: string,
  search: string,
  hash: string,
): string {
  const params = new URLSearchParams(search);
  if (!params.has("token")) return `${pathname}${search}${hash}`;
  params.delete("token");
  const remaining = params.toString();
  return `${pathname}${remaining ? `?${remaining}` : ""}${hash}`;
}
