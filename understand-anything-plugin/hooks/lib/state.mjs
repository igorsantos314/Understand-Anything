/**
 * Read-only view of machine-local security state for hooks.
 *
 * Hooks run before the plugin's TypeScript packages are guaranteed to be
 * built, so this module intentionally depends only on Node built-ins. The
 * write side lives in @understand-anything/core (consent.ts) and uses the same
 * file format: `state.json` with per-project autoUpdate and consents.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const DEFAULT_PROVIDER = "host-agent";

export function isOffline(env = process.env) {
  return env.UA_OFFLINE === "1" || env.UA_OFFLINE === "true";
}

export function resolveStateDir(env = process.env) {
  if (env.UA_STATE_DIR) return resolve(env.UA_STATE_DIR);
  if (process.platform === "win32") {
    return join(
      env.APPDATA || join(homedir(), "AppData", "Roaming"),
      "understand-anything",
    );
  }
  return join(
    env.XDG_CONFIG_HOME || join(homedir(), ".config"),
    "understand-anything",
  );
}

export function canonicalProjectPath(projectRoot, realpath = realpathSync) {
  const absolute = resolve(projectRoot);
  try {
    return realpath(absolute);
  } catch {
    return absolute;
  }
}

export function loadState(env = process.env) {
  const file = join(resolveStateDir(env), "state.json");
  if (!existsSync(file)) return { version: 1, projects: {} };
  try {
    const raw = JSON.parse(readFileSync(file, "utf-8"));
    if (!raw || typeof raw !== "object" || typeof raw.projects !== "object") {
      return { version: 1, projects: {} };
    }
    return raw;
  } catch {
    // Corrupt state fails closed.
    return { version: 1, projects: {} };
  }
}

export function getProjectState(projectRoot, env = process.env) {
  const canonical = canonicalProjectPath(projectRoot);
  return loadState(env).projects[canonical] ?? {};
}

export function isAutoUpdateEnabled(projectRoot, env = process.env) {
  return getProjectState(projectRoot, env).autoUpdate === true;
}

export function hasConsent(projectRoot, provider = DEFAULT_PROVIDER, env = process.env) {
  const consent = getProjectState(projectRoot, env).consents?.[provider];
  return Boolean(consent && Array.isArray(consent.categories) && consent.categories.length > 0);
}

export function consentCommand(pluginRoot, projectRoot, provider) {
  return (
    `node "${join(pluginRoot, "skills", "understand", "consent.mjs")}" grant ` +
    `--project "${canonicalProjectPath(projectRoot)}" --provider "${provider}"`
  );
}
