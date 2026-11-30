import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, normalize, relative, resolve, sep } from "node:path";

/**
 * Shared, fail-closed file reader for the local dashboard and viewer.
 *
 * The analyzed project is untrusted input: a graph node can point at a path
 * that was replaced by a symlink, and a contributor can commit both a graph
 * and a link. Containment therefore uses canonical paths, refuses links, and
 * reads from an already-open descriptor so the file cannot be swapped between
 * validation and read.
 */

export type SafeFileErrorCode =
  | "INVALID_PATH"
  | "TRAVERSAL"
  | "NOT_ALLOWED"
  | "NOT_FOUND"
  | "NOT_A_FILE"
  | "SYMLINK"
  | "TOO_LARGE"
  | "BINARY"
  | "READ_FAILED";

export class SafeFileError extends Error {
  readonly code: SafeFileErrorCode;
  readonly statusCode: number;

  constructor(code: SafeFileErrorCode, message: string, statusCode: number) {
    super(message);
    this.name = "SafeFileError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ReadSafeProjectFileOptions {
  projectRoot: string;
  /** Project-relative path requested by the client. */
  relativePath: string;
  /** Project-relative POSIX paths the client may read (from the graph). */
  allowedPaths: ReadonlySet<string>;
  maxBytes?: number;
}

export interface SafeProjectFile {
  /** Normalised project-relative POSIX path that was requested. */
  relativePath: string;
  /** Canonical project-relative POSIX path that was actually read. */
  realRelativePath: string;
  content: string;
  sizeBytes: number;
  lineCount: number;
}

const DEFAULT_MAX_BYTES = 1024 * 1024;

function toPosix(value: string): string {
  return value.split(sep).join("/");
}

function isContained(root: string, candidate: string): string | null {
  const rel = relative(root, candidate);
  if (
    !rel ||
    rel === ".." ||
    rel.startsWith(`..${sep}`) ||
    isAbsolute(rel)
  ) {
    return null;
  }
  return toPosix(rel);
}

function normaliseRequestedPath(relativePath: string): string {
  if (typeof relativePath !== "string" || relativePath.length === 0) {
    throw new SafeFileError("INVALID_PATH", "Missing path", 400);
  }
  if (relativePath.includes("\0")) {
    throw new SafeFileError("INVALID_PATH", "Invalid path", 400);
  }
  if (isAbsolute(relativePath)) {
    throw new SafeFileError("TRAVERSAL", "Absolute paths are not allowed", 400);
  }
  const normalised = normalize(relativePath);
  if (
    !normalised ||
    normalised === "." ||
    normalised === ".." ||
    normalised.startsWith(`..${sep}`) ||
    isAbsolute(normalised)
  ) {
    throw new SafeFileError(
      "TRAVERSAL",
      "Path must stay inside the project",
      400,
    );
  }
  return toPosix(normalised);
}

/**
 * Read a project file that the graph allow-list explicitly names.
 *
 * Throws `SafeFileError` for every rejection; callers map `statusCode` to an
 * HTTP response without including host paths in the message.
 */
export function readSafeProjectFile(
  options: ReadSafeProjectFileOptions,
): SafeProjectFile {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const requested = normaliseRequestedPath(options.relativePath);

  const realRoot = realpathSync(resolve(options.projectRoot));
  const candidate = resolve(realRoot, requested);

  // Lexical containment before touching the filesystem.
  if (isContained(realRoot, candidate) === null) {
    throw new SafeFileError(
      "TRAVERSAL",
      "Path must stay inside the project",
      400,
    );
  }

  let entry;
  try {
    entry = lstatSync(candidate);
  } catch {
    throw new SafeFileError("NOT_FOUND", "File not found", 404);
  }
  if (entry.isSymbolicLink()) {
    throw new SafeFileError("SYMLINK", "Symbolic links are not served", 403);
  }
  if (!entry.isFile()) {
    throw new SafeFileError("NOT_A_FILE", "Path is not a file", 400);
  }

  let realCandidate: string;
  try {
    realCandidate = realpathSync(candidate);
  } catch {
    throw new SafeFileError("NOT_FOUND", "File not found", 404);
  }
  const realRelative = isContained(realRoot, realCandidate);
  if (realRelative === null) {
    throw new SafeFileError(
      "TRAVERSAL",
      "Path must stay inside the project",
      400,
    );
  }
  if (
    !options.allowedPaths.has(requested) ||
    !options.allowedPaths.has(realRelative)
  ) {
    throw new SafeFileError(
      "NOT_ALLOWED",
      "File is not in the knowledge graph",
      404,
    );
  }

  // O_NOFOLLOW is not defined on every platform; realpath + lstat above are
  // the portable fallback. Descriptor fstat closes the swap window where the
  // constant is available.
  const noFollow =
    typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0;
  let fd: number;
  try {
    fd = openSync(candidate, constants.O_RDONLY | noFollow);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ELOOP" || code === "EMLINK") {
      throw new SafeFileError("SYMLINK", "Symbolic links are not served", 403);
    }
    if (code === "ENOENT") {
      throw new SafeFileError("NOT_FOUND", "File not found", 404);
    }
    throw new SafeFileError("READ_FAILED", "File could not be read", 500);
  }

  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) {
      throw new SafeFileError("NOT_A_FILE", "Path is not a file", 400);
    }
    if (stat.size > maxBytes) {
      throw new SafeFileError(
        "TOO_LARGE",
        "File is too large to preview",
        413,
      );
    }
    const buffer = readFileSync(fd);
    if (buffer.includes(0)) {
      throw new SafeFileError(
        "BINARY",
        "Binary files cannot be previewed",
        415,
      );
    }
    const content = buffer.toString("utf8");
    return {
      relativePath: requested,
      realRelativePath: realRelative,
      content,
      sizeBytes: buffer.byteLength,
      lineCount: content.length === 0 ? 0 : content.split(/\r\n|\n|\r/).length,
    };
  } finally {
    closeSync(fd);
  }
}

/** Collect the graph's allow-listed file paths as POSIX relative paths. */
export function buildAllowedPathSet(
  nodes: Array<Record<string, unknown>>,
  projectRoot: string,
  normalise: (filePath: string, projectRoot: string) => string | null,
): Set<string> {
  const allowed = new Set<string>();
  for (const node of nodes) {
    if (typeof node.filePath !== "string") continue;
    const normalised = normalise(node.filePath, projectRoot);
    if (normalised) allowed.add(normalised);
  }
  return allowed;
}
