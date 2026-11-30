import { describe, it, expect, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const INSTALL = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "install.sh",
);
const roots = [];

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function makeRemote() {
  const work = realpathSync(mkdtempSync(join(tmpdir(), "ua-install-work-")));
  const bare = realpathSync(mkdtempSync(join(tmpdir(), "ua-install-bare-")));
  roots.push(work, bare);
  git(bare, ["init", "--bare", "-q"]);
  git(work, ["init", "-q", "-b", "main"]);
  git(work, ["config", "user.email", "install-tests@example.invalid"]);
  git(work, ["config", "user.name", "Install Tests"]);
  mkdirSync(join(work, "understand-anything-plugin", "skills", "understand"), {
    recursive: true,
  });
  writeFileSync(
    join(work, "understand-anything-plugin", "skills", "understand", "SKILL.md"),
    "# fixture skill\n",
  );
  writeFileSync(
    join(work, "understand-anything-plugin", "package.json"),
    JSON.stringify({ name: "fixture", version: "0.0.0" }),
  );
  writeFileSync(join(work, "VERSION"), "v1\n");
  git(work, ["add", "--all"]);
  git(work, ["commit", "-qm", "v1"]);
  git(work, ["tag", "v1"]);
  const v1 = git(work, ["rev-parse", "HEAD"]);
  writeFileSync(join(work, "VERSION"), "v2\n");
  git(work, ["add", "--all"]);
  git(work, ["commit", "-qm", "v2"]);
  const v2 = git(work, ["rev-parse", "HEAD"]);
  git(work, ["remote", "add", "origin", bare]);
  git(work, ["push", "-q", "origin", "main", "--tags"]);
  return { bare, v1, v2 };
}

function runInstall({ home, repoUrl, ref, args = ["opencode"], extraEnv = {} }) {
  return spawnSync("bash", [INSTALL, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: home,
      UA_REPO_URL: repoUrl,
      UA_REF: ref,
      UA_YES: "1",
      ...extraEnv,
    },
  });
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("pinned installer", () => {
  it("installs exactly the requested tag and reports the revision", () => {
    const { bare, v1, v2 } = makeRemote();
    const home = realpathSync(mkdtempSync(join(tmpdir(), "ua-install-home-")));
    roots.push(home);
    const repoDir = join(home, ".understand-anything", "repo");

    const result = runInstall({
      home,
      repoUrl: bare,
      ref: "v1",
    });
    expect(result.status, result.stderr).toBe(0);
    expect(git(repoDir, ["rev-parse", "HEAD"])).toBe(v1);
    expect(git(repoDir, ["rev-parse", "HEAD"])).not.toBe(v2);
    expect(result.stdout + result.stderr).toContain(`Revision: ${v1}`);
  });

  it("refuses to update over local commits", () => {
    const { bare } = makeRemote();
    const home = realpathSync(mkdtempSync(join(tmpdir(), "ua-install-home-")));
    roots.push(home);
    const repoDir = join(home, ".understand-anything", "repo");

    expect(runInstall({ home, repoUrl: bare, ref: "main" }).status).toBe(0);
    writeFileSync(join(repoDir, "LOCAL"), "local change\n");
    git(repoDir, ["add", "--all"]);
    git(repoDir, [
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-qm",
      "local",
    ]);

    const update = runInstall({
      home,
      repoUrl: bare,
      ref: "main",
      args: ["--update"],
    });
    expect(update.status).not.toBe(0);
    expect(update.stderr).toMatch(/local commit/i);
  });
});
