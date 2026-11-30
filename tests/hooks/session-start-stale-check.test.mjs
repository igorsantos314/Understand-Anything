import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');
const hookScript = join(
  repoRoot,
  'understand-anything-plugin',
  'hooks',
  'session-start-stale-check.mjs',
);

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function runHook({
  autoUpdate = true,
  machineAutoUpdate = true,
  consent = true,
  createConfig = true,
  createGraph = true,
  createMeta = true,
  metaCommit = 'stale',
  dataDirName = '.understand-anything',
} = {}) {
  const projectRoot = realpathSync(mkdtempSync(join(tmpdir(), 'ua-session-start-')));
  git(projectRoot, ['init', '-q']);
  writeFileSync(join(projectRoot, 'file.txt'), 'v1');
  git(projectRoot, ['add', '-A']);
  git(projectRoot, ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'init']);
  const head = git(projectRoot, ['rev-parse', 'HEAD']);

  const dataDir = join(projectRoot, dataDirName);
  mkdirSync(dataDir);
  if (createConfig) {
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ autoUpdate }),
    );
  }
  if (createGraph) writeFileSync(join(dataDir, 'knowledge-graph.json'), '{}');
  if (createMeta) {
    writeFileSync(
      join(dataDir, 'meta.json'),
      JSON.stringify({
        gitCommitHash: metaCommit === 'stale' ? '0'.repeat(40) : head,
      }),
    );
  }

  const stateDir = realpathSync(mkdtempSync(join(tmpdir(), 'ua-session-state-')));
  const projectState = {};
  if (machineAutoUpdate) projectState.autoUpdate = true;
  if (consent) {
    projectState.consents = {
      'test-provider': {
        categories: ['C0', 'C1', 'C2'],
        grantedAt: '2026-01-01T00:00:00.000Z',
      },
    };
  }
  writeFileSync(
    join(stateDir, 'state.json'),
    JSON.stringify({ version: 1, projects: { [projectRoot]: projectState } }),
  );

  const result = spawnSync(process.execPath, [hookScript], {
    cwd: projectRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      UA_STATE_DIR: stateDir,
      UA_PROVIDER: 'test-provider',
    },
  });

  rmSync(projectRoot, { recursive: true, force: true });
  rmSync(stateDir, { recursive: true, force: true });
  return result;
}

describe('SessionStart stale-check hook', () => {
  it('injects the auto-update instruction when the graph commit differs from HEAD', () => {
    const result = runHook({ metaCommit: 'stale' });
    const output = JSON.parse(result.stdout);

    expect(result.status).toBe(0);
    expect(output).toEqual({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: expect.stringContaining(
          '[understand-anything] Knowledge graph is stale',
        ),
      },
    });
    expect(output.hookSpecificOutput.additionalContext).toContain(
      join('hooks', 'auto-update-prompt.md'),
    );
  });

  it('stays silent when the graph commit matches HEAD', () => {
    const result = runHook({ metaCommit: 'head' });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });

  it('stays silent when machine-local automatic updates are disabled', () => {
    const result = runHook({ machineAutoUpdate: false });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });

  it('asks for consent instead of analyzing when consent is missing', () => {
    const result = runHook({ consent: false });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('consent');
    expect(result.stdout).not.toContain('Knowledge graph is stale');
  });

  it.each([
    ['a missing graph', { createGraph: false }],
    ['missing metadata', { createMeta: false }],
  ])('stays silent for %s', (_scenario, options) => {
    const result = runHook(options);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe('');
  });

  it('treats a missing config as advisory when machine consent is recorded', () => {
    const result = runHook({ createConfig: false });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Knowledge graph is stale');
  });
});
