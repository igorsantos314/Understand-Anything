// Shared helpers for the security regression suite.
// Every fixture is synthetic: no real credentials, hosts or private data.
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SECURITY_TESTS_DIR = dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = join(SECURITY_TESTS_DIR, "fixtures");
export const REPO_ROOT = resolve(SECURITY_TESTS_DIR, "..", "..");

const tempRoots = [];

/** Copy a fixture tree into a fresh temp directory. */
export function copyFixture(name) {
  const target = mkdtempSync(join(tmpdir(), `ua-sec-${name.replace(/[^\w.-]+/g, "-")}-`));
  tempRoots.push(target);
  cpSync(join(FIXTURES_DIR, name), target, { recursive: true });
  return target;
}

/** Create an empty temp directory tracked for cleanup. */
export function makeTemp(prefix = "ua-sec-") {
  const target = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(target);
  return target;
}

/** Initialise a git repo with one commit. */
export function initGitRepo(root) {
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  git("config", "user.email", "security-tests@example.invalid");
  git("config", "user.name", "Security Tests");
  git("add", "--all");
  git("commit", "-qm", "fixture baseline");
  return git;
}

export function writeFile(root, relativePath, content = "fixture\n") {
  const absolute = join(root, relativePath);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
  return absolute;
}

/** Minimal valid knowledge graph for viewer/sanitizer tests. */
export function makeGraph({ filePath = "src/a.ts", nodeId, extraNodes = [] } = {}) {
  const id = nodeId ?? `file:${filePath}`;
  return {
    version: "1.0.0",
    project: {
      name: "security-fixture",
      languages: ["typescript"],
      frameworks: [],
      description: "synthetic fixture",
      analyzedAt: "2026-01-01T00:00:00.000Z",
      gitCommitHash: "0".repeat(40),
    },
    nodes: [
      {
        id,
        type: "file",
        name: "a.ts",
        filePath,
        summary: "fixture",
        tags: ["fixture"],
        complexity: "simple",
      },
      ...extraNodes,
    ],
    edges: [],
    layers: [{ id: "layer:fixture", name: "Fixture", description: "d", nodeIds: [id] }],
    tour: [{ order: 1, title: "Fixture", description: "d", nodeIds: [id] }],
  };
}

export function cleanupTemp() {
  for (const root of tempRoots.splice(0)) {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // best effort
    }
  }
}
