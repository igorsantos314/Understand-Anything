import { isAbsolute, relative, sep, win32 } from "node:path";
import type {
  CodeLessonFile,
  KnowledgeGraph,
  Layer,
  TourStep,
} from "./types.js";

/**
 * Path-bearing keys that may appear in metadata or sidecar artifacts. Values
 * under these keys are rewritten when they are absolute; prose fields are
 * never touched.
 */
const ABSOLUTE_PATH_KEYS = new Set([
  "absolutePath",
  "filePath",
  "path",
  "projectRoot",
  "root",
  "workspace",
]);

function isAbsoluteAnywhere(value: string): boolean {
  return isAbsolute(value) || win32.isAbsolute(value);
}

function insideProject(value: string, projectRoot: string): string | null {
  const rel = relative(projectRoot, value);
  if (
    rel &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  ) {
    return rel.split(sep).join("/");
  }
  return null;
}

/**
 * Convert an absolute path to a project-relative path, or to its basename when
 * it points outside the project. Relative values are returned unchanged.
 *
 * The basename fallback mirrors the dashboard/viewer serve-time behaviour so a
 * graph written by any path has the same on-disk shape.
 */
export function sanitiseProjectPath(value: string, projectRoot: string): string {
  if (!value || !isAbsoluteAnywhere(value)) return value;
  if (isAbsolute(value)) {
    return insideProject(value, projectRoot) ?? win32.basename(value);
  }
  // Windows absolute path encountered on a POSIX host (or vice versa).
  return win32.basename(value);
}

interface SplitNodeId {
  prefix: string;
  path: string;
  suffix: string;
}

/**
 * Split `function:/abs/file.ts:name` into prefix/path/suffix so the path can
 * be sanitised without corrupting the symbol suffix. `file:/abs/file.ts` has
 * no suffix.
 */
function splitNodeId(id: string): SplitNodeId | null {
  const match = /^([A-Za-z][\w-]*):([\s\S]+)$/.exec(id);
  if (!match) return null;
  const prefix = `${match[1]}:`;
  let rest = match[2];
  let suffix = "";

  const lastColon = rest.lastIndexOf(":");
  if (lastColon > 0) {
    const candidate = rest.slice(0, lastColon);
    const tail = rest.slice(lastColon + 1);
    if (isAbsoluteAnywhere(candidate) && tail && !/[/\\]/.test(tail)) {
      rest = candidate;
      suffix = `:${tail}`;
    }
  }

  if (!isAbsoluteAnywhere(rest)) return null;
  return { prefix, path: rest, suffix };
}

/** Sanitise a node id while preserving its type prefix and symbol suffix. */
export function sanitiseNodeId(id: string, projectRoot: string): string {
  const split = splitNodeId(id);
  if (!split) return sanitiseProjectPath(id, projectRoot);
  return `${split.prefix}${sanitiseProjectPath(split.path, projectRoot)}${split.suffix}`;
}

export interface SanitiseGraphResult {
  graph: KnowledgeGraph;
  changed: boolean;
  /** Number of node ids whose text changed. */
  remappedIds: number;
}

/**
 * Sanitise every path-bearing field of a knowledge graph and keep ids, edges,
 * layers and tour references consistent when a node id is rewritten.
 */
export function sanitiseGraphArtifact(
  graph: KnowledgeGraph,
  projectRoot: string,
): SanitiseGraphResult {
  let changed = false;
  const idMap = new Map<string, string>();
  let remappedIds = 0;

  const nodes = (Array.isArray(graph.nodes) ? graph.nodes : []).map((node) => {
    const nextId = sanitiseNodeId(node.id, projectRoot);
    if (nextId !== node.id) {
      idMap.set(node.id, nextId);
      remappedIds++;
      changed = true;
    }
    const nextFilePath =
      typeof node.filePath === "string"
        ? sanitiseProjectPath(node.filePath, projectRoot)
        : node.filePath;
    if (nextFilePath !== node.filePath) changed = true;
    return { ...node, id: nextId, filePath: nextFilePath };
  });

  const remap = (value: string) => idMap.get(value) ?? value;

  const edges = (Array.isArray(graph.edges) ? graph.edges : []).map((edge) => {
    const source = remap(edge.source);
    const target = remap(edge.target);
    if (source !== edge.source || target !== edge.target) changed = true;
    return { ...edge, source, target };
  });

  const layers: Layer[] = (Array.isArray(graph.layers) ? graph.layers : []).map(
    (layer) => {
      const nodeIds = Array.isArray(layer.nodeIds)
        ? layer.nodeIds.map(remap)
        : [];
      if (nodeIds.some((id, index) => id !== layer.nodeIds?.[index])) changed = true;
      return { ...layer, nodeIds };
    },
  );

  const tour: TourStep[] = (Array.isArray(graph.tour) ? graph.tour : []).map(
    (step) => {
      const nodeIds = Array.isArray(step.nodeIds)
        ? step.nodeIds.map(remap)
        : [];
      if (nodeIds.some((id, index) => id !== step.nodeIds?.[index])) changed = true;
      return { ...step, nodeIds };
    },
  );

  return {
    graph: { ...graph, nodes, edges, layers, tour },
    changed,
    remappedIds,
  };
}

/** Rewrite absolute values under known path keys in metadata-like records. */
export function sanitiseRecordPaths<T>(value: T, projectRoot: string): T {
  if (Array.isArray(value)) {
    return value.map((entry) => sanitiseRecordPaths(entry, projectRoot)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (
        ABSOLUTE_PATH_KEYS.has(key) &&
        typeof entry === "string" &&
        isAbsoluteAnywhere(entry)
      ) {
        out[key] = sanitiseProjectPath(entry, projectRoot);
      } else {
        out[key] = sanitiseRecordPaths(entry, projectRoot);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Sanitise code-lesson keys, which are project-relative file paths. An
 * absolute key becomes relative (or a basename for external paths), and a
 * collision keeps the first entry rather than silently overwriting content.
 */
export function sanitiseCodeLessonsArtifact(
  lessons: { files: Record<string, CodeLessonFile>; [key: string]: unknown },
  projectRoot: string,
): { files: Record<string, CodeLessonFile>; changed: boolean } {
  const files: Record<string, CodeLessonFile> = {};
  let changed = false;
  for (const [key, lesson] of Object.entries(lessons.files ?? {})) {
    const nextKey = sanitiseProjectPath(key, projectRoot);
    if (nextKey !== key) changed = true;
    if (!(nextKey in files)) files[nextKey] = lesson;
  }
  return { files, changed };
}

export interface AbsolutePathFinding {
  location: string;
  value: string;
}

function inspectPathValue(
  value: unknown,
  location: string,
  findings: AbsolutePathFinding[],
): void {
  if (typeof value !== "string") return;
  if (isAbsoluteAnywhere(value)) findings.push({ location, value });
}

/**
 * Report absolute paths in a graph without modifying it. Used by the
 * `--check-paths` command to audit artifacts produced by older versions.
 */
export function findAbsoluteGraphPaths(
  graph: KnowledgeGraph,
): AbsolutePathFinding[] {
  const findings: AbsolutePathFinding[] = [];
  (graph.nodes ?? []).forEach((node, index) => {
    inspectPathValue(node.filePath, `nodes[${index}].filePath`, findings);
    if (splitNodeId(node.id) || isAbsoluteAnywhere(node.id)) {
      findings.push({ location: `nodes[${index}].id`, value: node.id });
    }
  });
  (graph.edges ?? []).forEach((edge, index) => {
    if (isAbsoluteAnywhere(edge.source)) {
      findings.push({ location: `edges[${index}].source`, value: edge.source });
    }
    if (isAbsoluteAnywhere(edge.target)) {
      findings.push({ location: `edges[${index}].target`, value: edge.target });
    }
  });
  (graph.layers ?? []).forEach((layer, index) => {
    (layer.nodeIds ?? []).forEach((id, idIndex) => {
      if (isAbsoluteAnywhere(id)) {
        findings.push({
          location: `layers[${index}].nodeIds[${idIndex}]`,
          value: id,
        });
      }
    });
  });
  (graph.tour ?? []).forEach((step, index) => {
    (step.nodeIds ?? []).forEach((id, idIndex) => {
      if (isAbsoluteAnywhere(id)) {
        findings.push({
          location: `tour[${index}].nodeIds[${idIndex}]`,
          value: id,
        });
      }
    });
  });
  return findings;
}
