#!/usr/bin/env node
/**
 * Verify vendored binary provenance.
 *
 * Every `packages/* /PROVENANCE.json` describes one artifact and its SHA-256.
 * A missing record, missing artifact or digest mismatch fails the release gate.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packagesDir = join(root, "understand-anything-plugin", "packages");

const packageDirs = readdirSync(packagesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => join(packagesDir, entry.name));

let checked = 0;
const failures = [];

for (const dir of packageDirs) {
  const recordPath = join(dir, "PROVENANCE.json");
  const hasBinaries = readdirSync(dir).some((name) =>
    [".wasm", ".node", ".so", ".dylib", ".dll"].some((ext) => name.endsWith(ext)),
  );
  if (!existsSync(recordPath)) {
    if (hasBinaries) {
      failures.push(
        `${dir}: binary artifact present without PROVENANCE.json`,
      );
    }
    continue;
  }

  let record;
  try {
    record = JSON.parse(readFileSync(recordPath, "utf8"));
  } catch (error) {
    failures.push(`${recordPath}: invalid JSON (${error.message})`);
    continue;
  }

  const artifact = join(dir, record.artifact ?? "");
  if (!record.artifact || !existsSync(artifact)) {
    failures.push(`${recordPath}: artifact not found`);
    continue;
  }
  if (!/^[0-9a-f]{64}$/i.test(record.sha256 ?? "")) {
    failures.push(`${recordPath}: invalid sha256`);
    continue;
  }
  const actual = createHash("sha256")
    .update(readFileSync(artifact))
    .digest("hex");
  if (actual !== record.sha256.toLowerCase()) {
    failures.push(
      `${artifact}: digest mismatch (expected ${record.sha256}, got ${actual})`,
    );
    continue;
  }
  if (!record.source || !record.revision) {
    failures.push(`${recordPath}: source and revision are required`);
    continue;
  }
  checked++;
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`provenance: ${failure}`);
  process.exit(1);
}
console.log(`Binary provenance OK (${checked} artifact(s) verified)`);
