# Remediation Plan — Understand Anything

Priorities are assigned by risk to source-code confidentiality and host integrity, not by implementation effort. P0 must be complete before the tool is used on proprietary code. Every item is independently reviewable and leaves the product functional.

**Sequence rule:** tests first (see `SECURITY_TEST_MATRIX.md`), then the smallest safe change, then regression + functional verification, then documentation and evidence.

## Overview

| ID | Priority | Item | Findings | Complexity | Order |
|---|---|---|---|---|---|
| R-01 | P0 | Consent store and gate | SEC-002 | M | 1 |
| R-02 | P0 | Machine-local auto-update authority | SEC-001 | S | 2 |
| R-03 | P0 | Immutable secret deny-list | SEC-005 | S | 3 |
| R-04 | P0 | Single sanitised save path | SEC-004 | M | 4 |
| R-05 | P0 | Offline mode and accurate documentation | SEC-002 | S | 5 |
| R-06 | P1 | Ref validation in legacy Git helpers | SEC-006 | S | 6 |
| R-07 | P1 | Canonical preview containment | SEC-007 | M | 7 |
| R-08 | P1 | Token→session exchange | SEC-008 | M | 8 |
| R-09 | P1 | Server route/header hardening and dev fallback | SEC-009, SEC-012 | M | 9 |
| R-10 | P1 | MCP project scoping | SEC-011 | S | 10 |
| R-11 | P1 | Agent prompt and tool least privilege | SEC-003, SEC-015 | M | 11 |
| R-12 | P1 | Pinned and verified acquisition | SEC-010 | M | 12 |
| R-13 | P1 | Local egress journal | SEC-001, SEC-002 | S | 13 |
| R-14 | P2 | CSP and strict remote-image mode | SEC-012 | S | 14 |
| R-15 | P2 | Artifact classification and scratch ignores | SEC-016 | S | 15 |
| R-16 | P2 | SBOM, provenance and CI pins | SEC-013, SEC-014, SEC-017 | M | 16 |
| R-17 | P3 | Continuous security programme | all | M | 17 |
| R-18 | P3 | URL inventory and version sync | SEC-018, SEC-019 | S | 18 |

---

## P0 — Critical risks to source confidentiality

### R-01 — Consent store and gate

- **Related:** SEC-002; threat S4/S6.
- **Objective:** Record an explicit per-project/provider decision before any model-backed stage runs.
- **Rationale:** The pipeline cannot function without model calls; the absence of a decision point is the root cause of unintentional disclosure.
- **Files:** new consent module (core or a small CLI), `skills/understand/SKILL.md` Phase 0, `hooks/auto-update-prompt.md`, `hooks/session-start-stale-check.mjs`, `hooks/post-tool-use-auto-update.mjs`, docs.
- **Changes:** machine-local JSON store keyed by canonical project path + provider + categories; `consent status/grant/revoke`; gate at Phase 0 and in the hook; abort dispatch if absent.
- **Depends on:** none.
- **Implementation risks:** host runtimes may not surface a blocking prompt in non-interactive mode → default to deny and print the exact grant command.
- **Architecture impact:** introduces the egress decision layer (see `SECURE_ARCHITECTURE.md` §4).
- **Functional impact:** one extra prompt on first use; subsequent runs unchanged.
- **Tests:** decline/grant/revoke, non-interactive default-deny, project move, provider change.
- **Acceptance:** no model call occurs without a recorded grant; revoke restores the prompt.
- **Rollback:** remove the gate call; store remains inert.
- **Complexity:** M.

### R-02 — Machine-local auto-update authority

- **Related:** SEC-001.
- **Objective:** Prevent repository content from enabling unattended analysis.
- **Rationale:** Committed `.ua/config.json` is under contributor control.
- **Files:** both hooks, `skills/understand/SKILL.md` (flags), `README.md`.
- **Changes:** read authoritative state from machine-local config; project value is advisory; warn on mismatch; pause when a commit changes trust-sensitive files; remove "do not ask for confirmation".
- **Depends on:** R-01.
- **Implementation risks:** existing users lose automatic updates until they opt in → announce in release notes.
- **Architecture impact:** configuration authority moves out of the repo.
- **Functional impact:** auto-update becomes per-machine opt-in.
- **Tests:** malicious config fixture; trust-sensitive commit; disabled path.
- **Acceptance:** no unattended egress from a repo-supplied value.
- **Rollback:** feature flag `UA_AUTO_UPDATE_TRUST_PROJECT=1` for one release, logged.
- **Complexity:** S.

### R-03 — Immutable secret deny-list

- **Related:** SEC-005.
- **Objective:** Never read or transmit credential material.
- **Rationale:** Default scan scope includes `.env` and keys; negation patterns can re-include them.
- **Files:** `packages/core/src/ignore-filter.ts`, `skills/understand/scan-project.mjs`, `agents/file-analyzer.md`, tests.
- **Changes:** deny-list evaluated after negation; distinct security-exclusion counter; same check in the walk fallback; post-scan assertion; warning in the analysis summary.
- **Depends on:** none.
- **Implementation risks:** false positives on templates or intentionally scanned files → allow-list `.env.example/.sample/.template`, documented override with warning (never for keys).
- **Architecture impact:** data scoping layer.
- **Functional impact:** fewer files scanned; clearer warnings.
- **Tests:** every deny pattern, negation attempt, non-git fixture, template file.
- **Acceptance:** no deny-listed path in scan output, fingerprints or import map.
- **Rollback:** revert the filter layer; the counter is inert.
- **Complexity:** S.

### R-04 — Single sanitised save path

- **Related:** SEC-004; #20.
- **Objective:** Ensure no absolute host path is persisted in any artifact.
- **Rationale:** `saveGraph` sanitises but is bypassed; the committed artifact is the real exposure.
- **Files:** `packages/core/src/persistence/index.ts`, `skills/understand/SKILL.md` Phase 7, `finalize-incremental.mjs`, `merge-subdomain-graphs.py` publication, docs.
- **Changes:** `saveGraphArtifact` (validate + sanitise + atomic rename); CLI wrapper; route full, incremental, SKIP and rollback writes through it; sanitise `layers`/`tour`/`meta`/lessons; `--check-paths`.
- **Depends on:** none.
- **Implementation risks:** relative-path rewrite may change displayed path identity → keep the same normalisation the dashboard uses.
- **Architecture impact:** one persistence boundary.
- **Functional impact:** identical UI; safer artifact.
- **Tests:** absolute-inside/outside, nested fields, incremental, rollback, dirty graph check.
- **Acceptance:** zero absolute paths after any save; `--check-paths` returns non-zero on a dirty graph.
- **Rollback:** switch the CLI wrapper back to direct write (not recommended; keep for one release).
- **Complexity:** M.

### R-05 — Offline mode and accurate documentation

- **Related:** SEC-002.
- **Objective:** Provide a usable no-egress mode and correct the security claims.
- **Rationale:** Users must be able to analyze without any remote transmission and must be told the truth about the default.
- **Files:** `skills/understand/SKILL.md`, hooks, `README.md`, `SECURITY.md`, `docs/security/*`.
- **Changes:** `--offline`/`UA_OFFLINE=1`; skip model stages and external APIs; report skipped stages; rewrite locality statements; add a data-flow table.
- **Depends on:** R-01 (mutually reinforcing).
- **Implementation risks:** users may expect a semantic graph offline → state clearly that only structural output is produced.
- **Architecture impact:** local-first guarantee.
- **Functional impact:** new mode; default unchanged except consent.
- **Tests:** network-denied run completes structural outputs; docs assertion.
- **Acceptance:** offline run makes no outbound request; docs match behaviour.
- **Rollback:** remove the flag; documentation stays corrected.
- **Complexity:** S.

---

## P1 — High risks and exposure reduction

### R-06 — Ref validation in legacy Git helpers

- **Related:** SEC-006; #656 VULN-001.
- **Objective:** Eliminate option injection from project-derived refs.
- **Rationale:** Public API still interpolates an unvalidated value into `git diff`.
- **Files:** `packages/core/src/staleness.ts`, `packages/core/src/index.ts`, tests.
- **Changes:** `rev-parse --verify --end-of-options <ref>^{commit}`; use the resolved OID; reject leading `-`/`..`; deprecate `isStale`/`getChangedFiles` in favour of the validated freshness API.
- **Depends on:** none.
- **Implementation risks:** callers passing symbolic refs must still work → resolution handles them.
- **Architecture impact:** one validated Git access path.
- **Functional impact:** invalid input now fails instead of silently returning `[]`.
- **Tests:** `--output`, `-p`, `--exec-path`, `..`, valid hash/ref.
- **Acceptance:** no attacker-controlled option reaches `git`.
- **Rollback:** revert the function; keep the deprecation note.
- **Complexity:** S.

### R-07 — Canonical preview containment

- **Related:** SEC-007; threat S11.
- **Objective:** Prevent link/TOCTOU escapes from `/file-content.json`.
- **Rationale:** Lexical checks plus `statSync` are insufficient when a graph and link can be committed.
- **Files:** `packages/viewer/bin/viewer.mjs`, `packages/dashboard/vite.config.ts`, shared helper, tests.
- **Changes:** `realpath` root/candidate; strict containment; `lstat` reject links; `O_NOFOLLOW`; `fstat` descriptor; size/type checks; Windows fallback documented.
- **Depends on:** none.
- **Implementation risks:** platform differences → feature-detect and fall back to `lstat`+`realpath`+`fstat`.
- **Architecture impact:** one containment routine for both servers.
- **Functional impact:** link nodes no longer previewable; normal files unchanged.
- **Tests:** symlink, traversal, encoded traversal, NUL, swap, large, binary, regular.
- **Acceptance:** no read outside the project under any tested input.
- **Rollback:** revert to lexical checks (not recommended).
- **Complexity:** M.

### R-08 — Token→session exchange

- **Related:** SEC-008.
- **Objective:** Keep the credential out of URLs, transcripts and referrers.
- **Rationale:** Query-string credentials leak through normal usage.
- **Files:** both servers, dashboard `App.tsx`/`TokenGate.tsx`, MCP dashboard tool, dashboard skill docs.
- **Changes:** bootstrap token → `HttpOnly; SameSite=Strict` cookie; history scrub; bearer path for CLI; MCP stops returning the raw token by default; rotate per process.
- **Depends on:** none.
- **Implementation risks:** browser cookie handling on loopback; fallback to query token behind a flag for one release.
- **Architecture impact:** authentication layer.
- **Functional impact:** one redirect; URL no longer contains the secret.
- **Tests:** no token in `location.search`; cookie flags; cross-origin request rejected; MCP output has no secret.
- **Acceptance:** credential never appears in a shareable URL by default.
- **Rollback:** `UA_ALLOW_QUERY_TOKEN=1` for one release, logged.
- **Complexity:** M.

### R-09 — Server route/header hardening and dev fallback

- **Related:** SEC-009, SEC-012.
- **Objective:** Reduce the dev server surface and add uniform headers.
- **Rationale:** Vite serves much more than the data endpoints; protections vary by version.
- **Files:** `vite.config.ts`, `viewer.mjs`, dashboard skill.
- **Changes:** central protected-route table; Host/Origin validation; `nosniff`, `no-referrer`, `no-store`, `frame-ancestors`; prefer the viewer; explicit project selection; warn on fallback; document `server.fs`.
- **Depends on:** R-07, R-08.
- **Implementation risks:** breaking HMR or dev ergonomics → scope strict checks to data routes; keep HMR on loopback.
- **Architecture impact:** server hardening layer.
- **Functional impact:** dev fallback may need an explicit `GRAPH_DIR`.
- **Tests:** Host mismatch, cross-origin, unprotected route, header assertions, parent-directory lookup.
- **Acceptance:** no project data outside the protected table; headers present on every route.
- **Rollback:** remove strict Host checks behind a flag for one release.
- **Complexity:** M.

### R-10 — MCP project scoping

- **Related:** SEC-011.
- **Objective:** Restrict MCP tools to an authorized project root.
- **Rationale:** Cross-project reads are a data-access primitive.
- **Files:** `packages/mcp/bin/understand-anything-mcp.mjs`, MCP README.
- **Changes:** startup root (`--project`, env, cwd); canonical containment; multiple roots only via startup flags; non-enumerating errors; dashboard spawn restricted.
- **Depends on:** none.
- **Implementation risks:** monorepo workflows using sibling paths → allow repeated `--project`.
- **Architecture impact:** MCP trust boundary.
- **Functional impact:** out-of-root calls fail; in-root calls unchanged.
- **Tests:** outside root, inside root, symlink, dashboard spawn.
- **Acceptance:** no tool reads outside the authorized root.
- **Rollback:** `UA_MCP_ALLOW_ANY_PROJECT=1` for one release, logged.
- **Complexity:** S.

### R-11 — Agent prompt and tool least privilege

- **Related:** SEC-003, SEC-015; threat S4/S14.
- **Objective:** Reduce prompt-injection blast radius.
- **Rationale:** Content agents read hostile text and hold write/shell tools.
- **Files:** all `agents/*.md`, `skills/understand/SKILL.md`, `install.sh`, `install.ps1`.
- **Changes:** untrusted-data clause in every content agent; fixed output directory; split tool profiles by stage; drop `subagent`; document minimum host permissions; move script-authored validation into bundled helpers where feasible.
- **Depends on:** none (pairs with R-07/R-09 for containment).
- **Implementation risks:** prompt changes can alter output quality → run the fixture suite and a real sample project before/after.
- **Architecture impact:** agent capability model.
- **Functional impact:** same pipeline; possibly more orchestrator work.
- **Tests:** injection fixtures across comment/README/config; tool-denial harness; generated config snapshot.
- **Acceptance:** injected instructions do not cause out-of-scope reads/writes/commands in the harness.
- **Rollback:** restore the previous prompts/config; clauses are additive.
- **Complexity:** M.

### R-12 — Pinned and verified acquisition

- **Related:** SEC-010.
- **Objective:** Make install/update reproducible and integrity-checked.
- **Rationale:** Pipe-to-shell, mutable branch and unverified tarball are the highest-impact supply-chain paths.
- **Files:** `install.sh`, `install.ps1`, dashboard skill, `/understand` pre-flight, `README.md`, release process.
- **Changes:** `UA_REF` pinned tag/commit; print resolved revision; verify viewer SHA-256; require confirmation without digest; explicit install command instead of implicit `pnpm install`; `--update` diff preview + divergence refusal.
- **Depends on:** release process must publish digests.
- **Implementation risks:** extra steps frustrate users → clear one-line UX and cached verification.
- **Architecture impact:** acquisition layer.
- **Functional impact:** installs are pinned; dashboard fast path may require confirmation once.
- **Tests:** pinned install, corrupted tarball, missing digest, divergence, no implicit install.
- **Acceptance:** no unverified executable runs by default.
- **Rollback:** `UA_INSECURE_SKIP_VERIFY=1` for one release, warned and logged.
- **Complexity:** M.

### R-13 — Local egress journal

- **Related:** SEC-001, SEC-002.
- **Objective:** Make egress observable and auditable.
- **Rationale:** Consent without evidence is unverifiable.
- **Files:** consent module, hooks, skills.
- **Changes:** metadata-only JSONL (`0600`), written before dispatch; `consent log`/`--last` commands; never transmitted.
- **Depends on:** R-01.
- **Implementation risks:** extra file writes → keep it append-only and best-effort, but fail closed if it cannot be written when egress is about to occur.
- **Architecture impact:** audit layer.
- **Functional impact:** none visible beyond the command.
- **Tests:** record fields, permissions, no content, rotation/delete.
- **Acceptance:** each authorized dispatch has exactly one entry.
- **Rollback:** disable writes; consent still enforced.
- **Complexity:** S.

---

## P2 — Hardening

### R-14 — CSP and strict remote-image mode

- **Related:** SEC-012.
- **Objective:** Limit rendering-side leakage and add a second defence layer.
- **Files:** both servers, markdown renderer.
- **Changes:** CSP + security headers; strict mode blocks non-self images; document the trade-off.
- **Depends on:** R-09.
- **Risks:** doc images break in strict mode → opt-in.
- **Functional impact:** default allows `https:` images; strict blocks them.
- **Tests:** headers, beacon fixture, link `rel`, javascript URL.
- **Acceptance:** strict mode produces no third-party request.
- **Rollback:** remove CSP override; strict flag off.
- **Complexity:** S.

### R-15 — Artifact classification and scratch ignores

- **Related:** SEC-016.
- **Objective:** Prevent accidental commit of scratch/sensitive graph metadata.
- **Files:** `.gitignore` template, `README.md`, pre-commit helper.
- **Changes:** generated `.ua/.gitignore` for `intermediate/`, `tmp/`, `.trash-*`, `diff-overlay.json`, `fingerprints.json` (choose), `*.log`; documentation warning that the graph is confidential architecture metadata.
- **Depends on:** R-04.
- **Risks:** users who intentionally commit fingerprints lose them → document.
- **Functional impact:** none.
- **Tests:** fixture staging, pre-commit warning.
- **Acceptance:** `git add .ua` never stages scratch by default.
- **Rollback:** remove the generated file.
- **Complexity:** S.

### R-16 — SBOM, provenance and CI pins

- **Related:** SEC-013, SEC-014, SEC-017.
- **Objective:** Make the dependency and binary supply chain auditable.
- **Files:** workflows, package manifests, `BUILD.md` files, release process.
- **Changes:** SHA-pin actions; frozen installs; SBOM per release; WASM checksums/provenance; dependency review; Astro upgraded/tracked separately with telemetry disabled.
- **Depends on:** R-12 (release process).
- **Risks:** CI churn → automate with Dependabot/Renovate and a lockfile bot.
- **Functional impact:** none for users.
- **Tests:** workflow lint, drift failure, SBOM presence, checksum verification.
- **Acceptance:** every release ships an SBOM and verified binaries.
- **Rollback:** revert workflow commit; artifacts remain.
- **Complexity:** M.

---

## P3 — Continuous security

### R-17 — Continuous security programme

- **Related:** all.
- **Objective:** Keep the controls effective over time.
- **Changes:** weekly advisory job; quarterly threat-model review; fuzzing for parsers; release security checklist; upstream diff review; incident response contact; security regression suite in CI; container/network profile in the docs and CI.
- **Depends on:** P0–P2.
- **Risks:** process fatigue → automate and keep the checklist short.
- **Acceptance:** every release has evidence for the checklist; regressions block merge.
- **Rollback:** not applicable (process).
- **Complexity:** M.

### R-18 — URL inventory and version sync

- **Related:** SEC-018, SEC-019.
- **Objective:** Preserve the no-telemetry property and release consistency.
- **Changes:** static allow-list test for outbound URLs; include the MCP package in the version-sync list; CI assertion.
- **Depends on:** none.
- **Risks:** false positives on docs URLs → scope to shipped code.
- **Acceptance:** a new URL or version drift fails CI.
- **Rollback:** remove the test.
- **Complexity:** S.

---

## Sequencing and rollback strategy

1. **Weeks 1–2 (P0):** R-01 → R-02 → R-03 → R-04 → R-05. These are the minimum for handling proprietary code. Do not ship partial P0: consent without the deny-list still transmits secrets; the deny-list without consent still transmits source.
2. **Weeks 3–5 (P1):** R-06, R-07, R-08, R-09, R-10, R-11, R-12, R-13. Group server changes (R-07/08/09) into one review because they share the request pipeline.
3. **Weeks 6–8 (P2):** R-14, R-15, R-16.
4. **Ongoing (P3):** R-17, R-18.

Each change carries a one-release bypass flag, off by default and logged when enabled. Rollback is a revert of the smallest commit; no data migration is required except the one-time consent prompt. The graph format does not change, so old and new versions can read each other's artifacts.

## Acceptance gates

- **P0 gate:** a synthetic repository with a committed enabling config, a `.env`, an absolute-path graph and no consent ⇒ no model call, no secret read, no absolute path persisted.
- **P1 gate:** a hostile graph + symlink ⇒ no file outside the project served; a leaked URL ⇒ no reusable credential; an out-of-root MCP call ⇒ rejected; a corrupted tarball ⇒ not executed.
- **P2 gate:** CI fails on unpinned action, lockfile drift or missing SBOM; strict mode produces no beacon.
- **P3 gate:** the matrix in `SECURITY_TEST_MATRIX.md` runs green in the network-denied container.
