# Security Audit — Understand Anything

**Status:** P0 remediation implemented, P1 partially implemented (see below). No audit finding was closed without a regression test.
**Audited commit:** `b79a890cdbb5a82126fba1c9f809f08e3f3e5e6f` (2026-11-29), clean working tree.
**Companion change:** `openspec/changes/harden-source-privacy/` (proposal, capability specs, design, tasks).

## Implementation status (2026-11-30)

| Area | Status |
|---|---|
| P0 — consent gate, machine-local auto-update, secret deny-list, single sanitised save, offline mode, corrected docs | **Implemented and tested** |
| P1 — ref validation, canonical preview containment, Host/Origin + CSP headers, MCP scoping, agent least privilege, Kiro grant reduction | **Implemented and tested** |
| P1 — token→session exchange, MCP token redaction, strict remote-image mode | **Implemented and tested** |
| P1 — pinned/verified installer and viewer tarball | **Implemented and tested** |
| P2/P3 — artifact classification, SBOM/provenance, CI pins, advisory review, release checklist | **Implemented and tested** |
| P3 — isolated container matrix | **Verified locally**: 72 security tests pass with `--network none` and a read-only root filesystem |

Evidence: `openspec/changes/harden-source-privacy/tasks.md` (49/49 tasks complete) and `tests/security/` (new regression suite). `pnpm test` and `pnpm lint` are green; `core` tests are green (1028).

## Executive summary

Understand Anything is a local-first static analyzer wrapped in an LLM agent pipeline. The repository code itself does **not** phone home, does **not** contain a backdoor, obfuscated payload, telemetry SDK or covert endpoint, and binds its local servers to loopback with a per-process token. That is the good news, and it is verified rather than assumed.

The security problem is elsewhere: **the product's most sensitive action — sending analyzed source to a model — is implicit, unattended and partly controlled by the analyzed repository.** The `/understand` pipeline reads source and hands it to the host agent, which sends it to the configured provider with no product-level consent gate and no offline mode. A `PostToolUse` hook turns any commit into another unattended analysis when `.ua/config.json` says `autoUpdate: true`, and that file is documented as committable, so a teammate or a malicious PR can enable egress for everyone. The default scan does not exclude `.env` or key material. The full-run graph writer bypasses the project's own absolute-path sanitiser, so the artifact users are told to commit can contain home-directory paths. The local viewer follows symlinks when serving source previews, the MCP server accepts any `projectPath`, and the install/update path executes mutable or unverified upstream code.

None of these is a remote unauthenticated exploit against a correctly deployed instance. Together they are enough to make the tool unsafe for proprietary code under its current defaults, which is exactly the use case it targets.

## Findings by severity

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 5 |
| Medium | 6 |
| Low | 5 |
| Informational | 3 |
| **Total** | **19** |

High-severity findings:

| ID | Finding |
|---|---|
| SEC-001 | Unattended model egress on commit, enableable by repository content |
| SEC-002 | No consent gate or offline mode; security docs overstate locality |
| SEC-003 | Prompt injection into agents that hold write/shell tools, with inconsistent untrusted-data clauses |
| SEC-004 | Graph save bypasses the absolute-path sanitiser on the primary and incremental paths |
| SEC-005 | `.env`, keys and credential stores are in default scan scope and sent to the model |

Medium: Git option injection in legacy helpers (SEC-006), symlink/TOCTOU in source preview (SEC-007), credential in URL and agent transcript (SEC-008), Vite dev-server surface and parent-directory graph lookup (SEC-009), unpinned/unverified install and update (SEC-010), unrestricted MCP `projectPath` (SEC-011).

See `SECURITY_AUDIT.md` for evidence, preconditions, CVSS, fixes, compatibility and tests for every item.

## Intellectual-property risk

The tool exists to reveal architecture; the graph is therefore sensitive by nature.

1. **Graph as committed artifact.** The README instructs users to commit `.ua/` (minus scratch) and even suggests Git LFS. The graph contains semantic summaries, layer names, tour narratives and per-file lessons — enough to reconstruct design intent without source. Committing it to a public or wide-audience repository is an IP disclosure. It is a policy decision, not a bug, but the documentation does not classify it as confidential.
2. **Absolute paths.** SEC-004 means the committed graph can also reveal usernames and directory layout.
3. **Model egress.** SEC-001/002 mean the richest IP (source plus business rules) can leave the machine without a recorded decision.
4. **Secrets.** SEC-005 can turn an architecture tool into a credential leak.
5. **Symlink preview.** SEC-007 can expose arbitrary local files through the dashboard, not just project source.

The proposed architecture treats S2 data (graph, summaries, inventory, lessons) as confidential, keeps S3 (secrets) out of scope entirely, and makes egress explicit.

## Scope and coverage

**Reviewed:** all shipped core modules (persistence, ignore filter, staleness, tree-sitter plugin, Figma client, extractors/parsers), all skill scripts and prompts, all agent definitions, hooks, dashboard middleware and rendering, the standalone viewer, the MCP server, installers, CI workflows, manifests/lockfile structure, vendored binaries, and targeted Git history. Public reports #20, #432 and #656 were re-verified against this commit.

**Not reviewed / not verified:** third-party agent runtimes and their permission models, model providers, transitive dependency source, WASM/native binary internals, dynamic exploitability, and the full 919-commit history. No SCA/CVE sweep beyond Astro. See `PROJECT_CONTEXT.md` §10.

## Documents

| Document | Contents |
|---|---|
| `PROJECT_CONTEXT.md` | Architecture, components, entry points, data flows, trust boundaries, critical/optional parts, limitations |
| `THREAT_MODEL.md` | Assets, threat agents, STRIDE, 14 required scenarios, risk summary |
| `SECURITY_AUDIT.md` | Methodology, 19 findings with evidence and fixes, report verification, false positives, coverage gaps |
| `SECURE_ARCHITECTURE.md` | Local-first design, egress policy, isolation (container/firewall), server architecture, dependency/update controls, preserved functionality |
| `REMEDIATION_PLAN.md` | P0–P3 work items with files, changes, dependencies, risks, tests, acceptance, rollback, complexity and order |
| `SECURITY_TEST_MATRIX.md` | 35 security regression tests, 20 functional tests, fixtures, environments, evidence and exit criteria |
| `SECURITY_POLICY.md` | Normative rules for future changes, prohibited patterns, exceptions, review checklist |

## Recommended order

1. **P0 (blocking for proprietary use):** consent gate, machine-local auto-update, secret deny-list, single sanitised save path, offline mode and corrected documentation.
2. **P1:** ref validation, canonical preview containment, token→session exchange, server hardening, MCP scoping, agent least privilege, verified acquisition, egress journal.
3. **P2:** CSP/strict images, artifact classification, SBOM/provenance and CI pins.
4. **P3:** continuous security programme and automated invariant checks.

Do not deploy P0 partially: consent without the deny-list still leaks secrets; the deny-list without consent still leaks source.

## Next steps

1. Review this audit and the OpenSpec change with the maintainers.
2. Approve or adjust the P0 scope and the breaking change to auto-update.
3. Prepare an isolated test environment (network-denied, read-only source mount) and the synthetic fixtures.
4. Start the apply workflow with R-01 and its failing test (SEC-T-03).
5. Re-audit after P1, including a dynamic review of prompt injection and the local servers.

## Limitations of this audit

This is a static, time-bounded review of one commit. It does not prove the absence of vulnerabilities or backdoors, did not execute the tool, did not run its tests, and did not audit the agent runtimes or dependency internals. The conclusion that should be drawn is narrow and useful: the product's own code is honest about its network behaviour, but its **trust model around LLM egress and repository-controlled configuration is not safe by default**, and the remediation plan addresses that directly. Completion of the remediation does not equal proven security; it establishes verifiable controls and tests.
