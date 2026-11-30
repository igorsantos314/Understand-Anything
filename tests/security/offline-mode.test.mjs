import { describe, it, expect, afterAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { copyFixture, cleanupTemp, makeTemp, REPO_ROOT, writeFile } from "./helpers.mjs";

afterAll(cleanupTemp);

const OFFLINE = join(
  REPO_ROOT,
  "understand-anything-plugin",
  "skills",
  "understand",
  "offline-scan.mjs",
);
const CONSENT = join(
  REPO_ROOT,
  "understand-anything-plugin",
  "skills",
  "understand",
  "consent.mjs",
);

describe("offline mode", () => {
  it("produces structural scan and fingerprints without a model call", () => {
    const root = copyFixture("secrets");
    writeFile(root, "src/app.ts", "export const a = 1;\n");
    const result = spawnSync(process.execPath, [OFFLINE, root], {
      encoding: "utf8",
      env: { ...process.env, UA_OFFLINE: "1" },
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("0 model calls");

    const scan = JSON.parse(
      readFileSync(join(root, ".ua", "intermediate", "scan-result.json"), "utf8"),
    );
    expect(scan.files.map((file) => file.path)).toContain("src/app.ts");
    expect(scan.files.map((file) => file.path)).not.toContain(".env");
    expect(scan.securityExcluded).toBeGreaterThan(0);

    expect(existsSync(join(root, ".ua", "fingerprints.json"))).toBe(true);
    const fingerprints = JSON.parse(
      readFileSync(join(root, ".ua", "fingerprints.json"), "utf8"),
    );
    const keys = Object.keys(fingerprints.files ?? {});
    for (const denied of [".env", "id_rsa", "cert.pem", ".npmrc", ".aws/credentials"]) {
      expect(keys).not.toContain(denied);
    }
    expect(JSON.stringify(fingerprints)).not.toContain("UA_CANARY");
  });

  it("refuses egress authorization in offline mode", () => {
    const root = makeTemp("ua-sec-offline-consent-");
    const state = makeTemp("ua-sec-offline-state-");
    const result = spawnSync(
      process.execPath,
      [CONSENT, "require", "--project", root, "--provider", "test-provider"],
      {
        encoding: "utf8",
        env: { ...process.env, UA_STATE_DIR: state, UA_OFFLINE: "1" },
      },
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/not authorized/i);
  });

  it("refuses to fingerprint a deny-listed path supplied directly", () => {
    const root = copyFixture("secrets");
    const input = join(root, "fingerprint-input.json");
    writeFile(
      root,
      "fingerprint-input.json",
      JSON.stringify({
        projectRoot: root,
        filePaths: [".env", "cert.pem"],
        gitCommitHash: "0".repeat(40),
      }),
    );
    const result = spawnSync(
      process.execPath,
      [
        join(
          REPO_ROOT,
          "understand-anything-plugin",
          "skills",
          "understand",
          "build-fingerprints.mjs",
        ),
        input,
      ],
      { encoding: "utf8" },
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/security-excluded/i);
  });
});
