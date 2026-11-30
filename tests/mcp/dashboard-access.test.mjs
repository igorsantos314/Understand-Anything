import { describe, it, expect } from "vitest";
import { formatDashboardAccess } from "../../understand-anything-plugin/packages/mcp/lib/dashboard-access.mjs";

describe("MCP dashboard access formatting", () => {
  const url = "http://127.0.0.1:5555/?token=secret-token";

  it("withholds the token by default", () => {
    const access = formatDashboardAccess(url);
    expect(access.url).toBe("http://127.0.0.1:5555/");
    expect(access.tokenIncluded).toBe(false);
    expect(access.url).not.toContain("secret-token");
    expect(access.hint).toMatch(/withheld/i);
  });

  it("includes the token only on explicit opt-in", () => {
    const access = formatDashboardAccess(url, { showToken: true });
    expect(access.url).toContain("token=secret-token");
    expect(access.tokenIncluded).toBe(true);
    expect(access.hint).toMatch(/secret/i);
  });
});
