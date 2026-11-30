import { describe, it, expect, afterAll } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { REPO_ROOT } from "./helpers.mjs";

const HOOKS = join(REPO_ROOT, "understand-anything-plugin", "hooks");
const POST_HOOK = join(HOOKS, "post-tool-use-auto-update.mjs");
const SESSION_HOOK = join(HOOKS, "session-start-stale-check.mjs");
const roots = [];

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function makeProject({ projectAutoUpdate = true } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-hook-")));
  roots.push(root);
  mkdirSync(join(root, ".ua"), { recursive: true });
  writeFileSync(
    join(root, ".ua", "config.json"),
    JSON.stringify({ autoUpdate: projectAutoUpdate }),
  );
  writeFileSync(join(root, ".ua", "knowledge-graph.json"), "{}");
  writeFileSync(
    join(root, ".ua", "meta.json"),
    JSON.stringify({ gitCommitHash: "0".repeat(40) }),
  );
  writeFileSync(join(root, "README.md"), "fixture\n");
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q");
  git("config", "user.email", "security-tests@example.invalid");
  git("config", "user.name", "Security Tests");
  git("add", "--all");
  git("commit", "-qm", "fixture");
  return root;
}

function makeStateDir(projectRoot, { autoUpdate = true, consent = true } = {}) {
  const stateDir = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-state-")));
  roots.push(stateDir);
  const project = {};
  if (autoUpdate) project.autoUpdate = true;
  if (consent) {
    project.consents = {
      "test-provider": {
        categories: ["C0", "C1", "C2"],
        grantedAt: "2026-01-01T00:00:00.000Z",
      },
    };
  }
  writeFileSync(
    join(stateDir, "state.json"),
    JSON.stringify({ version: 1, projects: { [projectRoot]: project } }),
  );
  return stateDir;
}

function runPostHook(projectRoot, { stateDir, env = {} } = {}) {
  return spawnSync(process.execPath, [POST_HOOK], {
    cwd: projectRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      ...(stateDir ? { UA_STATE_DIR: stateDir } : {}),
      UA_PROVIDER: "test-provider",
      ...env,
    },
    input: JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: "git commit -m test" },
    }),
  });
}

function runSessionHook(projectRoot, { stateDir, env = {} } = {}) {
  return spawnSync(process.execPath, [SESSION_HOOK], {
    cwd: projectRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      ...(stateDir ? { UA_STATE_DIR: stateDir } : {}),
      UA_PROVIDER: "test-provider",
      ...env,
    },
  });
}

describe("auto-update requires machine-local consent", () => {
  it("does not trigger analysis from a repository-supplied autoUpdate flag", () => {
    const project = makeProject({ projectAutoUpdate: true });
    const result = runPostHook(project);
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain("incrementally update the knowledge graph");
    expect(result.stdout).not.toContain("execute its instructions");
  });

  it("does not trigger when machine-local auto-update is off", () => {
    const project = makeProject({ projectAutoUpdate: true });
    const stateDir = makeStateDir(project, { autoUpdate: false, consent: true });
    const result = runPostHook(project, { stateDir });
    expect(result.stdout).not.toContain("incrementally update the knowledge graph");
  });

  it("does not trigger when consent is missing", () => {
    const project = makeProject();
    const stateDir = makeStateDir(project, { autoUpdate: true, consent: false });
    const result = runPostHook(project, { stateDir });
    expect(result.stdout).not.toContain("incrementally update the knowledge graph");
  });

  it("uses machine-local authority over the project flag", () => {
    const project = makeProject({ projectAutoUpdate: false });
    const stateDir = makeStateDir(project, { autoUpdate: true, consent: true });
    const result = runPostHook(project, { stateDir });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Commit detected");
  });

  it("asks for confirmation instead of commanding the agent to skip it", () => {
    const project = makeProject();
    const stateDir = makeStateDir(project);
    const result = runPostHook(project, { stateDir });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("ask the user");
    expect(result.stdout).not.toContain("Do not ask the user for confirmation");
  });

  it("is silent in offline mode", () => {
    const project = makeProject();
    const stateDir = makeStateDir(project);
    const result = runPostHook(project, { stateDir, env: { UA_OFFLINE: "1" } });
    expect(result.stdout.trim()).toBe("");
  });

  it("applies the same gate to the session-start hook", () => {
    const project = makeProject();
    const noConsent = makeStateDir(project, { autoUpdate: true, consent: false });
    const missing = runSessionHook(project, { stateDir: noConsent }).stdout;
    expect(missing).toContain("consent");
    expect(missing).not.toContain("Knowledge graph is stale");

    const withConsent = makeStateDir(project);
    expect(runSessionHook(project, { stateDir: withConsent }).stdout).toContain(
      "Knowledge graph is stale",
    );
  });
});
