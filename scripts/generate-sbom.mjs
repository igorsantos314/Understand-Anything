#!/usr/bin/env node
/**
 * Generate a CycloneDX-style SBOM from the installed workspace graph.
 *
 * Usage: node scripts/generate-sbom.mjs [output.json]
 *
 * Uses `pnpm list -r --json --depth Infinity`, so it reflects the resolved
 * lockfile rather than manifest ranges. The output is intentionally minimal
 * (name, version, purl) and contains no source or environment data.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

function runPnpm(args) {
  try {
    return execFileSync("pnpm", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    if (error?.code === "ENOENT") {
      return execFileSync("corepack", ["pnpm", ...args], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      });
    }
    throw error;
  }
}

const projects = JSON.parse(runPnpm(["list", "-r", "--json", "--depth", "Infinity"]));
const components = new Map();

function add(name, version) {
  if (!name || !version) return;
  const key = `${name}@${version}`;
  if (components.has(key)) return;
  components.set(key, {
    type: "library",
    name,
    version,
    purl: `pkg:npm/${name.replace("@", "%40")}@${version}`,
  });
}

function walk(dependencies) {
  if (!dependencies || typeof dependencies !== "object") return;
  for (const [name, info] of Object.entries(dependencies)) {
    if (!info || typeof info !== "object") continue;
    add(name, info.version);
    walk(info.dependencies);
  }
}

for (const project of projects) {
  add(project.name, project.version);
  walk(project.dependencies);
  walk(project.devDependencies);
  for (const [section, deps] of Object.entries(project)) {
    if (section === "dependencies" || section === "devDependencies") continue;
    if (deps && typeof deps === "object" && !Array.isArray(deps)) {
      for (const [name, version] of Object.entries(deps)) {
        if (typeof version === "string") add(name, version);
      }
    }
  }
}

const sbom = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  version: 1,
  metadata: {
    component: {
      type: "application",
      name: "understand-anything",
      version: JSON.parse(runPnpm(["list", "-r", "--json", "--depth", "0"]))?.[0]
        ?.version ?? "unknown",
    },
  },
  components: [...components.values()].sort((a, b) => a.name.localeCompare(b.name)),
};

const output = resolve(process.argv[2] ?? "sbom.cdx.json");
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(sbom, null, 2)}\n`);
console.log(`Wrote ${output} (${sbom.components.length} components)`);
