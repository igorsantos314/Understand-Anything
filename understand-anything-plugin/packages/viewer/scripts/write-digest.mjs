#!/usr/bin/env node
/**
 * Write a SHA-256 sidecar next to the packed viewer tarball.
 *
 * Release process:
 *   pnpm --filter understand-anything-viewer pack:release
 *   gh release upload <tag> understand-anything-plugin/packages/viewer/understand-anything-viewer-*.tgz{,.sha256}
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const packageDir = join(here, "..");
const tarballs = readdirSync(packageDir).filter(
  (name) => name.endsWith(".tgz") && name.startsWith("understand-anything-viewer-"),
);
if (tarballs.length === 0) {
  console.error("No viewer tarball found; run npm pack first.");
  process.exit(1);
}
const latest = tarballs.sort().at(-1);
const digest = createHash("sha256")
  .update(readFileSync(join(packageDir, latest)))
  .digest("hex");
const sidecar = `${latest}.sha256`;
writeFileSync(join(packageDir, sidecar), `${digest}  ${latest}\n`);
console.log(`Wrote ${sidecar}`);
