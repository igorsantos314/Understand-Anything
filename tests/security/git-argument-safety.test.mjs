import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./helpers.mjs";

const read = (relative) => readFileSync(join(REPO_ROOT, relative), "utf8");

describe("git argument safety", () => {
  it("resolves refs before diffing in the legacy helpers", () => {
    const source = read("understand-anything-plugin/packages/core/src/staleness.ts");
    expect(source).toContain("rev-parse");
    expect(source).toContain("--end-of-options");
    expect(source).toContain("ref.startsWith(\"-\")");
  });

  it("separates options and rejects option-shaped refs in MCP diff", () => {
    const source = read(
      "understand-anything-plugin/packages/mcp/lib/changed-files.mjs",
    );
    expect(source).toContain("--end-of-options");
    expect(source).toContain('base.startsWith("-")');
    expect(source).toContain('base.includes("..")');
  });

  it("does not interpolate project-derived values into shell git commands in skills", () => {
    for (const file of [
      "understand-anything-plugin/skills/understand/SKILL.md",
      "understand-anything-plugin/hooks/auto-update-prompt.md",
      "understand-anything-plugin/skills/understand-diff/SKILL.md",
      "understand-anything-plugin/skills/understand-chat/SKILL.md",
    ]) {
      const source = read(file);
      expect(source).not.toMatch(/git\s+diff\s+\$\{?[A-Za-z_]/);
      expect(source).not.toMatch(/git\s+diff\s+"?\$[A-Za-z_]+\.\.HEAD/);
    }
  });
});
