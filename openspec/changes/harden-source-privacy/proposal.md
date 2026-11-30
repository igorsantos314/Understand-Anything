# Proposal

## Why

Understand Anything reads private source code and then routes it through an LLM-driven agent pipeline. The current design has no explicit consent gate for that egress, can transmit changed files automatically after a commit, scans secret-bearing files such as `.env` by default, and writes a graph artifact that is meant to be committed even though the full-run save path bypasses the existing absolute-path sanitiser. For a tool whose purpose is analyzing proprietary code, the trust boundary between "local structural analysis" and "source code leaves the machine" is not enforced or even clearly declared.

At the same time, the local HTTP surface (dashboard, viewer, MCP) and the install/update path (`curl | bash`, `git pull`, `npx <release tarball>`) introduce privilege and supply-chain exposure that is not covered by an explicit security policy. This change plans the controls needed to use the tool safely on private codebases without removing its core analysis, graphing, dashboard, MCP or agent-integration functionality.

## What Changes

- Introduce an explicit, per-project egress-consent gate before any analyzed content is sent to an LLM provider, with a documented offline/degraded mode.
- Make automatic graph updates opt-in per user and per machine, never inherited silently from a committed `.ua/config.json`, and never unattended when untrusted repository content is involved.
- Default-exclude credential and secret-bearing files from the scan, and add a hard deny-list that cannot be re-enabled by project-controlled ignore files.
- Route every graph write (full, incremental, subdomain merge) through one sanitiser so absolute host paths never reach a committed artifact.
- Harden the local servers: token transport, Host/Origin checks, realpath containment, symlink refusal, and a read-only endpoint surface.
- Constrain the MCP server to a project scope instead of accepting any `projectPath` from the client.
- Harden the install/update path: pinned upstream revisions, checksum/signature verification for the viewer tarball, no silent dependency installation, and an auditable update step.
- Add supply-chain controls: frozen lockfile installs, SHA-pinned CI actions, SBOM generation, and provenance notes for vendored WASM grammars.
- Publish `docs/security/*` as the audit record, threat model, remediation plan, test matrix and security policy that govern future changes.

No existing user-facing capability is removed. **BREAKING** for projects that rely on committed `.ua/config.json` to enable auto-update: auto-update becomes machine-local opt-in. **BREAKING** for scripts that call the public `getChangedFiles`/`isStale` helpers with unvalidated refs: refs are validated before use.

## Capabilities

### New Capabilities

- `security/source-privacy`: consent, egress policy, secret exclusion, artifact sanitisation, and auto-update gating for analyzed source.
- `security/local-attack-surface`: dashboard, viewer and MCP exposure, path containment, token handling, and least-privilege agent/tool grants.
- `security/supply-chain-integrity`: dependency resolution, install/update integrity, vendored binaries, CI hardening and SBOM/provenance requirements.

### Modified Capabilities

None. No OpenSpec capability existed before this change.

## Impact

- **Skills/agents**: `skills/understand/*`, `skills/understand-dashboard/SKILL.md`, `skills/understand-figma/figma-scan.mjs`, `agents/file-analyzer.md`, `hooks/*`.
- **Core**: `packages/core/src/persistence`, `staleness.ts`, `ignore-filter.ts`, `plugins/tree-sitter-plugin.ts`, package manifests.
- **Dashboard/viewer/MCP**: `packages/dashboard/vite.config.ts`, `packages/viewer/bin/viewer.mjs`, `packages/mcp/bin/*.mjs`.
- **Installer/CI**: `install.sh`, `install.ps1`, `README.md`, `.github/workflows/*`, `pnpm-lock.yaml`.
- **Docs**: new `docs/security/` tree (README, context, threat model, audit, architecture, remediation, test matrix, policy).
- **Compatibility**: analysis output, graph schema, dashboard behaviour and MCP tool names stay unchanged; only trust decisions, defaults and transport hardening change.
