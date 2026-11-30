import { describe, it, expect, afterAll } from "vitest";
import {
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { REPO_ROOT, makeTemp, cleanupTemp } from "./helpers.mjs";

afterAll(cleanupTemp);

const read = (relative) => readFileSync(join(REPO_ROOT, relative), "utf8");
const HAS_GITHUB = existsSync(join(REPO_ROOT, ".github"));
const HAS_WORKFLOWS = existsSync(join(REPO_ROOT, ".github", "workflows"));

// Forks may intentionally remove `.github` for local-only installs. The
// supply-chain checks remain relevant, but the CI-specific assertions only
// make sense when workflows are present.
describe.skipIf(!HAS_WORKFLOWS)("CI workflow integrity", () => {
  it("pins every third-party action to a commit SHA", () => {
    const dir = join(REPO_ROOT, ".github", "workflows");
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".yml"))) {
      const source = readFileSync(join(dir, file), "utf8");
      for (const match of source.matchAll(/uses:\s*([^\s#]+)@([^\s#]+)/g)) {
        const [, action, ref] = match;
        expect(ref, `${file}: ${action}`).toMatch(/^[0-9a-f]{40}$/);
      }
    }
  });

  it("installs with a frozen lockfile in every workflow", () => {
    const dir = join(REPO_ROOT, ".github", "workflows");
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".yml"))) {
      const source = readFileSync(join(dir, file), "utf8");
      if (!source.includes("pnpm install")) continue;
      expect(source, file).toContain("pnpm install --frozen-lockfile");
    }
  });
});

describe.skipIf(!HAS_GITHUB)("release checklist", () => {
  it("documents the release security checklist", () => {
    const checklist = read(".github/RELEASE_CHECKLIST.md");
    expect(checklist).toContain("SBOM");
    expect(checklist).toContain("sha256");
    expect(checklist).toContain("trust-sensitive");
  });
});

describe("release and installation integrity", () => {
  it("passes the dependency and binary integrity gates", () => {
    for (const script of [
      "scripts/check-dependency-integrity.mjs",
      "scripts/check-binary-provenance.mjs",
    ]) {
      const result = spawnSync(process.execPath, [join(REPO_ROOT, script)], {
        encoding: "utf8",
      });
      expect(result.status, `${script}\n${result.stderr}`).toBe(0);
    }
  });

  it("verifies a viewer digest and rejects a corrupted artifact", () => {
    const temp = makeTemp("ua-sec-digest-");
    const artifact = join(temp, "viewer.tgz");
    const sidecar = join(temp, "viewer.tgz.sha256");
    writeFileSync(artifact, "fixture artifact\n");
    const digest = createHash("sha256").update("fixture artifact\n").digest("hex");
    writeFileSync(sidecar, `${digest}  viewer.tgz\n`);

    const verify = join(
      REPO_ROOT,
      "understand-anything-plugin",
      "packages",
      "viewer",
      "scripts",
      "verify-digest.mjs",
    );
    expect(spawnSync(process.execPath, [verify, artifact, sidecar]).status).toBe(0);

    writeFileSync(artifact, "tampered\n");
    const rejected = spawnSync(process.execPath, [verify, artifact, sidecar], {
      encoding: "utf8",
    });
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toMatch(/Digest mismatch/);
  });

  it("requires verification before running the viewer tarball", () => {
    const skill = read(
      "understand-anything-plugin/skills/understand-dashboard/SKILL.md",
    );
    expect(skill).toContain("verify-digest.mjs");
    expect(skill).toContain("ask the user");
    expect(skill).not.toContain('npx --yes "$VIEWER_URL"');
  });

  it("does not silently install dependencies from skills", () => {
    for (const file of [
      "understand-anything-plugin/skills/understand/SKILL.md",
      "understand-anything-plugin/skills/understand-dashboard/SKILL.md",
      "understand-anything-plugin/skills/understand-figma/SKILL.md",
    ]) {
      const source = read(file);
      expect(source, file).not.toMatch(/2>\/dev\/null \|\| pnpm install/);
      expect(source.toLowerCase(), file).toContain("ask the user");
    }
  });
});
