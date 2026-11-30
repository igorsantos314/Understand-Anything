# Secure Architecture — Understand Anything

This document defines the target security architecture for using Understand Anything on proprietary code. It is deliberately layered: application controls are necessary but not sufficient, so the deployment model adds OS-level controls that do not depend on the tool behaving correctly.

## 1. Design principles

1. **Local-first by default.** Structural analysis, fingerprinting, graph storage and viewing work with no network.
2. **Explicit egress.** Nothing derived from the analyzed project leaves the machine without a recorded, revocable decision naming the destination.
3. **Read-only source, dedicated output.** The analyzed project is an input, never a write target. Only one dedicated output directory is writable.
4. **Least privilege everywhere.** Agents, servers, subprocesses and installers get the minimum capability needed for their stage.
5. **Fail closed.** Missing configuration, failed verification, unexpected file type or unvalidated input results in refusal, not a permissive fallback.
6. **Verify, don't trust.** Dependencies, binaries, releases and repository configuration are untrusted until verified.
7. **Defence in depth.** Every application control is paired with an OS/network control where one exists.

## 2. Target architecture

```
┌──────────────────────────── Workstation (trusted) ────────────────────────────┐
│                                                                               │
│  ┌──────────────┐     read-only mount      ┌──────────────────────────────┐   │
│  │ Analyzed repo│ ───────────────────────► │  Analyzer sandbox            │   │
│  │ (source)     │                          │  - deterministic scripts     │   │
│  └──────────────┘                          │  - tree-sitter WASM          │   │
│         │                                  │  - no network (netns deny)   │   │
│         │                                  └──────────────┬───────────────┘   │
│         │                                                 │                   │
│         │                                  ┌──────────────▼───────────────┐   │
│         │                                  │  Project data dir (rw only)  │   │
│         │                                  │  .ua/ graph, lessons, meta   │   │
│         │                                  └──────────────┬───────────────┘   │
│         │                                                 │                   │
│  ┌──────▼───────────────┐        consent + journal        │                   │
│  │ Agent runtime        │◄───────────────────────────────┐│                   │
│  │ (Claude/Devin/…)     │                                ││                   │
│  └──────┬───────────────┘                                ││                   │
│         │ model calls (only after opt-in)                ││                   │
│         ▼                                                ││                   │
│  ┌───────────────┐   allow-listed destinations only      ││                   │
│  │ Egress policy │───────────────────────────────────────┘│                   │
│  └───────────────┘                                        │                   │
│                                                           │                   │
│  ┌────────────────────────────────────────────────────────▼───────────────┐   │
│  │ Local viewer (127.0.0.1) — read-only, token→session, realpath-contained│   │
│  └────────────────────────────────────────────────────────────────────────┘   │
└───────────────────────────────────────────────────────────────────────────────┘
```

### 2.1 Component responsibilities

| Layer | Responsibility | Trust |
|---|---|---|
| Analyzer sandbox | Enumerate, parse, fingerprint, merge, validate | Trusted code, untrusted input |
| Data directory | Persist sanitised graph, lessons, meta | Writable, committed by user choice |
| Agent runtime | Semantic analysis, summaries, layers, tour | Semi-trusted; can be prompt-injected |
| Egress policy | Decide and record whether content may leave | Enforcing |
| Egress journal | Metadata-only audit trail | Append-only, user-readable |
| Local viewer | Serve artifacts to a browser | Untrusted requests |
| MCP server | Expose graph queries to an agent | Scoped to one project root |

## 3. Local-first and offline operation

- **Structural-only mode** is a first-class mode: `--offline` (or `UA_OFFLINE=1`) runs scan, structural extraction, import resolution, batching (deterministic clustering), merging, fingerprinting, graph load/search/diff/onboard and the dashboard. It skips every model-backed stage and every external API.
- **No hidden fallback.** If a configured local model endpoint is unreachable, the run fails with a clear error; it never substitutes a remote provider.
- **No background work.** No daemon, scheduler, telemetry agent, auto-updater or remote sync exists or is added. Auto-update is a user-invoked run triggered by a local hook, with consent.
- **Data residency.** The graph, lessons, fingerprints and logs stay on the workstation. Sharing is an explicit `git add` decision.

## 4. Egress policy

### 4.1 Data categories

| Category | Example | Default |
|---|---|---|
| C0 — structural metadata | file count, language, sizes, import graph | May leave only with explicit LLM consent |
| C1 — semantic summaries | model-authored descriptions | Generated remotely only with consent; stored locally |
| C2 — source excerpts / files | function bodies, comments, README, configs | Remote only with consent |
| C3 — secrets | keys, tokens, `.env` | **Never** leaves; never read |
| C4 — host identity | absolute paths, username, home layout | **Never** leaves; stripped before persistence |

### 4.2 Destinations

| Destination | Purpose | Consent | Disable |
|---|---|---|---|
| Configured model provider | Semantic analysis | Per project + provider, required | Offline mode |
| `api.figma.com` | `/understand-figma` only | Per invocation, token explicit | Don't run the skill |
| `github.com` (release asset) | Dashboard viewer fast path | Per update/install, digest verified | Use local build |
| `raw.githubusercontent.com` | Benchmark schema (dev script) | Out of scope for users | Don't run the benchmark |
| Marketing origins (YouTube/trendshift) | Public website only | N/A for the tool | N/A |

Everything else is denied. A CI check inventories outbound URLs and fails on additions outside this table.

### 4.3 Consent record

Machine-local, per `(canonical project path, provider identity, categories)`, with:
- timestamp, tool version, provider endpoint/host, categories, expiry (optional);
- a revoke command;
- a warning when the project's own `config.json` requests a different state.

No project file can create, modify or extend a consent record.

### 4.4 Egress journal

Append-only JSONL with `0600`:
```json
{"ts":"2026-11-29T12:00:00Z","project":"/home/u/work/acme","provider":"anthropic","stage":"file-analyzer","files":12,"commit":"b79a890","categories":["C0","C2"]}
```
No content, no file names by default. Retained locally; deletable by the user; never transmitted.

## 5. Data scoping

1. **Immutable secret deny-list** evaluated outside ignore-negation: `.env*` (except templates), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, `.npmrc` with tokens, `.netrc`, `.aws/credentials`, `.docker/config.json`, `*.kdbx`, `secrets/**`, plus organisation-specific additions via machine-local policy.
2. **Read-only source.** Enforced by mount, not by prompt: `-v "$REPO:/src:ro"` in a container, or an OS ACL that denies writes to the source tree for the agent user.
3. **Dedicated output.** `.ua/` is the only writable path; agents write batch output there only.
4. **Symlink policy.** Refuse symlinks in scan and in preview; resolve `realpath` and require containment.
5. **Artifact sanitisation.** One save path; strip absolute paths from every field; `--check-paths` for existing artifacts.
6. **Graph classification.** Treat the committed graph as confidential by default: document it as "architecture metadata", add a `UA_GRAPH_PUBLIC=0` warning, and recommend a private repo or Git LFS with restricted access.

## 6. Isolation

### 6.1 Recommended deployment (defence in depth)

**Container profile (Linux):**
```bash
docker run --rm -it \
  --network none \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,size=512m \
  -v "$PWD:/src:ro" \
  -v "$PWD/.ua:/out:rw" \
  -v "$HOME/.config/understand-anything:/state:rw" \
  -u "$(id -u):$(id -g)" \
  --cap-drop ALL --security-opt no-new-privileges \
  understand-anything:local
```
- `--network none` in offline mode; when model access is required, use a network that allows only the provider host (proxy or firewall allow-list), not the open internet.
- `--read-only` with only `/out` and `/state` writable.
- No `$HOME` mount; no SSH agent socket; no Docker socket.
- Seccomp default; `no-new-privileges`; non-root.

**macOS:** run as a non-admin user, use a read-only checkout (`chflags uchg` or a separate user), and a PF allow-list for the provider; or a lightweight VM (`lima`/`colima`) with the same mounts.

**Windows:** non-admin account, read-only ACL on the analyzed tree, Windows Firewall outbound rule per executable, and a separate local account for analysis.

### 6.2 Network enforcement outside the app

| Mode | Rule |
|---|---|
| Offline | Deny all egress for the analyzer/agent process group (`iptables` owner match, `pf`, or container `--network none`) |
| Online (consent granted) | Allow DNS + TLS to the provider host only; deny everything else; log attempts |
| Viewer | Loopback only; no external egress needed; block remote images in strict mode |

### 6.3 Least-privilege host permissions

- Agent profile: no auto-approve for `shell`; prompt for writes outside `.ua`; deny `~/.ssh`, `~/.aws`, `~/.config`, keychains and browser profiles.
- No `sudo`, no package manager, no Docker socket, no mounted cloud credentials.
- Read-only checkout for review sessions; a disposable worktree for analysis.

## 7. Local server architecture

```
Browser ──GET /?token=bootstrap──► server
        ◄──302 / + Set-Cookie (HttpOnly, SameSite=Strict, Path=/)──
        ──GET /knowledge-graph.json (cookie)──► validate Host/Origin → serve
        ──GET /file-content.json?path=…──────► normalise → realpath → contain
                                                 → lstat reject link
                                                 → open O_NOFOLLOW → fstat
                                                 → size/binary check → read
```

- Bind loopback only; explicit opt-in for anything else, with a warning.
- Protect every data-bearing route, including future JSON, from one route table.
- CSP: `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`. Remote images are blocked by default; `UA_ALLOW_REMOTE_IMAGES=1` restores `img-src ... https:` for teams that render docs with external images.
- Security headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` on data.
- No mutation routes, no proxy routes, no command execution.
- MCP: one authorized root at startup; non-enumerating errors.

## 8. Dependencies and updates

| Control | Target |
|---|---|
| Frozen lockfile | All installs, CI and skills |
| Exact versions for runtime packages | Core, MCP, viewer |
| Lifecycle-script allow-list | Already present (`onlyBuiltDependencies`/`allowBuilds`); keep and review |
| SBOM per release | CycloneDX or SPDX, attached to the release |
| Provenance for binaries | Source repo + pinned revision + SHA-256 for WASM/native |
| Pinned installer ref | Signed tag or commit, printed on install |
| Verified viewer tarball | SHA-256 published with the release; verify before `npx` |
| Frozen CI actions | Commit SHA pins, least-privilege permissions |
| Advisory review | Weekly job for runtime deps; separate track for `homepage` |

## 9. Preserved functionality

| Capability | Preserved by |
|---|---|
| Structural analysis | Offline mode; deterministic scripts unchanged |
| Relationship extraction | Tree-sitter/import map unchanged |
| Graph generation | Same schema; sanitised paths |
| Business-domain extraction | `/understand-domain` with consent; no new destination |
| Impact analysis | `/understand-diff`, MCP `understand_diff` unchanged |
| Interactive dashboard | Same UI; hardened transport |
| OpenCode/Claude/Devin integration | Same skills; consent gate added; tool grants reduced |
| All supported languages | Unchanged parsers |
| Manual/incremental updates | Unchanged; auto-update becomes opt-in |
| Authorized AI models | Supported; local models explicitly supported |

No capability requires source egress to function except semantic summarisation, which is the point of the consent gate.

## 10. Residual risk

- Prompt injection remains probabilistic even with reduced tools and untrusted-data clauses. The container/network profile is the real containment.
- Third-party agent runtimes may ignore permission settings or add telemetry of their own; they must be configured and audited separately.
- A compromised upstream release before digest verification is deployed can still be executed by users who bypass or disable verification.
- The graph is inherently sensitive architecture metadata; committing it to a public repository is a policy decision that technology cannot undo.
- WASM/native parser memory-safety issues are not addressed by this architecture; fuzzing and upstream tracking are required.
