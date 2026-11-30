import { describe, it, expect, afterAll } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { getChangedFiles, isStale } from "../../understand-anything-plugin/packages/core/dist/index.js";
import { makeTemp, initGitRepo, writeFile, cleanupTemp } from "./helpers.mjs";

afterAll(cleanupTemp);

function repo() {
  const root = makeTemp("ua-sec-git-");
  writeFile(root, "src/a.ts", "export const a = 1;\n");
  initGitRepo(root);
  return root;
}

describe("git ref validation", () => {
  it("rejects --output option injection from project metadata", () => {
    const root = repo();
    const target = join(root, "ua-canary-output");
    const result = getChangedFiles(root, `--output=${target}`);
    expect(result).toEqual([]);
    expect(existsSync(target)).toBe(false);
    expect(existsSync(`${target}..HEAD`)).toBe(false);
  });

  it("rejects leading-dash revisions in isStale", () => {
    const root = repo();
    const target = join(root, "ua-canary-stale");
    const result = isStale(root, `--output=${target}`);
    expect(result.stale).toBe(false);
    expect(existsSync(target)).toBe(false);
    expect(existsSync(`${target}..HEAD`)).toBe(false);
  });

  it("still resolves normal hashes and refs", () => {
    const root = repo();
    expect(getChangedFiles(root, "HEAD")).toEqual([]);
    expect(getChangedFiles(root, "HEAD~0")).toEqual([]);
  });
});
