import { describe, it, expect, afterAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createIgnoreFilter } from "../../understand-anything-plugin/packages/core/dist/index.js";
import { copyFixture, cleanupTemp, REPO_ROOT, writeFile } from "./helpers.mjs";

afterAll(cleanupTemp);

const SCAN = join(
  REPO_ROOT,
  "understand-anything-plugin",
  "skills",
  "understand",
  "scan-project.mjs",
);

describe("immutable secret deny-list", () => {
  it("excludes credential material by default", () => {
    const root = copyFixture("secrets");
    const filter = createIgnoreFilter(root);
    for (const path of [
      ".env",
      "id_rsa",
      "cert.pem",
      ".npmrc",
      ".aws/credentials",
    ]) {
      expect(filter.isIgnored(path), path).toBe(true);
      expect(filter.isSecurityExcluded(path), `${path} security flag`).toBe(true);
    }
  });

  it("keeps template env files scannable", () => {
    const root = copyFixture("secrets");
    const filter = createIgnoreFilter(root);
    expect(filter.isIgnored(".env.example")).toBe(false);
    expect(filter.isSecurityExcluded(".env.example")).toBe(false);
  });

  it("cannot be re-included by a project ignore negation", () => {
    const root = copyFixture("secrets");
    writeFile(root, ".understandignore", "!.env\n!id_rsa\n!.aws/credentials\n");
    const filter = createIgnoreFilter(root, ["!.env", "!id_rsa"]);
    expect(filter.isIgnored(".env")).toBe(true);
    expect(filter.isIgnored("id_rsa")).toBe(true);
    expect(filter.isIgnored(".aws/credentials")).toBe(true);
  });

  it("excludes secrets in the non-git walk fallback", () => {
    const root = copyFixture("secrets");
    writeFile(root, "src/app.ts", "export const ok = true;\n");
    const out = join(root, "scan-result.json");
    const result = spawnSync(process.execPath, [SCAN, root, out], {
      encoding: "utf8",
      env: { ...process.env, GIT_CEILING_DIRECTORIES: root },
    });
    expect(result.status, result.stderr).toBe(0);
    const scan = JSON.parse(readFileSync(out, "utf8"));
    const paths = scan.files.map((f) => f.path);
    expect(paths).toContain("src/app.ts");
    expect(paths).toContain(".env.example");
    for (const path of [".env", "id_rsa", "cert.pem", ".npmrc", ".aws/credentials"]) {
      expect(paths, path).not.toContain(path);
    }
    expect(scan.securityExcluded).toBeGreaterThanOrEqual(5);
  });

  it("does not persist secret contents into the scan fingerprint input", () => {
    const root = copyFixture("secrets");
    writeFile(root, "src/app.ts", "export const ok = true;\n");
    const out = join(root, "scan-result.json");
    spawnSync(process.execPath, [SCAN, root, out], { encoding: "utf8" });
    const raw = readFileSync(out, "utf8");
    expect(raw).not.toContain("UA_CANARY_SECRET");
    expect(raw).not.toContain("UA_CANARY_AWS_ID");
    expect(raw).not.toContain("UA_CANARY_NPM_TOKEN");
    expect(existsSync(join(root, ".env"))).toBe(true);
  });
});
