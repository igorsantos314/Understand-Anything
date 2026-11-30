import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ProjectScopeError,
  resolveProjectRootInScope,
  resolveProjectRoots,
} from "../../understand-anything-plugin/packages/mcp/lib/project-scope.mjs";

let root;
let other;
let symlinked;

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-mcp-root-")));
  other = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-mcp-other-")));
  mkdirSync(join(root, "apps", "service"), { recursive: true });
  mkdirSync(join(other, "private"), { recursive: true });
  symlinked = join(root, "linked");
  symlinkSync(other, symlinked);
});

afterAll(() => {
  for (const dir of [root, other]) rmSync(dir, { recursive: true, force: true });
});

describe("MCP project scoping", () => {
  it("accepts the authorized root and subdirectories", () => {
    const roots = resolveProjectRoots([root]);
    expect(resolveProjectRootInScope(root, roots)).toBe(root);
    expect(resolveProjectRootInScope(join(root, "apps", "service"), roots)).toBe(
      join(root, "apps", "service"),
    );
  });

  it("rejects paths outside the authorized root without echoing them", () => {
    const roots = resolveProjectRoots([root]);
    let message = "";
    try {
      resolveProjectRootInScope(other, roots);
    } catch (error) {
      expect(error).toBeInstanceOf(ProjectScopeError);
      message = error.message;
    }
    expect(message).toMatch(/outside the authorized scope/i);
    expect(message).not.toContain(other);
  });

  it("rejects a symlink that escapes the authorized root", () => {
    const roots = resolveProjectRoots([root]);
    expect(() => resolveProjectRootInScope(symlinked, roots)).toThrow(
      ProjectScopeError,
    );
  });

  it("supports multiple explicit roots at startup", () => {
    const roots = resolveProjectRoots([root, other]);
    expect(resolveProjectRootInScope(other, roots)).toBe(other);
  });

  it("defaults to the working directory root", () => {
    const roots = resolveProjectRoots([], { ...process.env, DEVIN_PROJECT_DIR: root });
    expect(resolveProjectRootInScope(undefined, roots, { ...process.env, DEVIN_PROJECT_DIR: root })).toBe(root);
  });
});
