#!/usr/bin/env node
/**
 * session-start-stale-check.mjs — SessionStart hook for the Understand
 * Anything auto-update feature.
 *
 * Emits context only when machine-local auto-update is enabled AND consent is
 * recorded for this project/provider. A committed `.ua/config.json` is never
 * sufficient on its own.
 *
 * Set UNDERSTAND_AUTO_UPDATE_PROMPT to override the prompt path.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PROVIDER,
  consentCommand,
  hasConsent,
  isAutoUpdateEnabled,
  isOffline,
} from './lib/state.mjs';

const PROMPT_PATH = process.env.UNDERSTAND_AUTO_UPDATE_PROMPT
  ?? fileURLToPath(new URL('./auto-update-prompt.md', import.meta.url));
const PLUGIN_ROOT = dirname(dirname(PROMPT_PATH));
const UA_DIR = existsSync('.understand-anything') ? '.understand-anything' : '.ua';

function stale() {
  if (!existsSync(`${UA_DIR}/knowledge-graph.json`)) return false;

  let graphCommit;
  try {
    graphCommit = JSON.parse(readFileSync(`${UA_DIR}/meta.json`, 'utf8')).gitCommitHash;
  } catch {
    return false;
  }
  if (!graphCommit) return false;

  let head;
  try {
    head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return false;
  }
  return graphCommit !== head;
}

function emit(additionalContext) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext,
      },
    }),
  );
}

if (!isOffline() && isAutoUpdateEnabled(process.cwd())) {
  const provider = process.env.UA_PROVIDER || DEFAULT_PROVIDER;
  if (!hasConsent(process.cwd(), provider)) {
    emit(
      `[understand-anything] Machine-local consent is required before any ` +
        `analyzed content is sent to a model. You must ask the user to review and run: ` +
        `${consentCommand(PLUGIN_ROOT, process.cwd(), provider)}. ` +
        `Do not analyze or send source until consent is recorded.`,
    );
  } else if (stale()) {
    emit(
      `[understand-anything] Knowledge graph is stale. Read the file at ` +
        `${PROMPT_PATH} and follow its instructions to check for structural ` +
        `changes. You must ask the user before sending analyzed content if this ` +
        `project is not trusted for unattended egress.`,
    );
  }
}
