#!/usr/bin/env node
/**
 * Dependency integrity gate.
 *
 * Checks that are cheap, deterministic and do not require the network:
 *   - every workspace manifest resolves through the lockfile (CI runs
 *     `pnpm install --frozen-lockfile` as the authoritative check);
 *   - no dependency is declared as a git URL, tarball URL or absolute path;
 *   - workspace packages declare no implicit lifecycle scripts;
 *   - the build-script allow-list is present and non-empty.
 */
import { readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];

const MANIFESTS = [
  "package.json",
  "understand-anything-plugin/package.json",
  "understand-anything-plugin/packages/core/package.json",
  "understand-anything-plugin/packages/dashboard/package.json",
  "understand-anything-plugin/packages/mcp/package.json",
  "understand-anything-plugin/packages/viewer/package.json",
  "understand-anything-plugin/packages/tree-sitter-dart-wasm/package.json",
  "understand-anything-plugin/packages/tree-sitter-swift-wasm/package.json",
  "homepage/package.json",
];

const LIFECYCLE = ["preinstall", "install", "postinstall", "prepare"];
const UNSAFE_SPEC = /^(?:git\+|git:|https?:|file:|link:|portal:)/;

function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

for (const relative of MANIFESTS) {
  const path = join(root, relative);
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    failures.push(`${relative}: cannot read manifest (${error.message})`);
    continue;
  }

  for (const field of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ]) {
    for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
      if (typeof spec !== "string") {
        failures.push(`${relative}: ${field}.${name} is not a string`);
        continue;
      }
      if (UNSAFE_SPEC.test(spec)) {
        failures.push(
          `${relative}: ${field}.${name} uses a non-registry spec: ${spec}`,
        );
      }
      if (isDirectory(join(root, spec))) {
        failures.push(
          `${relative}: ${field}.${name} points at a local directory: ${spec}`,
        );
      }
    }
  }

  const scripts = manifest.scripts ?? {};
  for (const hook of LIFECYCLE) {
    if (!scripts[hook]) continue;
    // The root prepare builds the core package; it is audited and expected.
    if (relative === "package.json" && hook === "prepare") continue;
    failures.push(
      `${relative}: lifecycle script "${hook}" must be reviewed and allow-listed`,
    );
  }
}

const workspace = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8");
if (!/allowBuilds:/.test(workspace)) {
  failures.push("pnpm-workspace.yaml: allowBuilds allow-list is missing");
}
const allowBuilds = workspace
  .split("\n")
  .filter((line) => /^\s{2}['"]?[\w@/.-]+['"]?:\s*true/.test(line));
if (allowBuilds.length === 0) {
  failures.push("pnpm-workspace.yaml: allowBuilds is empty");
}

const lockfile = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");
if (!/^lockfileVersion:\s*'?9/m.test(lockfile)) {
  failures.push("pnpm-lock.yaml: unexpected lockfile version");
}
if (!/integrity:\s*sha512-/.test(lockfile)) {
  failures.push("pnpm-lock.yaml: no integrity hashes found");
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`dependencies: ${failure}`);
  process.exit(1);
}
console.log(
  `Dependency integrity OK (${MANIFESTS.length} manifests, ` +
    `${allowBuilds.length} allowed build script(s))`,
);
