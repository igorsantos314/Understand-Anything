#!/usr/bin/env node
/**
 * Verify a downloaded artifact against a SHA-256 sidecar.
 *
 * Usage: node verify-digest.mjs <artifact> <artifact.sha256>
 * Exit 0 only when the digest matches.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const [artifact, sidecar] = process.argv.slice(2);
if (!artifact || !sidecar) {
  console.error("Usage: node verify-digest.mjs <artifact> <artifact.sha256>");
  process.exit(2);
}

const expected = readFileSync(sidecar, "utf8").trim().split(/\s+/)[0]?.toLowerCase();
if (!expected || !/^[0-9a-f]{64}$/.test(expected)) {
  console.error("Invalid SHA-256 sidecar");
  process.exit(2);
}
const actual = createHash("sha256").update(readFileSync(artifact)).digest("hex");
if (actual !== expected) {
  console.error(
    `Digest mismatch for ${artifact}\n  expected ${expected}\n  actual   ${actual}`,
  );
  process.exit(1);
}
console.log(`Verified SHA-256 ${actual}`);
