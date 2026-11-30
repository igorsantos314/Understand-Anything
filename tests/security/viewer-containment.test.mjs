import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { request as httpRequest } from "node:http";
import { REPO_ROOT, makeGraph } from "./helpers.mjs";

const VIEWER_BIN = join(
  REPO_ROOT,
  "understand-anything-plugin",
  "packages",
  "viewer",
  "bin",
  "viewer.mjs",
);

let project;
let outsideDir;
let proc;
let base;
let token;

function startViewer(projectRoot) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      process.execPath,
      [VIEWER_BIN, projectRoot, "--no-open", "--port", "0"],
      { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, UA_ALLOW_QUERY_TOKEN: "1" } },
    );
    let output = "";
    const timer = setTimeout(() => {
      child.kill();
      rejectPromise(new Error(`viewer did not start:\n${output}`));
    }, 15000);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(/Dashboard URL:\s*(http:\/\/127\.0\.0\.1:\d+\/?\?token=[a-f0-9]+)/);
      if (match) {
        clearTimeout(timer);
        resolvePromise({ child, url: match[1] });
      }
    });
    child.stderr.on("data", (chunk) => {
      output += chunk.toString();
    });
  });
}

beforeAll(async () => {
  project = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-viewer-project-")));
  outsideDir = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-viewer-outside-")));
  const canary = "UA_CANARY_OUTSIDE_FILE_DO_NOT_SERVE\n";
  writeFileSync(join(outsideDir, "outside.txt"), canary);
  mkdirSync(join(project, "src"), { recursive: true });
  writeFileSync(join(project, "src", "a.ts"), "export const a = 1;\n");
  symlinkSync(join(outsideDir, "outside.txt"), join(project, "src", "link.txt"));

  const graph = makeGraph({ filePath: "src/a.ts" });
  graph.nodes.push({
    id: "file:src/link.txt",
    type: "file",
    name: "link.txt",
    filePath: "src/link.txt",
    summary: "link",
    tags: ["fixture"],
    complexity: "simple",
  });
  mkdirSync(join(project, ".ua"), { recursive: true });
  writeFileSync(join(project, ".ua", "knowledge-graph.json"), JSON.stringify(graph));

  const started = await startViewer(project);
  proc = started.child;
  const parsed = new URL(started.url);
  token = parsed.searchParams.get("token");
  base = `${parsed.origin}`;
});

afterAll(() => {
  if (proc) proc.kill();
  for (const dir of [project, outsideDir]) {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function fetchFile(path) {
  return fetch(`${base}/file-content.json?token=${token}&path=${encodeURIComponent(path)}`);
}

describe("viewer file-content containment", () => {
  it("serves an allow-listed regular file", async () => {
    const response = await fetchFile("src/a.ts");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.content).toContain("export const a");
    expect(body.path).toBe("src/a.ts");
  });

  it("refuses a graph-listed symlink pointing outside the project", async () => {
    const response = await fetchFile("src/link.txt");
    expect([400, 403, 404]).toContain(response.status);
    const body = await response.text();
    expect(body).not.toContain("UA_CANARY_OUTSIDE_FILE_DO_NOT_SERVE");
  });

  it("rejects dot-dot, absolute and encoded traversal", async () => {
    for (const path of [
      "../outside.txt",
      "../../etc/passwd",
      "/etc/passwd",
      "..%2foutside.txt",
      "src/../../outside.txt",
    ]) {
      const response = await fetch(
        `${base}/file-content.json?token=${token}&path=${encodeURIComponent(path)}`,
      );
      expect([400, 403, 404]).toContain(response.status);
      const body = await response.text();
      expect(body).not.toContain("UA_CANARY_OUTSIDE_FILE_DO_NOT_SERVE");
    }
  });

  it("rejects a file that is not in the graph", async () => {
    writeFileSync(join(project, "src", "not-in-graph.ts"), "export const nope = 1;\n");
    const response = await fetchFile("src/not-in-graph.ts");
    expect(response.status).toBe(404);
  });

  it("rejects a non-loopback Host header (DNS rebinding)", async () => {
    const result = await rawRequest(`/knowledge-graph.json?token=${token}`, {
      Host: "evil.example",
    });
    expect(result.status).toBe(403);
    expect(result.body).not.toContain("security-fixture");
  });

  it("rejects a cross-origin request", async () => {
    const result = await rawRequest(`/knowledge-graph.json?token=${token}`, {
      Host: new URL(base).host,
      Origin: "http://evil.example",
    });
    expect(result.status).toBe(403);
    expect(result.body).not.toContain("security-fixture");
  });

  it("sets CSP and protective headers", async () => {
    const response = await fetchFile("src/a.ts");
    expect(response.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(response.headers.get("content-security-policy")).not.toContain("https:");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("exchanges a bootstrap token for an HttpOnly session cookie", async () => {
    const exchange = await rawRequest(
      "/session",
      {
        Host: new URL(base).host,
        Authorization: `Bearer ${token}`,
      },
      "POST",
    );
    expect(exchange.status).toBe(204);
    const setCookie = exchange.headers["set-cookie"];
    expect(Array.isArray(setCookie)).toBe(true);
    expect(setCookie[0]).toContain("HttpOnly");
    expect(setCookie[0]).toContain("SameSite=Strict");

    const cookie = setCookie[0].split(";")[0];
    const data = await rawRequest("/knowledge-graph.json", {
      Host: new URL(base).host,
      Cookie: cookie,
    });
    expect(data.status).toBe(200);
    expect(data.body).toContain("security-fixture");
  });

  it("rejects an invalid bootstrap token", async () => {
    const exchange = await rawRequest(
      "/session",
      {
        Host: new URL(base).host,
        Authorization: "Bearer wrong-token",
      },
      "POST",
    );
    expect(exchange.status).toBe(403);
  });
});

function rawRequest(path, headers, method = "GET") {
  const target = new URL(base);
  return new Promise((resolvePromise, rejectPromise) => {
    const req = httpRequest(
      {
        hostname: target.hostname,
        port: target.port,
        path,
        method,
        headers,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          resolvePromise({ status: res.statusCode, headers: res.headers, body });
        });
      },
    );
    req.on("error", rejectPromise);
    req.end();
  });
}
