import { describe, it, expect } from "vitest";
import {
  DASHBOARD_CSP,
  applySecurityHeaders,
  buildDashboardCsp,
  checkRequestOrigin,
  isAllowedOrigin,
  isAuthorizedRequest,
  isLoopbackHost,
  readSessionCookie,
  sessionCookie,
} from "../../understand-anything-plugin/packages/core/dist/index.js";

describe("loopback request guard", () => {
  it("accepts only loopback host names", () => {
    for (const host of ["127.0.0.1", "127.0.0.1:5173", "localhost:9", "[::1]:8080"]) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
    for (const host of [
      undefined,
      "",
      "evil.example",
      "127.0.0.1.evil.example",
      "localhost.evil.example",
      "0.0.0.0:5173",
    ]) {
      expect(isLoopbackHost(host), String(host)).toBe(false);
    }
  });

  it("accepts only same-origin loopback requests", () => {
    expect(isAllowedOrigin(undefined, "127.0.0.1:5173")).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:5173", "127.0.0.1:5173")).toBe(true);
    expect(isAllowedOrigin("http://localhost:5173", "localhost:5173")).toBe(true);
    expect(isAllowedOrigin("https://evil.example", "127.0.0.1:5173")).toBe(false);
    expect(isAllowedOrigin("http://evil.example", "127.0.0.1:5173")).toBe(false);
    expect(isAllowedOrigin("http://127.0.0.1:5173", "evil.example")).toBe(false);
  });

  it("returns a non-enumerating failure for rebinding and cross-origin", () => {
    expect(
      checkRequestOrigin({ headers: { host: "evil.example" } }).failure,
    ).toMatchObject({ statusCode: 403 });
    expect(
      checkRequestOrigin({
        headers: { host: "127.0.0.1:5173", origin: "http://evil.example" },
      }).failure,
    ).toMatchObject({ statusCode: 403 });
    expect(
      checkRequestOrigin({ headers: { host: "127.0.0.1:5173" } }).ok,
    ).toBe(true);
  });

  it("sets CSP and protective headers", () => {
    const headers = {};
    applySecurityHeaders({
      setHeader(name, value) {
        headers[name] = value;
      },
    });
    expect(headers["Content-Security-Policy"]).toBe(DASHBOARD_CSP);
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("no-referrer");
    expect(headers["X-Frame-Options"]).toBe("DENY");
  });

  it("blocks remote images in strict CSP by default", () => {
    expect(buildDashboardCsp({})).toContain("img-src 'self' data:;");
    expect(buildDashboardCsp({})).not.toContain("https:");
    expect(buildDashboardCsp({ UA_ALLOW_REMOTE_IMAGES: "1" })).toContain(
      "img-src 'self' data: https:",
    );
  });

  it("authenticates cookies and bearer tokens but not query tokens by default", () => {
    const url = new URL("http://127.0.0.1/knowledge-graph.json?token=bootstrap-secret");
    const options = {
      accessToken: "bootstrap-secret",
      sessionToken: "session-secret",
      allowQueryToken: false,
    };
    expect(isAuthorizedRequest({ headers: {} }, url, options)).toBe(false);
    expect(
      isAuthorizedRequest(
        { headers: { cookie: sessionCookie("session-secret") } },
        url,
        options,
      ),
    ).toBe(true);
    expect(
      isAuthorizedRequest(
        { headers: { authorization: "Bearer session-secret" } },
        url,
        options,
      ),
    ).toBe(true);
    expect(
      isAuthorizedRequest(
        { headers: { authorization: "Bearer bootstrap-secret" } },
        url,
        options,
      ),
    ).toBe(true);
    expect(
      isAuthorizedRequest(
        { headers: { authorization: "Bearer wrong" } },
        url,
        options,
      ),
    ).toBe(false);
    expect(
      isAuthorizedRequest({ headers: {} }, url, {
        ...options,
        allowQueryToken: true,
      }),
    ).toBe(true);
  });

  it("parses only the session cookie from a cookie header", () => {
    expect(readSessionCookie("a=1; ua_session=abc; b=2")).toBe("abc");
    expect(readSessionCookie("a=1")).toBeNull();
    expect(sessionCookie("abc")).toContain("HttpOnly");
    expect(sessionCookie("abc")).toContain("SameSite=Strict");
  });
});
