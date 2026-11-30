# Tasks

> Implementation order follows the remediation plan in `docs/security/REMEDIATION_PLAN.md`. P0 items are blocking for any use on proprietary code. Each task is a small, independently reviewable change; security tests are written before the fix (TDD, see `docs/security/SECURITY_TEST_MATRIX.md`).

## 1. Safety net: regression tests before any fix

- [x] 1.1 Add `tests/security/fixtures/` with synthetic repos (secret-bearing files, symlinks, hostile markdown, injected prompts, malicious `.ua/config.json`) containing only invented data; verify `pnpm test` discovers them and no fixture contains real credentials.
- [x] 1.2 Add a failing test that a project-controlled `autoUpdate: true` does not trigger analysis without machine-local consent; verify it fails on the current hook.
- [x] 1.3 Add failing tests for the deny-list: `.env`, `*.pem`, `id_rsa`, `.netrc`, `.aws/credentials` are excluded even when a negation pattern matches; verify each currently fails.
- [x] 1.4 Add a failing test asserting a graph saved through the full and incremental paths contains no absolute host path; verify it fails today.
- [x] 1.5 Add failing tests for `getChangedFiles` with `--output=...` and leading-dash refs; verify the current implementation writes/attempts the injection.
- [x] 1.6 Add failing viewer tests for a graph-listed symlink, a `..` path and an encoded traversal; verify the current server serves or mishandles at least the symlink case.
- [x] 1.7 Add a failing test that an MCP call with a `projectPath` outside the startup root is rejected; verify the current server accepts it.

## 2. P0 — Stop unauthorized egress

- [x] 2.1 Implement the machine-local consent store (project path + provider + categories) with read/write/revoke; verify unit tests cover defaults-deny, grant, revoke and project move.
- [x] 2.2 Add the consent gate to `/understand`, the auto-update prompt and the session-start hook; verify no agent dispatch occurs before a granted decision and that a declined run completes the deterministic stages.
- [x] 2.3 Implement offline mode (`UA_OFFLINE=1` / config) that skips every model and external-API stage; verify structural scan, fingerprint, graph read and dashboard work with the network blocked.
- [x] 2.4 Move auto-update authority to machine-local state; keep project config advisory and warn when they disagree; verify the 1.2 test passes.
- [x] 2.5 Remove the unconditional "Do not ask the user for confirmation" instruction from hook-injected context and require the trust check; verify hook tests assert the confirmation wording and the no-op path.
- [x] 2.6 Add the metadata-only local egress journal (0600, JSONL) written before each authorized dispatch; verify it records provider, stage, file count and commit and no file names or content.
- [x] 2.7 Correct `SECURITY.md` and `README.md` to state precisely when source leaves the machine and what the dashboard/offline guarantees are; verify a docs test asserts the statements exist and the old "does not phone home" claim is gone.

## 3. P0 — Scope the data that can leave

- [x] 3.1 Implement the immutable deny-list in `ignore-filter.ts` evaluated outside negation semantics; verify 1.3 tests pass and `.env.example` remains scannable.
- [x] 3.2 Add a distinct `securityExcluded` counter and user-facing warning in the scan summary; verify fixture assertions.
- [x] 3.3 Add the same deny-list to the recursive-walk fallback; verify a non-git fixture excludes secrets.
- [x] 3.4 Add a post-scan assertion that no excluded secret path appears in `scan-result.json`, fingerprints or `importMap`; verify it fails closed.
- [x] 3.5 Add a documented `--exclude` warning when a user pattern matches a deny-listed path (the pattern is ignored, not honoured).

## 4. P0 — Sanitise every persisted artifact

- [x] 4.1 Export one `saveGraphArtifact` entry point that validates, sanitises and atomically writes; verify unit tests cover absolute-inside, absolute-outside, relative and nested-symlink inputs.
- [x] 4.2 Route Phase 7 (full run) through the entry point; verify 1.4 passes for the full path.
- [x] 4.3 Route `finalize-incremental.mjs` writes (normal, SKIP and rollback) through the entry point; verify 1.4 passes for incremental and rollback.
- [x] 4.4 Sanitise `layers`, `tour`, `code-lessons` and `meta` path fields, not only node `filePath`; verify fixture graph with absolute paths in each field is clean after save.
- [x] 4.5 Add a `--check-paths` command that reports absolute paths in an existing graph without rewriting it; verify exit code and report on a dirty fixture.

## 5. P1 — Command and filesystem hardening

- [x] 5.1 Validate and resolve refs in `getChangedFiles`/`isStale` with `rev-parse --verify --end-of-options` and terminate diff options; verify 1.5 passes.
- [x] 5.2 Add the leading-dash and `..` rejection to every remaining Git invocation receiving project-derived values; verify with a grep-based test that no `${...}..HEAD` interpolation remains.
- [x] 5.3 Replace `statSync` + `readFileSync` preview handling with realpath containment plus `O_NOFOLLOW`/descriptor `fstat`; verify 1.6 passes on POSIX and the documented fallback covers Windows.
- [x] 5.4 Reject non-regular files, oversized files and binaries before reading; verify boundary tests at 1 MB and NUL bytes.
- [x] 5.5 Apply the same containment routine to the dashboard dev middleware and the standalone viewer from one shared module; verify both test suites pass.

## 6. P1 — Local server and agent least privilege

- [x] 6.1 Implement bootstrap-token → `HttpOnly; SameSite=Strict` session exchange and history scrubbing; verify Playwright/DOM test that the URL no longer contains the token after load.
- [x] 6.2 Keep a bearer-header path for CLI/agent use and stop returning the raw token from `understand_dashboard`; verify MCP output contains a one-time non-secret hint or requires explicit `--show-token`.
- [x] 6.3 Add Host and Origin validation to the viewer and dashboard middleware; verify rebinding and cross-origin tests fail closed.
- [x] 6.4 Add CSP, `nosniff`, `Referrer-Policy: no-referrer` and frame-ancestors to both servers; verify headers on every protected route.
- [x] 6.5 Add strict mode blocking remote images in rendered markdown; verify a tracking-pixel fixture produces no outbound request in strict mode.
- [x] 6.6 Implement MCP startup root scoping with canonical comparison and non-enumerating errors; verify 1.7 passes and legacy in-root `projectPath` still works.
- [x] 6.7 Add the untrusted-data clause to every content-reading agent (`file-analyzer`, `assemble-reviewer`, `graph-reviewer`, `container-namer`, `code-lesson-writer`, design/domain analyzers); verify a prompt-content test enumerates all agent files.
- [x] 6.8 Reduce generated Kiro config to the tools actually used and document each grant; verify `install.sh`/`install.ps1` output against a checked-in expected JSON.

## 7. P1 — Pinned, verified acquisition

- [x] 7.1 Add `UA_REF` and pinned-revision support to `install.sh`/`install.ps1`, printing the resolved revision; verify an install from a pinned fixture tag checks out that commit.
- [x] 7.2 Make `--update` fetch, display the diff summary and require confirmation; verify it refuses when local commits diverge.
- [x] 7.3 Publish and verify a SHA-256 for the viewer tarball; modify `understand-dashboard/SKILL.md` to verify before `npx` and to require confirmation when no digest exists; verify a corrupted fixture aborts.
- [x] 7.4 Replace implicit `pnpm install` in skills with an explicit reported command and consent; verify no skill snippet runs an installer without a preceding confirmation step.
- [x] 7.5 Add lockfile-integrity and lifecycle-script checks to CI; verify a modified lockfile and an unlisted build script both fail.

## 8. P2 — Continuous security

- [x] 8.1 Pin all third-party GitHub Actions to commit SHAs and set least-privilege `permissions`; verify a workflow linter test.
- [x] 8.2 Use `pnpm install --frozen-lockfile` in every workflow; verify CI fails on drift.
- [x] 8.3 Generate an SBOM per release and record provenance for vendored WASM/native binaries; verify the release check fails on an unrecorded binary.
- [x] 8.4 Add dependency review to PRs (advisory lookup, typosquatting heuristics, unused-dependency check); verify a fixture advisory is surfaced.
- [x] 8.5 Add `docs/security/` to the docs index and require the security policy checklist in the PR template; verify the template renders the checklist.
- [x] 8.6 Schedule an upstream-review task for each release (diff summary, changed trust-sensitive files, preserved local fixes); verify the release checklist includes it.
- [x] 8.7 Run the security test matrix against a container with network egress denied and a read-only analyzed-project mount; verify no test requires write access to the analyzed project.
