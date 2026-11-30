#!/usr/bin/env node
/**
 * Surface dependency advisories and fail on runtime critical/high findings.
 *
 * Usage:
 *   pnpm audit --json > audit.json || true
 *   node scripts/check-advisories.mjs audit.json [--build-only astro,@astrojs]
 *
 * `--build-only` names packages that belong to optional build tooling (the
 * marketing site). Their advisories are reported and tracked, but do not block
 * runtime releases. Everything else at critical/high fails the gate.
 */
import { readFileSync } from "node:fs";

export function normaliseAudit(audit) {
  const findings = [];
  if (audit?.advisories && typeof audit.advisories === "object") {
    for (const advisory of Object.values(audit.advisories)) {
      if (!advisory || typeof advisory !== "object") continue;
      findings.push({
        module: advisory.module_name ?? "unknown",
        severity: String(advisory.severity ?? "unknown").toLowerCase(),
        title: advisory.title ?? "advisory",
        url: advisory.url ?? "",
      });
    }
    return findings;
  }
  if (audit?.vulnerabilities && typeof audit.vulnerabilities === "object") {
    for (const [name, entry] of Object.entries(audit.vulnerabilities)) {
      if (!entry || typeof entry !== "object") continue;
      findings.push({
        module: name,
        severity: String(entry.severity ?? "unknown").toLowerCase(),
        title: entry.via?.[0]?.title ?? entry.name ?? "advisory",
        url: entry.via?.[0]?.url ?? "",
      });
    }
  }
  return findings;
}

export function classify(findings, buildOnlyPrefixes = []) {
  const isBuildOnly = (module) =>
    buildOnlyPrefixes.some(
      (prefix) =>
        module === prefix || module.startsWith(`${prefix}/`) || module.startsWith(prefix),
    );
  return findings.map((finding) => ({
    ...finding,
    buildOnly: isBuildOnly(finding.module),
  }));
}

function main() {
  const [input, ...flags] = process.argv.slice(2);
  if (!input) {
    console.error("Usage: node scripts/check-advisories.mjs <audit.json> [--build-only pkg,...]");
    process.exit(2);
  }
  let buildOnly = [];
  const index = flags.indexOf("--build-only");
  if (index !== -1 && flags[index + 1]) {
    buildOnly = flags[index + 1].split(",").map((value) => value.trim()).filter(Boolean);
  }

  let audit;
  try {
    audit = JSON.parse(readFileSync(input, "utf8"));
  } catch (error) {
    console.error(`advisories: cannot read ${input}: ${error.message}`);
    process.exit(2);
  }

  const findings = classify(normaliseAudit(audit), buildOnly);
  if (findings.length === 0) {
    console.log("Advisories: none reported");
    return;
  }

  for (const finding of findings) {
    const tag =
      finding.severity === "critical" || finding.severity === "high"
        ? "[BLOCKING]"
        : "[tracked]";
    const scope = finding.buildOnly ? " (build-only)" : "";
    console.log(
      `${tag} ${finding.severity.toUpperCase()} ${finding.module}${scope}: ${finding.title} ${finding.url}`.trim(),
    );
  }

  const blocking = findings.filter(
    (finding) =>
      !finding.buildOnly &&
      (finding.severity === "critical" || finding.severity === "high"),
  );
  if (blocking.length > 0) {
    console.error(`advisories: ${blocking.length} runtime advisory(ies) must be fixed`);
    process.exit(1);
  }
  console.log("Advisories: no blocking runtime findings");
}

if (import.meta.url === `file://${process.argv[1]}`) main();
