#!/usr/bin/env node
/**
 * save-graph.mjs — the single write path for knowledge-graph artifacts.
 *
 * Usage:
 *   node save-graph.mjs <projectRoot> <inputGraph.json>
 *   node save-graph.mjs --check-paths <projectRoot>
 *   node save-graph.mjs --sanitize-in-place <projectRoot>
 *   node save-graph.mjs --lessons <projectRoot> <code-lessons.json>
 *
 * Every mode strips absolute host paths before anything reaches disk. The
 * check mode is read-only and exits 1 when it finds an absolute path.
 */
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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
  findAbsoluteGraphPaths,
  loadGraph,
  resolveUaDir,
  sanitiseCodeLessonsArtifact,
  sanitiseGraphArtifact,
  saveGraphArtifact,
} = core;

function fail(message) {
  process.stderr.write(`save-graph: ${message}\n`);
  process.exit(1);
}

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf-8"));
  } catch (error) {
    fail(`cannot read ${filePath}: ${error.message}`);
  }
}

const args = process.argv.slice(2);
if (args.length === 0) {
  process.stderr.write(
    "Usage: save-graph.mjs <projectRoot> <input.json> | " +
      "--check-paths <projectRoot> | --sanitize-in-place <projectRoot> | " +
      "--lessons <projectRoot> <code-lessons.json>\n",
  );
  process.exit(1);
}

if (args[0] === "--check-paths") {
  const projectRoot = resolve(args[1] ?? process.cwd());
  const graph = loadGraph(projectRoot, { validate: false });
  if (!graph) fail(`no knowledge graph found in ${resolveUaDir(projectRoot)}`);
  const findings = findAbsoluteGraphPaths(graph);
  if (findings.length === 0) {
    process.stderr.write("save-graph: no absolute paths found\n");
    process.exit(0);
  }
  for (const finding of findings) {
    process.stderr.write(
      `absolute path at ${finding.location}: ${finding.value}\n`,
    );
  }
  process.stderr.write(
    `save-graph: ${findings.length} absolute path(s) found; nothing was rewritten\n`,
  );
  process.exit(1);
}

if (args[0] === "--sanitize-in-place") {
  const projectRoot = resolve(args[1] ?? process.cwd());
  const graph = loadGraph(projectRoot, { validate: false });
  if (!graph) fail(`no knowledge graph found in ${resolveUaDir(projectRoot)}`);
  const result = sanitiseGraphArtifact(graph, projectRoot);
  saveGraphArtifact(projectRoot, result.graph);
  process.stderr.write(
    `save-graph: sanitised ${result.remappedIds} node id(s); graph saved\n`,
  );
  process.exit(0);
}

if (args[0] === "--lessons") {
  const projectRoot = resolve(args[1] ?? process.cwd());
  const file = resolve(args[2] ?? "");
  if (!args[2] || !existsSync(file)) fail("usage: --lessons <projectRoot> <file>");
  const lessons = readJson(file);
  if (!lessons || typeof lessons !== "object" || typeof lessons.files !== "object") {
    fail("code lessons must contain a files object");
  }
  const result = sanitiseCodeLessonsArtifact(lessons, projectRoot);
  writeFileSync(
    file,
    `${JSON.stringify({ ...lessons, files: result.files }, null, 2)}\n`,
    "utf-8",
  );
  process.stderr.write(
    `save-graph: sanitised code lesson paths (${result.changed ? "rewritten" : "unchanged"})\n`,
  );
  process.exit(0);
}

if (args[0].startsWith("--")) fail(`unknown option ${args[0]}`);

const projectRoot = resolve(args[0]);
const input = resolve(args[1] ?? "");
if (!args[1] || !existsSync(input)) fail("usage: save-graph.mjs <projectRoot> <input.json>");

const graph = readJson(input);
try {
  const saved = saveGraphArtifact(projectRoot, graph);
  process.stderr.write(
    `save-graph: saved ${saved.nodes.length} node(s) to ${resolveUaDir(projectRoot)}\n`,
  );
} catch (error) {
  fail(error.message);
}
