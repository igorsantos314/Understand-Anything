# Design

## Context

See `proposal.md` — Why. The current tree separates deterministic local work (scan, parse, fingerprint, merge, serve) from LLM work performed by the host agent (Claude Code, Devin, Codex, OpenCode, …). Repository code never calls a model provider; the agent runtime does, using the `Read`/`Grep`/`Bash` tools that the skill prompts it to use. That makes egress a property of the prompt and permission layer, not of a single client module. The audit (`docs/security/SECURITY_AUDIT.md`) records the concrete gaps this design addresses: unattended post-commit egress, no consent record, secret-bearing files in scope, a graph save path that bypasses `sanitiseFilePaths`, query-string credentials, non-canonical file-preview containment, an unrestricted MCP `projectPath`, and an installer/updater that executes mutable upstream code.

Constraints:

- The graph schema, MCP tool names, dashboard routes and offline viewing must remain compatible.
- Agents are provided by third-party runtimes; the product can only constrain them through prompts, generated configuration and a small set of bundled scripts.
- Structural analysis must remain usable with no network and no model.
- Security must not rely solely on the application's own checks; OS-level controls must be usable as defence in depth.

## Goals / Non-Goals

**Goals:**

- Make "source leaves the machine" an explicit, recorded, revocable decision per project and provider.
- Ensure no repository-controlled file can turn on remote processing or unattended analysis.
- Guarantee a single sanitiser for every persisted graph variant.
- Fail closed on credential files, path escapes, symlinks and unvalidated refs.
- Make the local server surface read-only, loopback-only and credential-gated without leaking the credential.
- Make installation and updates pinned, verified and reviewable.

**Non-Goals:**

- Sandboxing the host agent runtime itself. The design specifies what the product can enforce and what must be delegated to the OS/container (documented in `docs/security/SECURE_ARCHITECTURE.md`).
- Replacing the LLM pipeline with a local model. Local-model support is an option, not a requirement.
- Preventing a user with local write access from deliberately publishing their own graph. The threat model covers contributor-supplied content, not a hostile local operator.
- Changing graph semantics, node/edge types or dashboard features.

## Decisions

### D1 — Egress broker with a machine-local consent store

Introduce a single decision point used by every skill/hook before dispatching a model-backed stage. Consent is keyed by `(canonical project path, provider identity, data-category set)` and stored in machine-local state (for example under the platform config directory), never in the project data directory.

- *Why*: the agent performs the call, so the product cannot intercept it at the socket. It can, however, refuse to start the pipeline and refuse to dispatch agents until consent is recorded, and it can make the hook silent otherwise.
- *Alternative considered*: a local proxy that all model traffic must traverse. Stronger, but incompatible with third-party agent runtimes that own their HTTP client; keep it as an optional hardened mode for users who can configure a base URL.

### D2 — Split "advisory" project config from "authoritative" machine config

Project `config.json` remains the place for presentation preferences (`outputLanguage`, `autoUpdate` display state) but the scheduler reads the authoritative enablement from machine-local state. Machine state records the project path and a fingerprint of the project root (for example the git common-dir), and is invalidated if the project moves.

- *Why*: `.ua/config.json` is documented as committable; a teammate (or a malicious PR) must not be able to enable egress for everyone.
- *Alternative considered*: keep project config but require a signed value. Rejected: key management is disproportionate for a local tool and still trusts the repo owner.

### D3 — Two-layer file exclusion: defaults plus an immutable deny-list

`createIgnoreFilter` gains a deny-list layer evaluated last and outside the `ignore` negation semantics. Deny-list entries: `.env*` (except `.env.example`/`.env.sample`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, `.npmrc` (when it contains `_authToken`), `.netrc`, `.aws/credentials`, `.docker/config.json`, `*.kdbx`, `secrets/**`. The scanner reports these as security exclusions with a distinct counter so the UI can warn.

- *Why*: `ignore` allows later `!pattern` entries to re-include paths; a project-controlled `.understandignore` must not be able to re-enable secrets. Evaluation order alone is insufficient — the deny check must short-circuit.
- *Alternative considered*: rely on the analyzed project's `.gitignore`. Rejected: non-git fallback and tracked secret files bypass it.

### D4 — One persistence function, no direct graph writes

Export `saveGraphArtifact(projectRoot, graph)` (the existing `saveGraph` plus validation and atomic rename) and make the skills call it through a small CLI (`skills/understand/save-graph.mjs`) instead of writing JSON directly. `finalize-incremental.mjs`, `merge-subdomain-graphs.py` output publication and the Phase 7 write all route through it. The sanitiser additionally strips absolute paths from `layers`, `tour`, `code-lessons` and `meta` if present.

- *Why*: today `saveGraph` is effectively dead code for the primary pipeline; the dashboard's own comment proves absolute paths were observed in the wild.
- *Alternative considered*: sanitise only at serve time (current defence). Rejected: the artifact is documented as commit-ready, so on-disk sanitisation is the actual control.

### D5 — Token exchange instead of long-lived query credentials

The server still prints a bootstrap URL, but on first load the page calls `/session` with the bootstrap token, receives an `HttpOnly; SameSite=Strict` cookie scoped to the origin, and replaces the history entry to drop the query string. Data endpoints accept the cookie or an `Authorization: Bearer` header. The bootstrap token is single-use per server process and rotates on restart.

- *Why*: query strings end up in shell scrollback, browser history, agent transcripts and screenshots; cookies scoped to loopback with `SameSite=Strict` remove the cross-site and referrer classes at once.
- *Alternative considered*: keep query token and add `Referrer-Policy: no-referrer`. Necessary but not sufficient — the token is still in transcripts and history.

### D6 — Canonical containment with `realpath` and `O_NOFOLLOW`

Resolve the project root once with `realpathSync`. For a file preview: normalise, reject absolute/`..`/NUL, `realpath` the candidate, require the real path to be strictly under the real project root, require the relative form to be in the graph allowlist, then open with `O_NOFOLLOW` and `fstat` the opened descriptor before reading. Reject non-regular files.

- *Why*: `statSync` follows links and the check/read gap is exploitable when a contributor can commit a link plus a graph. `O_NOFOLLOW` + descriptor-based `fstat` closes the time-of-check/time-of-use window without a race-prone double lookup.
- *Alternative considered*: `lstat` only. Rejected: a link can be swapped after `lstat`.

### D7 — Request-origin validation

Reject requests whose `Host` is not the bound loopback name/port (DNS-rebinding defence) and reject credentialed non-GET requests whose `Origin` is present and not the served origin. Add `Content-Security-Policy: default-src 'self'; img-src 'self' https: data:; connect-src 'self'` and `X-Content-Type-Options: nosniff`. CSP intentionally allows remote images only because rendered markdown may reference them; the policy is tightened to `img-src 'self' data:` when the user enables strict mode.

- *Why*: Vite's defaults have changed across releases and the standalone viewer is hand-written; explicit checks make both behave identically and survive Vite upgrades.
- *Alternative considered*: trust Vite's built-in protections. Rejected: the viewer does not use Vite at runtime and the dashboard's protections are version-dependent.

### D8 — MCP project scope at startup

The MCP server resolves an authorized root from `--project` / `UNDERSTAND_PROJECT_ROOT` / `DEVIN_PROJECT_DIR` / cwd at startup, canonicalises it, and compares every tool argument against it. `projectPath` remains accepted for compatibility but must resolve inside the authorized root; otherwise the tool returns a generic authorization error. A second root can be authorized only by restarting with an explicit flag.

- *Why*: MCP clients and prompt-injected tool calls can otherwise read any project's graph and source previews reachable by the user.
- *Alternative considered*: remove `projectPath`. Rejected: breaks existing clients and legitimate monorepo subdirectory use.

### D9 — Pinned, verified acquisition

Installer: default to a signed tag or commit, print the resolved revision, and support `UA_REF`. Update: `git fetch` the pinned ref, show the diff summary, require confirmation, and detect local commits before fast-forwarding. Viewer: publish a `sha256` alongside the tarball, verify before `npx`, and require explicit confirmation when no digest is available. The skill must never run `pnpm install` implicitly; it reports the exact command and waits.

- *Why*: the current path executes whatever `main` or the release asset contains with the user's full privileges, and the audience is precisely people who cannot afford that.
- *Alternative considered*: npm registry publication with provenance. Good long-term, but release-asset distribution is the current supported path; hashing is the minimal viable control.

### D10 — Capability-scoped agent prompts and generated configs

Add an explicit untrusted-data clause to every agent that reads project content (not only scanner/tour), and require a fixed output location under the data directory. Generated Kiro config drops `subagent` and only grants `write`/`shell` to the pipeline stages that need them. The shell-using stages keep a documented, minimal command set.

- *Why*: prompt injection is the highest-leverage attack on this product; the analyzed repository controls the text the model reads. Prompt-level mitigation is imperfect, so it is paired with D7/D8 and OS isolation guidance.
- *Alternative considered*: run all agents read-only and do writes in the orchestrator. Stronger, but requires redesigning batch output; noted as a follow-up in the remediation plan.

### D11 — Local egress journal

Every authorized egress event appends a metadata-only record (timestamp, project, provider, destination host, stage, file count, commit) to a machine-local JSONL file with `0600` permissions. No payload, no file names by default (opt-in). The journal is the evidence source for the test matrix and gives users an audit trail.

- *Why*: consent without observability is not verifiable. File names are excluded because they are themselves sensitive.

## Risks / Trade-offs

- **Consent fatigue** → Mitigation: one prompt per project/provider, with a persistent, revocable choice and a clear "what will be sent" summary; batch prompts never re-ask.
- **Deny-list false positives** (a legitimate `.env.example`) → Mitigation: explicit allow-list of template names and a clear warning when a file is skipped.
- **Cookie/session complexity in a local tool** → Mitigation: keep a bearer-header path for CLI/agent use; the cookie is only a browser convenience. Token gate remains as fallback if cookies are blocked.
- **`O_NOFOLLOW` portability** (Windows) → Mitigation: on platforms without `O_NOFOLLOW`, use `lstat` + `realpath` + `fstat` comparison and document the residual race; the viewer still refuses links.
- **Pinned installer makes security updates slower** → Mitigation: document a supported `--update` that fetches the newest signed tag and shows the delta; provide a security-advisory channel.
- **MCP scoping breaks multi-repo workflows** → Mitigation: allow multiple explicit roots via repeated `--project` at startup; no runtime escalation.
- **Sanitiser may break legitimate external paths** → Mitigation: keep the current basename fallback and surface a warning in the analysis summary.
- **Strict CSP may break remote images in rendered docs** → Mitigation: default policy allows `https:` images; strict mode is opt-in and documented.
- **Prompt-injection mitigations remain probabilistic** → Mitigation: treat the agent as untrusted, restrict its tools, and pair with container/network isolation in the secure architecture.

## Migration Plan

1. Ship the machine-local consent store and make the hook consult it. Existing `autoUpdate: true` in project config no longer causes unattended egress; the first run after upgrade prompts once.
2. Ship the deny-list and the single save path. Re-run analysis to rewrite existing graphs without absolute paths; document that `sanitise` is applied on the next save.
3. Ship token exchange and Host/Origin checks together with a compatibility window: for one release, both query token and cookie are accepted, with a warning in the log.
4. Ship realpath/`O_NOFOLLOW` containment; add regression tests before enabling strict mode by default.
5. Ship MCP scoping with a deprecation warning when `projectPath` is outside the startup root; then make it an error in the next minor.
6. Ship pinned installer and viewer digest verification; publish the digest in the release notes and in the README.
7. Rollback: every step is behind a documented environment flag (`UA_ALLOW_QUERY_TOKEN`, `UA_MCP_ALLOW_ANY_PROJECT`, `UA_INSECURE_SKIP_VERIFY`) for one release, off by default and logged when used. Removing the flag removes the bypass.

## Open Questions

- Whether the egress journal should record file names behind an explicit `--verbose-egress` flag. It affects only the journal schema; the metadata-only default satisfies the spec.
- Whether the standalone viewer should keep its own HTTP implementation or embed the dashboard middleware. Deferred: the hardening rules in D6/D7 are identical, and consolidating is an implementation choice that does not change the contract.
