import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { REPO_ROOT } from "./helpers.mjs";

const SCAN_ROOTS = [
  join(REPO_ROOT, "understand-anything-plugin"),
  join(REPO_ROOT, "scripts"),
];
const EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", "tests", "__tests__"]);

// Built from fragments so this file does not match itself if the scan scope
// ever expands to the test tree.
const DYNAMIC_EXECUTION = [
  new RegExp("\\bnew\\s+" + "Function\\s*\\("),
  new RegExp("\\b" + "eval\\s*\\("),
  new RegExp("\\bvm\\." + "run"),
];

function* sourceFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* sourceFiles(path);
    } else if (entry.isFile()) {
      const dot = entry.name.lastIndexOf(".");
      if (dot !== -1 && EXTENSIONS.has(entry.name.slice(dot))) yield path;
    }
  }
}

describe("no dynamic code execution in shipped code", () => {
  it("contains no eval, Function constructor or vm.run* usage", () => {
    const findings = [];
    for (const root of SCAN_ROOTS) {
      if (!statSync(root).isDirectory()) continue;
      for (const file of sourceFiles(resolve(root))) {
        const source = readFileSync(file, "utf8");
        for (const pattern of DYNAMIC_EXECUTION) {
          if (pattern.test(source)) {
            findings.push(`${file}: ${pattern}`);
          }
        }
      }
    }
    expect(findings).toEqual([]);
  });
});
