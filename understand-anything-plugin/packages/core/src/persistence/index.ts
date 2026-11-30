import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import type { KnowledgeGraph, AnalysisMeta, ProjectConfig } from "../types.js";
import type { FingerprintStore } from "../fingerprint.js";
import { validateGraph } from "../schema.js";
import {
  sanitiseGraphArtifact,
  sanitiseRecordPaths,
} from "../sanitise.js";

const UA_DIR = ".ua";
const LEGACY_UA_DIR = ".understand-anything";
const GRAPH_FILE = "knowledge-graph.json";
const META_FILE = "meta.json";
const FINGERPRINT_FILE = "fingerprints.json";
const CONFIG_FILE = "config.json";

/**
 * Resolve the data directory NAME for a project. Projects analyzed before
 * the `.ua` rename keep their existing `.understand-anything/` for both
 * reads and writes (no migration needed); fresh projects get `.ua/`.
 */
export function resolveUaDirName(projectRoot: string): string {
  return existsSync(join(projectRoot, LEGACY_UA_DIR)) ? LEGACY_UA_DIR : UA_DIR;
}

/** Absolute path of the project's data directory (see resolveUaDirName). */
export function resolveUaDir(projectRoot: string): string {
  return join(projectRoot, resolveUaDirName(projectRoot));
}

function ensureDir(projectRoot: string): string {
  const dir = resolveUaDir(projectRoot);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function atomicWriteFile(filePath: string, content: string): void {
  const temporaryPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(temporaryPath, content, "utf-8");
    renameSync(temporaryPath, filePath);
  } catch (error) {
    try {
      unlinkSync(temporaryPath);
    } catch {
      // best effort cleanup
    }
    throw error;
  }
}

/**
 * Sanitise an artifact and write it atomically.
 *
 * `saveGraph` remains permissive for backwards compatibility (it is used by
 * callers and tests that intentionally persist invalid graphs). Every product
 * write path must use `saveGraphArtifact`, which validates first and refuses
 * to publish a graph that would not load.
 */
export function saveGraphArtifact(
  projectRoot: string,
  graph: KnowledgeGraph,
): KnowledgeGraph {
  const result = validateGraph(graph);
  if (!result.success) {
    const detail = result.fatal ?? result.errors?.join("; ") ?? "unknown error";
    throw new Error(`Refusing to save invalid knowledge graph: ${detail}`);
  }

  const sanitised = sanitiseGraphArtifact(
    (result.data as KnowledgeGraph) ?? graph,
    projectRoot,
  ).graph;
  const dir = ensureDir(projectRoot);
  atomicWriteFile(
    join(dir, GRAPH_FILE),
    JSON.stringify(sanitised, null, 2),
  );
  return sanitised;
}

export function saveGraph(projectRoot: string, graph: KnowledgeGraph): void {
  const dir = ensureDir(projectRoot);

  // FIX — sanitise absolute file paths before persisting.
  // Without this, absolute paths like /Users/alice/company/src/auth.ts
  // are written verbatim into knowledge-graph.json and later served
  // by the dashboard server, leaking the developer's directory layout.
  const sanitised = sanitiseGraphArtifact(graph, projectRoot).graph;

  writeFileSync(
    join(dir, GRAPH_FILE),
    JSON.stringify(sanitised, null, 2),
    "utf-8",
  );
}

export function loadGraph(
  projectRoot: string,
  options?: { validate?: boolean },
): KnowledgeGraph | null {
  const filePath = join(resolveUaDir(projectRoot), GRAPH_FILE);
  if (!existsSync(filePath)) return null;

  const data = JSON.parse(readFileSync(filePath, "utf-8"));

  if (options?.validate !== false) {
    const result = validateGraph(data);
    if (!result.success) {
      throw new Error(
        `Invalid knowledge graph: ${result.fatal ?? "unknown error"}`,
      );
    }
    return result.data as KnowledgeGraph;
  }

  return data as KnowledgeGraph;
}

export function saveMeta(projectRoot: string, meta: AnalysisMeta): void {
  const dir = ensureDir(projectRoot);
  const sanitised = sanitiseRecordPaths(meta, projectRoot);
  writeFileSync(join(dir, META_FILE), JSON.stringify(sanitised, null, 2), "utf-8");
}

export function loadMeta(projectRoot: string): AnalysisMeta | null {
  const filePath = join(resolveUaDir(projectRoot), META_FILE);
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, "utf-8")) as AnalysisMeta;
}

export function saveFingerprints(projectRoot: string, store: FingerprintStore): void {
  const dir = ensureDir(projectRoot);
  writeFileSync(join(dir, FINGERPRINT_FILE), JSON.stringify(store, null, 2), "utf-8");
}

export function loadFingerprints(projectRoot: string): FingerprintStore | null {
  const filePath = join(resolveUaDir(projectRoot), FINGERPRINT_FILE);
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as FingerprintStore;
  } catch {
    return null;
  }
}

const DEFAULT_CONFIG: ProjectConfig = { autoUpdate: false, outputLanguage: "en" };

export function saveConfig(projectRoot: string, config: ProjectConfig): void {
  const dir = ensureDir(projectRoot);
  writeFileSync(join(dir, CONFIG_FILE), JSON.stringify(config, null, 2), "utf-8");
}

export function loadConfig(projectRoot: string): ProjectConfig {
  const filePath = join(resolveUaDir(projectRoot), CONFIG_FILE);
  if (!existsSync(filePath)) return { ...DEFAULT_CONFIG };
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as ProjectConfig;
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

const DOMAIN_GRAPH_FILE = "domain-graph.json";

export function saveDomainGraph(projectRoot: string, graph: KnowledgeGraph): void {
  const dir = ensureDir(projectRoot);
  const sanitised = sanitiseGraphArtifact(graph, projectRoot).graph;
  writeFileSync(
    join(dir, DOMAIN_GRAPH_FILE),
    JSON.stringify(sanitised, null, 2),
    "utf-8",
  );
}

export function loadDomainGraph(
  projectRoot: string,
  options?: { validate?: boolean },
): KnowledgeGraph | null {
  const filePath = join(resolveUaDir(projectRoot), DOMAIN_GRAPH_FILE);
  if (!existsSync(filePath)) return null;

  const data = JSON.parse(readFileSync(filePath, "utf-8"));

  if (options?.validate !== false) {
    const result = validateGraph(data);
    if (!result.success) {
      throw new Error(
        `Invalid domain graph: ${result.fatal ?? "unknown error"}`,
      );
    }
    return result.data as KnowledgeGraph;
  }

  return data as KnowledgeGraph;
}
