import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ConsentRequiredError,
  grantConsent,
  hasConsent,
  isAutoUpdateEnabled,
  isOffline,
  requireConsent,
  revokeConsent,
  setAutoUpdate,
  stateFilePath,
} from "../../understand-anything-plugin/packages/core/dist/index.js";

let project;
let stateDir;
const env = () => ({ ...process.env, UA_STATE_DIR: stateDir });

beforeEach(() => {
  project = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-consent-project-")));
  stateDir = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-consent-state-")));
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
  rmSync(stateDir, { recursive: true, force: true });
});

describe("machine-local consent store", () => {
  it("denies by default", () => {
    expect(hasConsent(project, "test-provider", env())).toBe(false);
    expect(isAutoUpdateEnabled(project, env())).toBe(false);
    expect(() => requireConsent(project, "test-provider", env())).toThrow(
      ConsentRequiredError,
    );
  });

  it("grants, persists and revokes per project and provider", () => {
    const record = grantConsent({
      projectRoot: project,
      provider: "test-provider",
      categories: ["C0", "C2"],
      env: env(),
    });
    expect(record.categories).toEqual(["C0", "C2"]);
    expect(hasConsent(project, "test-provider", env())).toBe(true);
    expect(hasConsent(project, "other-provider", env())).toBe(false);
    expect(requireConsent(project, "test-provider", env()).grantedAt).toBe(
      record.grantedAt,
    );

    // Persisted outside the project.
    expect(existsSync(stateFilePath(env()))).toBe(true);
    expect(existsSync(join(project, "state.json"))).toBe(false);

    expect(revokeConsent(project, "test-provider", env())).toBe(true);
    expect(hasConsent(project, "test-provider", env())).toBe(false);
    expect(revokeConsent(project, "test-provider", env())).toBe(false);
  });

  it("does not carry consent across a project move", () => {
    grantConsent({ projectRoot: project, provider: "test-provider", env: env() });
    const moved = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-consent-moved-")));
    try {
      expect(hasConsent(moved, "test-provider", env())).toBe(false);
    } finally {
      rmSync(moved, { recursive: true, force: true });
    }
  });

  it("stores auto-update authority outside the repository", () => {
    setAutoUpdate(project, true, env());
    expect(isAutoUpdateEnabled(project, env())).toBe(true);
    const raw = readFileSync(stateFilePath(env()), "utf8");
    expect(raw).toContain(project);
    setAutoUpdate(project, false, env());
    expect(isAutoUpdateEnabled(project, env())).toBe(false);
  });

  it("fails closed on corrupt state", () => {
    writeFileSync(stateFilePath(env()), "{not json");
    expect(hasConsent(project, "test-provider", env())).toBe(false);
    expect(isAutoUpdateEnabled(project, env())).toBe(false);
    expect(() => requireConsent(project, "test-provider", env())).toThrow(
      ConsentRequiredError,
    );
  });

  it("treats offline as no egress authorization", () => {
    grantConsent({ projectRoot: project, provider: "test-provider", env: env() });
    expect(isOffline({ UA_OFFLINE: "1" })).toBe(true);
    expect(() =>
      requireConsent(project, "test-provider", { ...env(), UA_OFFLINE: "1" }),
    ).toThrow(ConsentRequiredError);
  });
});
