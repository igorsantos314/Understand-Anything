#!/usr/bin/env node
/**
 * offline-scan.mjs — deterministic, no-network structural pass.
 *
 * Usage: node offline-scan.mjs <projectRoot>
 *
 * Produces:
 *   <ua>/intermediate/scan-result.json
 *   <ua>/fingerprints.json
 *
 * It never dispatches a model-backed agent and never calls an external API.
 * No semantic knowledge graph is produced; an existing graph remains readable
 * by the dashboard.
 */
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(__dirname, '../..');
const require = createRequire(resolve(pluginRoot, 'package.json'));

let core;
try {
  core = await import(pathToFileURL(require.resolve('@understand-anything/core')).href);
} catch {
  core = await import(pathToFileURL(resolve(pluginRoot, 'packages/core/dist/index.js')).href);
}
const { resolveUaDir, isSecurityExcludedPath } = core;

const projectRoot = resolve(process.argv[2] ?? process.cwd());
const uaDir = resolveUaDir(projectRoot);
const intermediate = join(uaDir, 'intermediate');
mkdirSync(intermediate, { recursive: true });

function run(script, args) {
  const result = spawnSync(process.execPath, [join(__dirname, script), ...args], {
    cwd: projectRoot,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(
      `${script} failed: ${result.stderr?.trim() || result.stdout?.trim() || `exit ${result.status}`}`,
    );
  }
  if (result.stderr) process.stderr.write(result.stderr);
  return result.stdout;
}

const scanPath = join(intermediate, 'scan-result.json');
run('scan-project.mjs', [projectRoot, scanPath, '--exclude-analysis-data']);
const scan = JSON.parse(readFileSync(scanPath, 'utf8'));
for (const file of scan.files ?? []) {
  if (isSecurityExcludedPath(file.path)) {
    throw new Error(`Security deny-list violation in offline scan: ${file.path}`);
  }
}

let gitCommitHash = 'unknown';
try {
  gitCommitHash = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
} catch {
  // Non-git projects still get a structural baseline.
}

const fingerprintInput = join(intermediate, 'fingerprint-input.offline.json');
writeFileSync(
  fingerprintInput,
  JSON.stringify(
    {
      projectRoot,
      filePaths: (scan.files ?? []).map((file) => file.path),
      gitCommitHash,
    },
    null,
    2,
  ),
);
run('build-fingerprints.mjs', [fingerprintInput]);

process.stdout.write(
  `Offline structural scan complete: ${scan.files?.length ?? 0} files, ` +
    `${scan.securityExcluded ?? 0} security-excluded, 0 model calls.\n`,
);
