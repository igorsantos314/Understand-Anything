import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  egressLogPath,
  grantConsent,
  recordEgress,
} from "../../understand-anything-plugin/packages/core/dist/index.js";

let project;
let stateDir;
const env = () => ({ ...process.env, UA_STATE_DIR: stateDir });

beforeEach(() => {
  project = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-journal-project-")));
  stateDir = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-journal-state-")));
  grantConsent({ projectRoot: project, provider: "test-provider", env: env() });
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
  rmSync(stateDir, { recursive: true, force: true });
});

describe("egress journal", () => {
  it("records metadata only and never file names or content", () => {
    recordEgress(
      {
        project,
        provider: "test-provider",
        stage: "file-analyzer",
        files: 7,
        commit: "a".repeat(40),
        categories: ["C0", "C2"],
      },
      env(),
    );

    const file = egressLogPath(env());
    expect(existsSync(file)).toBe(true);
    const raw = readFileSync(file, "utf8");
    const entry = JSON.parse(raw.trim());
    expect(entry).toMatchObject({
      project,
      provider: "test-provider",
      stage: "file-analyzer",
      files: 7,
      commit: "a".repeat(40),
      categories: ["C0", "C2"],
    });
    expect(typeof entry.ts).toBe("string");
    expect(raw).not.toContain("secret");
    expect(raw).not.toContain("id_rsa");
    expect(raw).not.toContain("source");
  });

  it("creates the journal with owner-only permissions on POSIX", () => {
    recordEgress(
      {
        project,
        provider: "test-provider",
        stage: "tour-builder",
        files: 1,
        categories: ["C1"],
      },
      env(),
    );
    if (process.platform !== "win32") {
      const mode = statSync(egressLogPath(env())).mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });
});
