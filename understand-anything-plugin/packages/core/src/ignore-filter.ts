import ignore, { type Ignore } from "ignore";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { resolveUaDir } from "./persistence/index.js";

/**
 * Hardcoded default ignore patterns matching the project-scanner agent's
 * exclusion rules, plus bin/obj for .NET projects.
 */
export const DEFAULT_IGNORE_PATTERNS: string[] = [
  // Dependency directories
  "node_modules/",
  ".git/",
  "vendor/",
  "venv/",
  ".venv/",
  "__pycache__/",

  // Build output
  "dist/",
  "build/",
  "out/",
  "coverage/",
  ".next/",
  ".cache/",
  ".turbo/",
  "target/",
  "obj/",

  // Lock files
  "*.lock",
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",

  // Binary/asset files
  "*.png",
  "*.jpg",
  "*.jpeg",
  "*.gif",
  "*.svg",
  "*.ico",
  "*.woff",
  "*.woff2",
  "*.ttf",
  "*.eot",
  "*.mp3",
  "*.mp4",
  "*.pdf",
  "*.zip",
  "*.tar",
  "*.gz",

  // Generated files
  "*.min.js",
  "*.min.css",
  "*.map",
  "*.generated.*",

  // IDE/editor
  ".idea/",
  ".vscode/",

  // Misc
  "LICENSE",
  ".gitignore",
  ".understandignore",
  ".editorconfig",
  ".prettierrc",
  ".eslintrc*",
  "*.log",
];

/**
 * Credential material that MUST NOT be read, hashed or sent to a model.
 *
 * This list is evaluated separately from the user's ignore rules so that a
 * project-controlled `.understandignore` (which supports `!` negation) can
 * never re-include a secret. Template files are the only exception.
 */
export const SECURITY_DENY_PATTERNS: string[] = [
  ".env",
  ".env.*",
  "*.env",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "*.kdbx",
  "id_rsa",
  "id_rsa.*",
  "id_ed25519",
  "id_ed25519.*",
  "id_ecdsa",
  "id_ecdsa.*",
  ".npmrc",
  ".netrc",
  ".pypirc",
  ".docker/config.json",
  ".aws/credentials",
  ".aws/config",
  "secrets/",
  "secrets/**",
];

/** Template files that are safe to scan even though they match a deny rule. */
export const SECURITY_TEMPLATE_ALLOWLIST: ReadonlySet<string> = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
  ".env.dist",
  ".env.defaults",
]);

const securityIgnore: Ignore = ignore();
securityIgnore.add(SECURITY_DENY_PATTERNS);

/**
 * Returns true when a project-relative path is credential material that the
 * scanner must never read. The basename allow-list is checked first so common
 * env templates remain analyzable.
 */
export function isSecurityExcludedPath(relativePath: string): boolean {
  const posix = relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!posix) return false;
  const basename = posix.slice(posix.lastIndexOf("/") + 1);
  if (SECURITY_TEMPLATE_ALLOWLIST.has(basename)) return false;
  try {
    return securityIgnore.ignores(posix);
  } catch {
    // `ignore` throws on absolute paths and `..`; treat those as excluded.
    return true;
  }
}

export interface IgnoreFilter {
  /** Returns true if the given relative path should be excluded from analysis. */
  isIgnored(relativePath: string): boolean;
  /** True when the path is excluded by the immutable credential deny-list. */
  isSecurityExcluded(relativePath: string): boolean;
}

/**
 * Creates an IgnoreFilter that merges hardcoded defaults with user-defined
 * patterns from .understandignore files and CLI-provided exclude patterns.
 *
 * Pattern load order (later entries can override earlier ones via ! negation):
 * 1. Hardcoded defaults
 * 2. <ua-dir>/.understandignore (if exists — `.ua/`, or the legacy
 *    `.understand-anything/` when that directory already exists)
 * 3. .understandignore at project root (if exists)
 * 4. CLI --exclude patterns (highest priority)
 */
export function createIgnoreFilter(projectRoot: string, extraPatterns: string[] = []): IgnoreFilter {
  const ig: Ignore = ignore();

  // Layer 1: hardcoded defaults
  ig.add(DEFAULT_IGNORE_PATTERNS);

  // Layer 2: <ua-dir>/.understandignore
  const projectIgnorePath = join(resolveUaDir(projectRoot), ".understandignore");
  if (existsSync(projectIgnorePath)) {
    const content = readFileSync(projectIgnorePath, "utf-8");
    ig.add(content);
  }

  // Layer 3: .understandignore at project root
  const rootIgnorePath = join(projectRoot, ".understandignore");
  if (existsSync(rootIgnorePath)) {
    const content = readFileSync(rootIgnorePath, "utf-8");
    ig.add(content);
  }

  // Layer 4: CLI --exclude patterns (highest priority)
  if (extraPatterns.length > 0) {
    ig.add(extraPatterns);
  }

  return {
    isIgnored(relativePath: string): boolean {
      if (isSecurityExcludedPath(relativePath)) return true;
      return ig.ignores(relativePath);
    },
    isSecurityExcluded(relativePath: string): boolean {
      return isSecurityExcludedPath(relativePath);
    },
  };
}
