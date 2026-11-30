import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Machine-local egress consent and auto-update state.
 *
 * This file is deliberately stored OUTSIDE the analyzed repository. A
 * committed project file (`.ua/config.json`) is advisory only: it can never
 * enable remote processing or unattended analysis on its own.
 */

export type EgressCategory = "C0" | "C1" | "C2";
export const ALL_EGRESS_CATEGORIES: readonly EgressCategory[] = [
  "C0",
  "C1",
  "C2",
];
export const DEFAULT_PROVIDER = "host-agent";
export const STATE_VERSION = 1;

export interface ConsentRecord {
  categories: EgressCategory[];
  grantedAt: string;
}

export interface ProjectState {
  autoUpdate?: boolean;
  consents?: Record<string, ConsentRecord>;
}

export interface MachineState {
  version: number;
  projects: Record<string, ProjectState>;
}

export interface EgressEvent {
  project: string;
  provider: string;
  stage: string;
  files: number;
  commit?: string;
  categories: EgressCategory[];
}

export class ConsentRequiredError extends Error {
  readonly code = "UA_CONSENT_REQUIRED";
  readonly project: string;
  readonly provider: string;
  readonly command: string;

  constructor(project: string, provider: string) {
    const command =
      `node "<SKILL_DIR>/consent.mjs" grant --project "${project}" ` +
      `--provider "${provider}" --categories C0,C2`;
    super(
      `Remote model processing is not authorized for this project.\n` +
        `Project: ${project}\nProvider: ${provider}\n` +
        `Ask the user, then run:\n  ${command}`,
    );
    this.name = "ConsentRequiredError";
    this.project = project;
    this.provider = provider;
    this.command = command;
  }
}

export function isOffline(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.UA_OFFLINE;
  return value === "1" || value === "true";
}

export function resolveStateDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.UA_STATE_DIR) return resolve(env.UA_STATE_DIR);
  if (process.platform === "win32") {
    return join(
      env.APPDATA || join(homedir(), "AppData", "Roaming"),
      "understand-anything",
    );
  }
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "understand-anything");
}

export function stateFilePath(env: NodeJS.ProcessEnv = process.env): string {
  return join(resolveStateDir(env), "state.json");
}

export function egressLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(resolveStateDir(env), "egress.jsonl");
}

export function canonicalProjectPath(projectRoot: string): string {
  const absolute = resolve(projectRoot);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

function emptyState(): MachineState {
  return { version: STATE_VERSION, projects: {} };
}

function normaliseState(raw: unknown): MachineState {
  if (!raw || typeof raw !== "object") return emptyState();
  const candidate = raw as Partial<MachineState>;
  const projects: Record<string, ProjectState> = {};
  if (candidate.projects && typeof candidate.projects === "object") {
    for (const [project, value] of Object.entries(candidate.projects)) {
      if (!value || typeof value !== "object") continue;
      const record = value as ProjectState;
      const consents: Record<string, ConsentRecord> = {};
      if (record.consents && typeof record.consents === "object") {
        for (const [provider, consent] of Object.entries(record.consents)) {
          if (!consent || typeof consent !== "object") continue;
          const categories = Array.isArray(consent.categories)
            ? consent.categories.filter((category): category is EgressCategory =>
                ALL_EGRESS_CATEGORIES.includes(category as EgressCategory),
              )
            : [];
          if (categories.length === 0) continue;
          consents[provider] = {
            categories,
            grantedAt:
              typeof consent.grantedAt === "string"
                ? consent.grantedAt
                : new Date(0).toISOString(),
          };
        }
      }
      projects[project] = {
        autoUpdate: record.autoUpdate === true,
        consents,
      };
    }
  }
  return { version: STATE_VERSION, projects };
}

export function loadState(env: NodeJS.ProcessEnv = process.env): MachineState {
  const file = stateFilePath(env);
  if (!existsSync(file)) return emptyState();
  try {
    return normaliseState(JSON.parse(readFileSync(file, "utf-8")));
  } catch {
    // A corrupt state file must fail closed: no consent, no auto-update.
    return emptyState();
  }
}

export function saveState(
  state: MachineState,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const dir = resolveStateDir(env);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // Windows and some filesystems do not implement POSIX modes.
  }
  const file = stateFilePath(env);
  const temporary = `${file}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, {
      encoding: "utf-8",
      mode: 0o600,
    });
    renameSync(temporary, file);
    try {
      chmodSync(file, 0o600);
    } catch {
      // best effort
    }
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // best effort cleanup
    }
    throw error;
  }
}

export function getProjectState(
  projectRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): ProjectState {
  const canonical = canonicalProjectPath(projectRoot);
  return loadState(env).projects[canonical] ?? {};
}

export function isAutoUpdateEnabled(
  projectRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return getProjectState(projectRoot, env).autoUpdate === true;
}

export function setAutoUpdate(
  projectRoot: string,
  enabled: boolean,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const canonical = canonicalProjectPath(projectRoot);
  const state = loadState(env);
  state.projects[canonical] = {
    ...state.projects[canonical],
    autoUpdate: enabled,
  };
  saveState(state, env);
}

export function hasConsent(
  projectRoot: string,
  provider: string = DEFAULT_PROVIDER,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const consent = getProjectState(projectRoot, env).consents?.[provider];
  return Boolean(consent && consent.categories.length > 0);
}

export function grantConsent(options: {
  projectRoot: string;
  provider?: string;
  categories?: EgressCategory[];
  env?: NodeJS.ProcessEnv;
}): ConsentRecord {
  const provider = options.provider ?? DEFAULT_PROVIDER;
  const categories =
    options.categories && options.categories.length > 0
      ? options.categories
      : [...ALL_EGRESS_CATEGORIES];
  for (const category of categories) {
    if (!ALL_EGRESS_CATEGORIES.includes(category)) {
      throw new Error(`Unknown egress category: ${category}`);
    }
  }

  const env = options.env ?? process.env;
  const canonical = canonicalProjectPath(options.projectRoot);
  const state = loadState(env);
  const record: ConsentRecord = {
    categories: [...new Set(categories)],
    grantedAt: new Date().toISOString(),
  };
  state.projects[canonical] = {
    ...state.projects[canonical],
    consents: {
      ...state.projects[canonical]?.consents,
      [provider]: record,
    },
  };
  saveState(state, env);
  return record;
}

export function revokeConsent(
  projectRoot: string,
  provider: string = DEFAULT_PROVIDER,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const canonical = canonicalProjectPath(projectRoot);
  const state = loadState(env);
  const project = state.projects[canonical];
  if (!project?.consents?.[provider]) return false;
  delete project.consents[provider];
  state.projects[canonical] = project;
  saveState(state, env);
  return true;
}

export function requireConsent(
  projectRoot: string,
  provider: string = DEFAULT_PROVIDER,
  env: NodeJS.ProcessEnv = process.env,
): ConsentRecord {
  if (isOffline(env)) {
    throw new ConsentRequiredError(
      canonicalProjectPath(projectRoot),
      provider,
    );
  }
  const consent = getProjectState(projectRoot, env).consents?.[provider];
  if (!consent || consent.categories.length === 0) {
    throw new ConsentRequiredError(
      canonicalProjectPath(projectRoot),
      provider,
    );
  }
  return consent;
}

/**
 * Append a metadata-only egress record. No file names, prompts or source text
 * are accepted by this API. Fails closed: if the record cannot be written, the
 * caller must not dispatch the model call.
 */
export function recordEgress(
  event: EgressEvent,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const dir = resolveStateDir(env);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = egressLogPath(env);
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    project: canonicalProjectPath(event.project),
    provider: event.provider,
    stage: event.stage,
    files: event.files,
    ...(event.commit ? { commit: event.commit } : {}),
    categories: event.categories,
  });
  appendFileSync(file, `${line}\n`, { encoding: "utf-8", mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    // best effort
  }
  try {
    statSync(file);
  } catch {
    throw new Error("Egress journal could not be verified; refusing to proceed");
  }
}

export function describeStatus(
  projectRoot: string,
  provider: string = DEFAULT_PROVIDER,
  env: NodeJS.ProcessEnv = process.env,
): {
  project: string;
  provider: string;
  consent: ConsentRecord | null;
  autoUpdate: boolean;
  offline: boolean;
  stateFile: string;
  egressLog: string;
} {
  const canonical = canonicalProjectPath(projectRoot);
  const project = getProjectState(projectRoot, env);
  return {
    project: canonical,
    provider,
    consent: project.consents?.[provider] ?? null,
    autoUpdate: project.autoUpdate === true,
    offline: isOffline(env),
    stateFile: stateFilePath(env),
    egressLog: egressLogPath(env),
  };
}
