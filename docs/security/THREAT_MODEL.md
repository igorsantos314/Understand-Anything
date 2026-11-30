# Threat Model — Understand Anything

- **Method:** STRIDE + Zero Trust, asset-centric, with AI-agent-specific threats (OWASP LLM Top 10: LLM01 prompt injection, LLM02 insecure output handling, LLM06 excessive agency, LLM08 vector/embedding weaknesses not applicable).
- **Baseline:** commit `b79a890`. See `PROJECT_CONTEXT.md` for architecture and `SECURITY_AUDIT.md` for evidence.
- **Assumption:** the analyzed repository is untrusted. This includes its source, README, manifests, `.understandignore`, and any committed `.ua/` content. The host agent runtime is trusted only to the extent the user configured it; the model is not trusted to resist injected instructions.

## 1. Protected assets

| ID | Asset | Why it matters | Where it lives |
|---|---|---|---|
| A1 | Analyzed source code and business logic | Core IP; the reason the tool exists | Analyzed project |
| A2 | Architecture knowledge derived from A1 (graph summaries, layers, tour, lessons) | Reveals design and intent even without source | `.ua/knowledge-graph.json`, `code-lessons.json` |
| A3 | Secrets inside the analyzed project (`.env`, keys, tokens, cloud config) | Direct credential compromise | Analyzed project files |
| A4 | Developer host identity and layout (username, home path, sibling projects) | Reconnaissance, targeted phishing | Graph paths, logs, server responses |
| A5 | Model provider credentials / billing | Cost abuse, account compromise | Host agent configuration |
| A6 | Local HTTP access token | Read access to A1/A2 previews while the server runs | Terminal scrollback, browser URL, agent transcript |
| A7 | Tool integrity (installed code, dependencies, viewer tarball) | Code execution with user privileges | `~/.understand-anything`, npx cache, node_modules |
| A8 | Developer workstation (shell, files, network) | Full compromise if an agent is hijacked | Host OS |

## 2. Threat agents

| ID | Agent | Capability | Motivation |
|---|---|---|---|
| T1 | Malicious/compromised repository author | Controls all files in the analyzed repo, including config, docs, source comments and committed `.ua/` | Exfiltrate the analyzing developer's data, pivot into their machine, poison the graph |
| T2 | Compromised upstream maintainer / release pipeline | Controls `main`, release assets, npm packages | Supply-chain code execution |
| T3 | Compromised dependency or typosquat | Runs at install/build or in-process | Credential/token theft, backdoor |
| T4 | Malicious local web page / DNS rebinding attacker | Can make a browser issue requests to `127.0.0.1` | Read graph/source via the local server |
| T5 | Network eavesdropper / shared-host user | Same machine or LAN | Read served data or tokens |
| T6 | Prompt-injection content inside A1 | Text that the model treats as instructions | Make the agent run commands, read other files, or send data out |
| T7 | Curious/negligent insider who commits `.ua/` | Legitimate access to the repo | Accidental IP disclosure in a public or wide-audience repo |

## 3. Attack surface

1. **Agent prompt surface** — every file the agents read becomes model input: source, README, manifests, configs, docs, `.understandignore`.
2. **Repository-controlled configuration** — `.ua/config.json` (`autoUpdate`), `.ua/meta.json` (`gitCommitHash`), `.uatmp` scripts, `.understandignore` negation rules, committed graph JSON.
3. **Local HTTP** — dashboard dev server (Vite middleware plus Vite's own endpoints), standalone viewer, `staleness.json` (runs Git), `file-content.json` (reads files).
4. **MCP stdio** — `projectPath` parameter, dashboard spawn.
5. **Subprocess surface** — `git` (diff, ls-files, rev-parse), `python` merge scripts, `node` helpers, `pnpm` install/build, browser opener, `npx` tarball.
6. **Filesystem surface** — project tree, `.ua` data dir, `$HOME/.understand-anything`, agent skill directories, npx cache, shared `/tmp` via `os.tmpdir()` for the defaults-only filter path.
7. **Acquisition surface** — `curl | bash` installer, `git clone` of `main`, `git pull --ff-only` update, GitHub release tarball via `npx`, npm/pnpm dependencies, vendored WASM.
8. **Browser rendering surface** — graph-controlled text, markdown from the repo, code lessons, image URLs, links.

## 4. Trust boundaries (Zero Trust view)

- **Never trust the analyzed repo** to decide what may be read, what may be sent, or what code may run.
- **Never trust the model** to obey instructions embedded in analyzed content.
- **Never trust the viewer's own validation alone**; enforce OS-level read-only mounts and network egress policy where possible.
- **Never trust a mutable upstream ref** for executable code.
- **Treat every local HTTP request as hostile**, including requests from `localhost` pages and rebinding domains.
- **Treat the access token as a secret**, not a URL decoration.

## 5. STRIDE analysis

| STRIDE | Threat | Affected assets | Existing control | Gap |
|---|---|---|---|---|
| **S**poofing | DNS rebinding to reach the loopback dashboard; forged `Host`/`Origin` | A1, A2, A6 | Loopback bind; token required for data | No Host/Origin validation; token in URL |
| **S**poofing | Malicious MCP client impersonating an authorized project | A1, A2 | None | `projectPath` accepted from client |
| **T**ampering | Contributor commits `.ua/config.json` enabling egress; commits a graph with symlink paths | A2, A7, A8 | Graph schema validation; path normalisation at serve | Repo config controls `autoUpdate`; on-disk graph not sanitised on primary path |
| **T**ampering | Prompt injection makes an agent write a malicious graph or overlay | A2 | Deterministic merge/validation | Agents have write access to data dir; semantic content is model-authored |
| **R**epudiation | No record of what was sent to which provider | A1, A5 | None | No egress journal |
| **I**nformation disclosure | Source/config sent to model without consent | A1, A3 | None | No consent gate; secret files in scope |
| **I**nformation disclosure | Absolute paths in committed graph | A4, A2 | Serve-time sanitisation | Save-time sanitisation bypassed |
| **I**nformation disclosure | Symlink/TOCTOU escape in `file-content.json` | A1, A3, A4 | Path normalisation + graph allowlist | `statSync` follows links; no realpath containment |
| **I**nformation disclosure | Token leaked via URL, transcript, or referrer | A6, A1 | Token required | Query transport; MCP returns raw token; no rotation |
| **I**nformation disclosure | Remote images in untrusted markdown beacon the user | A4, A6 | None | `img` rendered; no CSP |
| **D**enial of service | Huge graph/lesson file or deep markdown freezes the UI; `staleness.json` per request runs Git | Availability | 1 MB preview cap; schema validation | No body size cap on JSON endpoints; no rate limit (local) |
| **D**enial of service | Agent loop/cost blowup from repeated auto-update | A5 | Commit-diff gate | Hook fires on any matching command string |
| **E**levation of privilege | Prompt injection drives shell/write tools | A1, A7, A8 | Agent permission model of host | Product grants broad tools; no untrusted-data clause in content agents |
| **E**levation of privilege | Install/update executes mutable upstream code; unverified tarball | A7, A8 | HTTPS; version tag | No pin/digest/signature; `pnpm install` fallback |
| **E**levation of privilege | Git option injection via project-controlled `gitCommitHash` | A7, A8 | New freshness path validates refs | Legacy `getChangedFiles`/`isStale` do not |

## 6. Required scenarios

Each scenario is analysed with preconditions, impact and residual risk.

### S1 — A legitimate dependency is compromised

- **Preconditions:** a dependency (or its transitive tree) is taken over; the lockfile resolves to it, or a version range resolves a new malicious patch.
- **Path:** install/build script or in-process code; tree-sitter WASM is parsed in-process.
- **Impact:** code execution as the developer; theft of A1–A6; silent exfiltration.
- **Controls present:** lockfile, `onlyBuiltDependencies`/`allowBuilds` allow-list, no postinstall in workspace packages.
- **Residual:** **High**. No SBOM/provenance, CI installs are not frozen, and the WASM bundles are trusted binaries. See SEC-013, SEC-017.

### S2 — An update introduces malicious code

- **Preconditions:** upstream `main` or a release asset is compromised.
- **Path:** `install.sh --update` (`git pull --ff-only`), installer clone of `main`, `npx` viewer tarball.
- **Impact:** full workstation compromise on next run.
- **Controls present:** HTTPS, version-pinned tarball URL; local review is possible but not enforced.
- **Residual:** **High**. No signature/digest verification and no pinned revision. See SEC-010.

### S3 — A contributor inserts a backdoor

- **Preconditions:** attacker can open a PR or commit to the analyzed repo (or to this tool's repo).
- **Path:** obfuscated build config (the real-world case in issue #432), malicious dependency, or instructions planted in docs that the model reads.
- **Impact:** arbitrary code execution on reviewers/CI; IP theft.
- **Controls present:** human review; no automated obfuscation detection.
- **Residual:** **Medium**. Static review by a human remains the only control. The current tree contains no obfuscated payload (the #432 payload was never merged; `homepage/astro.config.mjs` is 9 lines and clean).

### S4 — An analyzed file contains prompt injection

- **Preconditions:** attacker controls any file the agent reads (source comment, README, doc, config, fixture).
- **Path:** file-analyzer/reviewer/lesson/domain agents read it; no untrusted-data clause in these prompts; agents have shell/write tools.
- **Impact:** agent obeys injected instructions: reads `~/.ssh`, posts data, alters the graph, runs commands.
- **Controls present:** scanner and tour prompts carry an "untrusted data" clause; subagent boundary clause prevents delegation in some agents.
- **Residual:** **High**. Inconsistent mitigation; detection is probabilistic. See SEC-003, SEC-015.

### S5 — A model suggests a dangerous command

- **Preconditions:** model output proposes `rm -rf`, `curl … | sh`, or a write outside the project.
- **Path:** the host agent may execute it if tools are auto-approved.
- **Impact:** destructive or exfiltrating action.
- **Controls present:** host permission prompts (outside product control); skills mostly use fixed command templates.
- **Residual:** **Medium**. Product cannot enforce; must document hardened host settings.

### S6 — A skill requests source upload

- **Preconditions:** a modified skill/prompt asks the agent to send the repo somewhere.
- **Path:** skill markdown, auto-update prompt, generated agent config.
- **Impact:** bulk exfiltration.
- **Controls present:** no such instruction exists in the audited tree; all outbound URLs enumerated.
- **Residual:** **Medium** (integrity of skill files after update). Pinning + review is the control.

### S7 — The dashboard exposes private information

- **Preconditions:** local attacker/rebinding page, or a leaked token.
- **Path:** `/knowledge-graph.json`, `/code-lessons.json`, `/file-content.json`.
- **Impact:** A1/A2 disclosure.
- **Controls present:** loopback bind, per-process token, graph-derived allowlist, 1 MB cap, absolute paths relativised.
- **Residual:** **Medium**. Token in URL, no Host/Origin check, symlink escape. See SEC-007, SEC-008, SEC-009.

### S8 — A parser processes crafted content

- **Preconditions:** malicious source/config/docs designed to exploit a parser or exhaust memory.
- **Path:** tree-sitter WASM, YAML/JSON/TOML parsers, regex-based parsers, 256 MB Git buffers.
- **Impact:** crash, hang, memory exhaustion; potential memory-safety issue in native/WASM parser.
- **Controls present:** WASM sandbox (no filesystem/network access from the grammar), per-file failure handling, size caps on preview only.
- **Residual:** **Low–Medium**. No fuzzing evidence; no global scan size limits.

### S9 — A component accesses files outside the workspace

- **Preconditions:** path supplied by graph node, `projectPath`, `GRAPH_DIR`, `.ua` content, or `UA_DIR` env.
- **Path:** `file-content.json`, MCP `projectPath`, dashboard `graphFileCandidates` (cwd and `../../..`).
- **Impact:** read arbitrary user-readable files (secrets, other projects).
- **Controls present:** normalisation + graph allowlist in viewer; token.
- **Residual:** **Medium**. Symlinks and MCP scope. See SEC-007, SEC-011.

### S10 — A library transmits information over the network

- **Preconditions:** a dependency contains telemetry or exfiltration not obvious from its purpose.
- **Path:** any imported module, browser bundle, WASM.
- **Impact:** silent A1/A4 leakage.
- **Controls present:** source review of the audited tree; no telemetry in product code; Astro telemetry only in the marketing build.
- **Residual:** **Medium** (third-party code not fully audited). SBOM + egress monitoring required.

### S11 — A symlink points outside the project

- **Preconditions:** repo contains a symlink to `~/.ssh/id_rsa`, `/etc/passwd`, or a sibling project, plus a graph entry for it.
- **Path:** scanner refuses symlinks (good); viewer does not (`statSync`), so a committed graph + link is exploitable.
- **Impact:** secret disclosure through the dashboard.
- **Controls present:** scanner `lstat` skip; graph allowlist.
- **Residual:** **Medium**. See SEC-007.

### S12 — An attacker accesses the generated graphs

- **Preconditions:** graph is committed to a public/wide repo, or local server is reachable.
- **Path:** Git hosting, dashboard, viewer, MCP.
- **Impact:** architecture/IP disclosure without source.
- **Controls present:** none beyond repository permissions; README encourages committing.
- **Residual:** **High** for organisations that do not classify the graph as sensitive. Policy + redaction needed.

### S13 — A dependency executes code during installation

- **Preconditions:** install script in a dependency, or a malicious workspace package.
- **Path:** `pnpm install` in installer/skill fallback/CI.
- **Impact:** code execution before any analysis.
- **Controls present:** pnpm blocks unlisted build scripts (`allowBuilds`/`onlyBuiltDependencies`); lockfile.
- **Residual:** **Medium**. Skills still run `pnpm install` implicitly when `dist` is missing. See SEC-010.

### S14 — An agent makes unauthorized changes to the analyzed project

- **Preconditions:** prompt injection or model error; agent has `write`/`shell`.
- **Path:** file-analyzer writes scripts into `.ua/tmp`; Phase 6 writes `ua-inline-validate.cjs`; agents may write anywhere the host permits.
- **Impact:** source modification, deletion, or planting of files in the analyzed repo.
- **Controls present:** prompts direct writes to `.ua`; `.ua` is the documented output; no technical enforcement.
- **Residual:** **High**. The analyzed project should be mounted read-only except `.ua` at the OS level (see `SECURE_ARCHITECTURE.md`).

## 7. Risk summary

| Risk | Likelihood | Impact | Rating | Findings |
|---|---|---|---|---|
| Unattended source egress via auto-update | Medium | High | **High** | SEC-001, SEC-002 |
| Prompt injection → privileged agent action | Medium | High | **High** | SEC-003, SEC-015 |
| Secret files scanned and sent | Medium | High | **High** | SEC-005 |
| Absolute host paths in committed graph | High | Medium | **High** | SEC-004 |
| Local server data disclosure | Low–Medium | High | **Medium** | SEC-007, SEC-008, SEC-009 |
| Cross-project read via MCP | Low | High | **Medium** | SEC-011 |
| Git option injection | Low | Medium | **Medium** | SEC-006 |
| Supply-chain compromise of install/update | Low | Critical | **Medium** | SEC-010, SEC-013, SEC-017 |
| Graph committed to public repo | Medium | High | **High** (process) | Threat S12 |

Residual risk after the planned remediation is not zero: prompt injection remains probabilistic, and third-party agent runtimes and dependencies remain outside the product's enforcement boundary. OS-level isolation (read-only mount, egress deny) is therefore part of the recommended architecture, not an optional extra.
