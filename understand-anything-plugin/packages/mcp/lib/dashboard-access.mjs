/**
 * Format the dashboard URL for MCP clients.
 *
 * The bootstrap token is a secret: by default it is removed from tool output so
 * it does not become part of a model transcript. Callers opt in explicitly
 * (`showToken: true` or `UA_MCP_SHOW_TOKEN=1`) when the user needs the URL.
 */
export function formatDashboardAccess(url, { showToken = false } = {}) {
  const parsed = new URL(url);
  const token = parsed.searchParams.get("token");
  parsed.searchParams.delete("token");
  if (showToken && token) {
    return {
      url: `${parsed.origin}${parsed.pathname}?token=${token}`,
      tokenIncluded: true,
      hint: "URL includes the access token; treat it as a secret.",
    };
  }
  return {
    url: `${parsed.origin}${parsed.pathname}`,
    tokenIncluded: false,
    hint:
      "Access token withheld from tool output. Open the URL and paste the " +
      "token from the terminal, or call understand_dashboard with " +
      "showToken: true when the user needs the full URL.",
  };
}
