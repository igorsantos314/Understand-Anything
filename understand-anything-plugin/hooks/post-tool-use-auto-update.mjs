import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PROVIDER,
  consentCommand,
  hasConsent,
  isAutoUpdateEnabled,
  isOffline,
} from './lib/state.mjs';

// Prefer the host-provided plugin root (Claude Code and Devin both set
// CLAUDE_PLUGIN_ROOT for plugin hooks); fall back to the script's own
// location, since the update prompt ships next to this script.
const PROMPT_PATH = process.env.CLAUDE_PLUGIN_ROOT
  ? `${process.env.CLAUDE_PLUGIN_ROOT}/hooks/auto-update-prompt.md`
  : fileURLToPath(new URL('./auto-update-prompt.md', import.meta.url));
const PLUGIN_ROOT = dirname(dirname(PROMPT_PATH));

const COMMIT_COMMAND = /git\s+(commit|merge|cherry-pick|rebase)/;
const TRUST_SENSITIVE_PATHS = new Set([
  '.understandignore',
  '.ua/.understandignore',
  '.ua/config.json',
  '.understand-anything/.understandignore',
  '.understand-anything/config.json',
]);

function findDataDir() {
  return existsSync('.understand-anything') ? '.understand-anything' : '.ua';
}

function projectAutoUpdate(dataDir) {
  try {
    const config = JSON.parse(readFileSync(`${dataDir}/config.json`, 'utf8'));
    return config.autoUpdate === true;
  } catch {
    return false;
  }
}

function committedPaths() {
  try {
    const output = execFileSync(
      'git',
      ['show', '--name-only', '--pretty=format:', 'HEAD'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return output.split('\n').map((line) => line.trim()).filter(Boolean);
  } catch {
    return null;
  }
}

function commitNeedsConfirmation() {
  const paths = committedPaths();
  if (paths === null) return true;
  return paths.some((path) => TRUST_SENSITIVE_PATHS.has(path));
}

async function readStdin() {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;
  return input;
}

function emit(additionalContext) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext,
      },
    }),
  );
}

async function main() {
  let payload;
  try {
    payload = JSON.parse(await readStdin());
  } catch {
    return;
  }

  const command = payload?.tool_input?.command;
  if (typeof command !== 'string' || !COMMIT_COMMAND.test(command)) return;

  // Offline is an absolute no-egress mode.
  if (isOffline()) return;

  const dataDir = findDataDir();
  if (!existsSync(`${dataDir}/knowledge-graph.json`)) return;

  // Machine-local state is authoritative. A committed `.ua/config.json` is
  // advisory only and can never enable unattended egress on its own.
  const project = process.cwd();
  const provider = process.env.UA_PROVIDER || DEFAULT_PROVIDER;
  const advisory = projectAutoUpdate(dataDir);
  if (!isAutoUpdateEnabled(project)) {
    return;
  }

  if (!hasConsent(project, provider)) {
    emit(
      `[understand-anything] Machine-local consent is required before any ` +
        `analyzed content is sent to a model. You must ask the user to review and run: ` +
        `${consentCommand(PLUGIN_ROOT, project, provider)}. ` +
        `Do not analyze or send source until consent is recorded.` +
        (advisory
          ? ' The project config asks for autoUpdate, but project files cannot grant consent.'
          : ''),
    );
    return;
  }

  if (commitNeedsConfirmation()) {
    emit(
      `[understand-anything] Commit detected, but it changed trust-sensitive ` +
        `configuration (ignore rules or data-directory config) or the change ` +
        `set could not be verified. You must ask the user before sending analyzed ` +
        `content; then follow ${PROMPT_PATH} to update the graph.`,
    );
    return;
  }

  emit(
      `[understand-anything] Commit detected with machine-local consent and ` +
      `auto-update enabled. Read the file at ${PROMPT_PATH} and follow its ` +
      `instructions to update the knowledge graph. You must ask the user before ` +
      `sending analyzed content if this project is not trusted for unattended ` +
      `egress.`,
  );
}

await main();
