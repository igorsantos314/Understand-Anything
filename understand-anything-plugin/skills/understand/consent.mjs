#!/usr/bin/env node
/**
 * consent.mjs — machine-local egress authorization and audit commands.
 *
 * Usage:
 *   node consent.mjs status   --project <dir> [--provider <id>] [--json]
 *   node consent.mjs grant    --project <dir> [--provider <id>] [--categories C0,C2]
 *   node consent.mjs revoke   --project <dir> [--provider <id>]
 *   node consent.mjs require  --project <dir> [--provider <id>]   # exit 2 when absent
 *   node consent.mjs auto-update on|off --project <dir>
 *   node consent.mjs record   --project <dir> --stage <name> --files <n>
 *                             [--provider <id>] [--commit <hash>] [--categories C0,C2]
 *   node consent.mjs log      [--limit <n>] [--json]
 *
 * State is stored outside the analyzed project (UA_STATE_DIR, XDG config or
 * %APPDATA%). No source text, file names or prompts are written to the audit
 * journal — metadata only.
 */
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(__dirname, "../..");
const require = createRequire(resolve(pluginRoot, "package.json"));

let core;
try {
  core = await import(pathToFileURL(require.resolve("@understand-anything/core")).href);
} catch {
  core = await import(pathToFileURL(resolve(pluginRoot, "packages/core/dist/index.js")).href);
}

const {
  ALL_EGRESS_CATEGORIES,
  DEFAULT_PROVIDER,
  ConsentRequiredError,
  canonicalProjectPath,
  describeStatus,
  egressLogPath,
  grantConsent,
  loadConfig,
  recordEgress,
  requireConsent,
  revokeConsent,
  setAutoUpdate,
} = core;

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const name = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      flags[name] = next;
      i++;
    } else {
      flags[name] = true;
    }
  }
  return { positionals, flags };
}

function categoriesFrom(flags) {
  if (!flags.categories) return [...ALL_EGRESS_CATEGORIES];
  return String(flags.categories)
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function projectFrom(flags) {
  return resolve(String(flags.project ?? process.cwd()));
}

function print(value, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
    return;
  }
  if (typeof value === "string") {
    process.stdout.write(`${value}\n`);
    return;
  }
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

const { positionals, flags } = parseArgs(process.argv.slice(2));
const command = positionals[0];
const provider = String(flags.provider ?? process.env.UA_PROVIDER ?? DEFAULT_PROVIDER);

try {
  switch (command) {
    case "status": {
      const project = projectFrom(flags);
      const status = describeStatus(project, provider);
      const config = loadConfig(project);
      const advisory = config.autoUpdate === true;
      if (advisory !== status.autoUpdate) {
        status.warning =
          `Project config requests autoUpdate=${advisory}, but this machine has ` +
          `autoUpdate=${status.autoUpdate}. Machine-local state wins.`;
      }
      print(status, Boolean(flags.json));
      break;
    }
    case "grant": {
      const project = projectFrom(flags);
      const record = grantConsent({
        projectRoot: project,
        provider,
        categories: categoriesFrom(flags),
      });
      print(
        `Consent recorded for ${canonicalProjectPath(project)} ` +
          `(provider ${provider}; categories ${record.categories.join(", ")}).`,
        Boolean(flags.json),
      );
      break;
    }
    case "revoke": {
      const project = projectFrom(flags);
      const removed = revokeConsent(project, provider);
      print(
        removed
          ? `Consent revoked for ${canonicalProjectPath(project)} (provider ${provider}).`
          : `No consent record existed for ${canonicalProjectPath(project)} (provider ${provider}).`,
        Boolean(flags.json),
      );
      break;
    }
    case "require": {
      const project = projectFrom(flags);
      const consent = requireConsent(project, provider);
      print(
        `Consent present for ${canonicalProjectPath(project)} ` +
          `(provider ${provider}; categories ${consent.categories.join(", ")}).`,
        Boolean(flags.json),
      );
      break;
    }
    case "auto-update": {
      const value = positionals[1];
      if (value !== "on" && value !== "off") {
        throw new Error("auto-update requires 'on' or 'off'");
      }
      const project = projectFrom(flags);
      setAutoUpdate(project, value === "on");
      print(
        `Machine-local auto-update ${value === "on" ? "enabled" : "disabled"} ` +
          `for ${canonicalProjectPath(project)}.`,
        Boolean(flags.json),
      );
      break;
    }
    case "record": {
      const project = projectFrom(flags);
      requireConsent(project, provider);
      if (!flags.stage) throw new Error("record requires --stage");
      const files = Number(flags.files ?? 0);
      if (!Number.isInteger(files) || files < 0) {
        throw new Error("record requires a non-negative integer --files");
      }
      recordEgress({
        project,
        provider,
        stage: String(flags.stage),
        files,
        commit: flags.commit ? String(flags.commit) : undefined,
        categories: categoriesFrom(flags),
      });
      print(`Egress recorded (${flags.stage}, ${files} file(s)).`, Boolean(flags.json));
      break;
    }
    case "log": {
      const file = egressLogPath();
      if (!existsSync(file)) {
        print(flags.json ? [] : "No egress records.", Boolean(flags.json));
        break;
      }
      const limit = Math.max(1, Number(flags.limit ?? 20));
      const lines = readFileSync(file, "utf-8")
        .split("\n")
        .filter(Boolean)
        .slice(-limit)
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return { malformed: true };
          }
        });
      print(lines, Boolean(flags.json));
      break;
    }
    default:
      process.stderr.write(
        "Usage: consent.mjs <status|grant|revoke|require|auto-update|record|log> " +
          "--project <dir> [options]\n",
      );
      process.exit(1);
  }
} catch (error) {
  if (error instanceof ConsentRequiredError || error?.code === "UA_CONSENT_REQUIRED") {
    process.stderr.write(`${error.message}\n`);
    process.exit(2);
  }
  process.stderr.write(`consent: ${error.message}\n`);
  process.exit(1);
}
