import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

/**
 * MCP project scoping.
 *
 * A connected agent (or a prompt-injected tool call) must not be able to read
 * another project's graph by supplying an arbitrary `projectPath`. The server
 * resolves one or more authorized roots at startup and every tool argument is
 * checked against them using canonical paths.
 */

export class ProjectScopeError extends Error {
  code = "UA_PROJECT_OUT_OF_SCOPE";

  constructor() {
    // Deliberately generic: never echo the rejected path or whether it exists.
    super("Project path is outside the authorized scope for this MCP server.");
    this.name = "ProjectScopeError";
  }
}

export function canonicalPath(value) {
  const absolute = resolve(value);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

export function resolveProjectRoots(explicitRoots = [], env = process.env) {
  if (env.UA_MCP_ALLOW_ANY_PROJECT === "1") return null;
  const values =
    explicitRoots.length > 0
      ? explicitRoots
      : [
          env.UNDERSTAND_PROJECT_ROOT ??
            env.DEVIN_PROJECT_DIR ??
            process.cwd(),
        ];
  return values.filter(Boolean).map((value) => canonicalPath(value));
}

function isContained(root, candidate) {
  const rel = relative(root, candidate);
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
  );
}

export function assertWithinScope(candidatePath, authorizedRoots) {
  if (authorizedRoots === null) return canonicalPath(candidatePath);
  const candidate = canonicalPath(candidatePath);
  for (const root of authorizedRoots) {
    if (isContained(root, candidate)) return candidate;
  }
  throw new ProjectScopeError();
}

/**
 * Resolve the project for a tool call. The default is the server's working
 * directory (or an environment-provided root), always checked against scope.
 */
export function resolveProjectRootInScope(
  projectPath,
  authorizedRoots,
  env = process.env,
) {
  const raw =
    projectPath ?? env.UNDERSTAND_PROJECT_ROOT ?? env.DEVIN_PROJECT_DIR ?? process.cwd();
  const resolved = assertWithinScope(raw, authorizedRoots);
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    // Inside the authorized scope, a missing directory is not sensitive.
    throw new Error(`Project directory not found: ${resolved}`);
  }
  return resolved;
}

/** Parse repeatable `--project <dir>` arguments from the server argv. */
export function projectRootsFromArgv(argv = process.argv.slice(2)) {
  const roots = [];
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === "--project") {
      const value = argv[index + 1];
      if (value && !value.startsWith("--")) {
        roots.push(value);
        index++;
      }
    } else if (argv[index].startsWith("--project=")) {
      roots.push(argv[index].slice("--project=".length));
    }
  }
  return roots;
}
