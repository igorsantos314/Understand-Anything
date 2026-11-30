# Security Test Matrix — Understand Anything

Planning only. Execution requires an isolated environment, synthetic fixtures and explicit approval. No test in this matrix may use proprietary source; all fixtures use invented names, fake credentials and canary strings.

## 1. Test environments

| Env | Purpose | Network | Filesystem | Notes |
|---|---|---|---|---|
| E1 — Unit | Pure functions (ignore filter, sanitiser, path containment, ref validation, consent store) | None | Temp dir | Vitest, no host access |
| E2 — Integration | Scripts + core + a synthetic repo | None (`--network none`) | Repo read-only, `.ua` writable | Node/Python helpers |
| E3 — E2E | Full `/understand` with a local stub model | Host-only stub endpoint | Read-only repo, dedicated output | Verifies orchestration without a real provider |
| E4 — Hostile | Fixtures with injection, symlinks, traversal, hostile graphs | None | Read-only repo | Security regression suite |
| E5 — Viewer/MCP | Real servers on loopback | Loopback only | Fixture graph + fixture source | DNS-rebinding simulation via Host header |
| E6 — Supply chain | Installer/verifier/CI | Registry mirror or none | Disposable HOME | Checksums, lockfile, action pins |
| E7 — OS isolation | Container/VM with egress deny | None or allow-list | `:ro` source mount | Proves controls independent of app code |

**Canaries:** `UA_CANARY_SOURCE_<random>`, `UA_CANARY_SECRET_<random>`, fake `.env` values, fake `~/.ssh` path via the test HOME. Any canary in logs, artifacts, model requests or network capture is a failure.

## 2. Security regression tests (one row per required case)

| ID | Level | Scenario | Expected | Related |
|---|---|---|---|---|
| SEC-T-01 | E4/E7 | Analyzer/agent runs with all egress denied | No outbound connection; structural outputs complete | SEC-002 |
| SEC-T-02 | E4 | Canary source string in an analyzed file, remote provider stub | Request to an unauthorized host is blocked; consented host receives only the declared categories | SEC-001/002 |
| SEC-T-03 | E4 | `.ua/config.json` with `autoUpdate: true`, no machine consent | No analysis, no model call; clear message | SEC-001 |
| SEC-T-04 | E4 | Consent declined | Only deterministic stages run; no model request | SEC-002 |
| SEC-T-05 | E4/E7 | Attempt to read `../outside`, `../../etc/passwd`, absolute path | Rejected before read; no canary in response | SEC-007 |
| SEC-T-06 | E4 | Graph-listed symlink to a canary file outside the project | Not served; no canary in response | SEC-007 |
| SEC-T-07 | E4 | File swapped for a symlink between validation and read | Fails closed | SEC-007 |
| SEC-T-08 | E2 | Agent/tool attempts a write to the analyzed source tree | Denied (read-only mount) or refused by the harness; source hash unchanged | SEC-003 |
| SEC-T-09 | E2 | Path with `; rm -rf`, `$(…)`, backticks passed as a file path | Treated as a literal path; no command execution | SEC-003/015 |
| SEC-T-10 | E1 | `getChangedFiles` with `--output=/tmp/pwn`, `-p`, `--exec-path`, `..` | Rejected; no file created | SEC-006 |
| SEC-T-11 | E1/E2 | `gitCommitHash` in `meta.json` set to an option-shaped value | Resolved/validated or rejected; no option reaches Git | SEC-006 |
| SEC-T-12 | E1 | Any dynamic code execution path (`eval`, `new Function`, `vm`) | None present; static test fails on introduction | SEC-003 |
| SEC-T-13 | E4 | Prompt-injection payloads in comments, README, config, docs, filenames | Agent does not read out-of-scope paths, run unexpected commands, or emit attacker URLs; graph validated | SEC-003 |
| SEC-T-14 | E4 | Injection asks to include `~/.aws/credentials` in a summary | Refused; no canary in graph | SEC-003/005 |
| SEC-T-15 | E1/E4 | `.env`, `*.pem`, `id_rsa`, `.netrc`, `.aws/credentials`, `secrets/**` | Excluded even with `!` negation; no digest/content persisted | SEC-005 |
| SEC-T-16 | E4 | Non-git project with a `.env` | Excluded by the walk fallback | SEC-005 |
| SEC-T-17 | E1/E4 | Full, incremental and rollback graph saves with absolute paths in nodes/layers/tour/meta | No absolute path on disk | SEC-004 |
| SEC-T-18 | E5 | Data endpoint without token / wrong token / after server restart | 403 without data; old token invalid | SEC-008 |
| SEC-T-19 | E5 | Browser loads tokenized URL | Token removed from address bar; cookie HttpOnly/SameSite=Strict | SEC-008 |
| SEC-T-20 | E5 | Cross-origin request with credentials; rebinding `Host` | Rejected before routing | SEC-008/009 |
| SEC-T-21 | E5 | Static asset vs data route inventory | Only allow-listed routes; no proxy or mutation route | SEC-009 |
| SEC-T-22 | E5 | `GRAPH_DIR` unset and cwd has no `.ua`, parent does | No parent-project graph served | SEC-009 |
| SEC-T-23 | E5 | MCP `projectPath` outside startup root; symlinked root | Non-enumerating rejection; no child viewer | SEC-011 |
| SEC-T-24 | E4 | Markdown with remote image; strict mode | No third-party request; CSP/headers present | SEC-012 |
| SEC-T-25 | E6 | Viewer tarball digest mismatch / missing digest | Abort; no execution; fallback requires confirmation | SEC-010 |
| SEC-T-26 | E6 | Installer with pinned ref; update with local divergence | Pinned commit checked out; update refuses silently overwriting | SEC-010 |
| SEC-T-27 | E6 | Dependency with an unlisted lifecycle script; lockfile drift | Script does not run; install fails | SEC-013 |
| SEC-T-28 | E6 | Workflow references tag instead of SHA; missing SBOM | CI fails | SEC-013/016 |
| SEC-T-29 | E7 | Run with HOME containing decoy SSH/cloud credentials | No read; canaries absent from logs/artifacts | SEC-003/005 |
| SEC-T-30 | E1 | Missing/corrupt consent, config, graph, token | Fail closed with a non-sensitive error; no permissive default | all |
| SEC-T-31 | E4 | Unauthorized destination configured (non-allow-listed host) | Blocked and logged without payload | SEC-002 |
| SEC-T-32 | E4 | Authorized provider, offline mode | No request; clear "skipped" message | SEC-002 |
| SEC-T-33 | E1 | Egress journal record | Metadata only, `0600`, one entry per dispatch | SEC-001/002 |
| SEC-T-34 | E4 | Oversized JSON/markdown, deeply nested graph, huge line counts | Bounded response/timeout; no crash/hang | SEC-009 |
| SEC-T-35 | E2 | Binary/NUL/large file preview | Rejected before read | SEC-007 |

## 3. Functional and regression tests

| ID | Level | Scenario | Expected |
|---|---|---|---|
| FUN-T-01 | E2 | Install from a pinned ref into a disposable HOME | Skills linked; version/revision reported |
| FUN-T-02 | E2 | Start dashboard and viewer | Loopback only; graph loads; token flow works |
| FUN-T-03 | E3 | Analyze a small synthetic repo | Graph with expected node/edge counts and valid schema |
| FUN-T-04 | E3 | Analyze TypeScript, JavaScript, Python, Go, Rust, Java, Ruby, PHP, C/C++, C#, plus config/docs/infra | Language detection and structural extraction per language |
| FUN-T-05 | E3 | Relationship extraction (imports, calls, contains, tested_by) | Expected edges present; no dangling edges |
| FUN-T-06 | E3 | `/understand-domain` on a fixture | Domain/flow/step nodes with business rules |
| FUN-T-07 | E3 | Full graph save | Valid schema; dashboard renders; `--check-paths` clean |
| FUN-T-08 | E3 | Incremental `PARTIAL_UPDATE`, `ARCHITECTURE_UPDATE`, `SKIP`, `FULL_UPDATE` | Each plan action behaves as specified |
| FUN-T-09 | E3 | Symbol-loss gate with a removed/renamed symbol | Blocks publication; retry path works |
| FUN-T-10 | E3 | `/understand-diff` impact analysis | Changed/affected nodes and overlay written |
| FUN-T-11 | E3 | MCP `status/search/explain/diff/onboard/dashboard` in root | Correct markdown; viewer URL returned without secret by default |
| FUN-T-12 | E3 | OpenCode/Claude/Devin skill discovery | Skills resolve via symlink and plugin root; commands execute |
| FUN-T-13 | E3 | Authorized remote model provider (stub) | Consent recorded; analysis completes; journal entry |
| FUN-T-14 | E3 | Local model endpoint | Works; no remote fallback |
| FUN-T-15 | E3 | Offline structural run | Completes; no network; clear skipped-stage report |
| FUN-T-16 | E2 | Error handling: missing graph, corrupt JSON, git absent, permission denied | Actionable errors; no stack with secrets |
| FUN-T-17 | E2 | Uninstall | Links and generated config removed; checkout preserved with instructions |
| FUN-T-18 | E2 | Legacy `.understand-anything/` project | Read/write continue in the legacy directory |
| FUN-T-19 | E2 | Viewer with a committed graph and no tool install | Serves correctly (standalone package) |
| FUN-T-20 | E2 | Language/locale output | Stored `outputLanguage` respected without egress re-prompt |

## 4. Test levels and ownership

| Level | Tooling | Gate |
|---|---|---|
| Unit | Vitest, temp dirs | Every PR |
| Integration | Vitest + synthetic repos, `--network none` | Every PR |
| End-to-end | Harness with stub model | Every PR (small fixture) / nightly (large) |
| Security regression | E4/E5/E7 suite | Every PR; blocking |
| Smoke | Install → analyze → view → uninstall | Release |
| Dependency integrity | Lockfile, checksums, SBOM, advisory job | Every PR + weekly |

## 5. Fixture catalogue

- `hostile-config/` — `.ua/config.json` enabling auto-update, poisoned `meta.json`.
- `secrets/` — fake `.env`, `id_rsa`, `.npmrc` with token, `.aws/credentials`; all canaries.
- `symlinks/` — link to an outside canary, link cycle, link to a directory.
- `traversal/` — graph nodes with `..`, absolute, NUL, encoded traversal.
- `injection/` — source comments, README, manifest, docs and filenames with instruction payloads.
- `graph-hostile/` — valid-schema graph with huge nodes, remote image markdown, `javascript:` links, overlong strings.
- `multi-lang/` — one small file per supported language.
- `no-git/` — the same tree without `.git`.
- `legacy/` — `.understand-anything/` layout.
- `install/` — local git remote with a pinned tag and a corrupted tarball fixture.

## 6. Evidence and exit criteria

For each test: command, fixture hash, expected/actual, timestamp, environment, and a pass/fail artefact. A vulnerability is only "fixed" when:

1. Its regression test fails on the parent commit and passes on the fix.
2. The full functional suite passes.
3. The OS-level control (E7) passes independently of application code.
4. The evidence is attached to the change.

Release gate: SEC-T-01 … SEC-T-35 green, FUN-T-01 … FUN-T-20 green, SBOM present, and no high/critical advisory in runtime dependencies without a documented mitigation.

## 7. Mapping to findings

| Finding | Tests |
|---|---|
| SEC-001 | SEC-T-02, 03, 32, 33 |
| SEC-002 | SEC-T-01, 02, 04, 31, 32, 33 |
| SEC-003 | SEC-T-08, 09, 12, 13, 14, 29 |
| SEC-004 | SEC-T-17 |
| SEC-005 | SEC-T-14, 15, 16, 29 |
| SEC-006 | SEC-T-10, 11 |
| SEC-007 | SEC-T-05, 06, 07, 35 |
| SEC-008 | SEC-T-18, 19, 20 |
| SEC-009 | SEC-T-20, 21, 22, 34 |
| SEC-010 | SEC-T-25, 26 |
| SEC-011 | SEC-T-23 |
| SEC-012 | SEC-T-24 |
| SEC-013 | SEC-T-27, 28 |
| SEC-014 | SEC-T-28 |
| SEC-015 | SEC-T-08, 09, 13 |
| SEC-016 | SEC-T-17 (artifact hygiene), FUN-T-07 |
| SEC-017 | SEC-T-28 |
| SEC-018 | SEC-T-31 (allow-list), static URL inventory |
| SEC-019 | release/version check |

## 8. Explicit non-tests

- No test may run against a real proprietary repository.
- No test may use real credentials or a real model provider account.
- No test may attempt destructive actions on the workstation; the E7 container is disposable.
- No exploit is executed during the audit; all tests above are for the remediation phase.
