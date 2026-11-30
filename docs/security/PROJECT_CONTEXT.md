# Project Context — Understand Anything

- **Repository:** the Understand Anything checkout at the repository root (local path intentionally omitted from this document).
- **Audited commit:** `b79a890cdbb5a82126fba1c9f809f08e3f3e5e6f` (`feat(openspec): add new skills for proposing, syncing, and updating changes`, 2026-11-29 13:32:03 -0300)
- **Working tree at audit start:** clean (`git status --porcelain` empty)
- **Audit mode:** static only. No project code was executed, no dependency was installed, no test was run, no network-facing service was started.
- **Distribution model:** open source (MIT), installed as a Claude Code / Devin plugin, via `install.sh`/`install.ps1`, or consumed as a standalone viewer tarball. There is no hosted backend.

## 1. What the product does

Understand Anything builds an interactive knowledge graph of a codebase. A three-part system:

1. **Deterministic analyzers** (Node/Python scripts + tree-sitter WASM) enumerate files, extract structure, fingerprints, imports and merge batch results. They run locally and need no network.
2. **LLM agents** read the extracted structures (and, for some stages, source excerpts) and produce semantic summaries, layers, a guided tour and per-file lessons. The model calls are made by the *host agent runtime* (Claude Code, Devin, Codex, OpenCode, …), not by repository code.
3. **Read-only viewers** serve the resulting JSON graph to a React dashboard bound to `127.0.0.1`, either through a Vite dev server or a self-contained Node HTTP server.

Data is stored in the analyzed project at `.ua/` (or the legacy `.understand-anything/` when it already exists) and is documented as committable so teammates can skip the pipeline.

## 2. Repository layout

| Path | Responsibility | Runtime? |
|---|---|---|
| `understand-anything-plugin/packages/core` | Shared engine: types, schema (zod), persistence, ignore filter, fingerprints, staleness (Git), tree-sitter plugin, language configs/frameworks, extractors, parsers, search, Figma parser/API client | Yes (Node) |
| `understand-anything-plugin/packages/dashboard` | React 19 + React Flow + Zustand + Tailwind v4 UI; Vite dev server middleware that serves graph JSON and source previews | Yes (browser + dev server) |
| `understand-anything-plugin/packages/mcp` | Stdio MCP server exposing `understand_status/search/explain/diff/onboard/dashboard` | Yes (Node) |
| `understand-anything-plugin/packages/viewer` | Zero-dependency Node HTTP server that serves a prebuilt dashboard and the graph; packed into a release tarball | Yes (Node) |
| `understand-anything-plugin/packages/tree-sitter-{dart,swift}-wasm` | Vendored WASM grammars (binary files) | Yes (parser input) |
| `understand-anything-plugin/skills/*` | Slash-command skills: `understand`, `understand-dashboard`, `understand-chat`, `understand-diff`, `understand-explain`, `understand-onboard`, `understand-domain`, `understand-figma`, `understand-knowledge`, plus bundled `.mjs`/`.py` helpers | Prompt + local scripts |
| `understand-anything-plugin/agents/*` | Subagent definitions (scanner, file analyzer, architecture, tour, lessons, reviewers, design/domain) | Prompt only |
| `understand-anything-plugin/hooks/*` | Claude Code/Devin `PostToolUse` and `SessionStart` hooks that can trigger incremental analysis | Yes (Node) |
| `understand-anything-plugin/src` | TypeScript helpers used by the MCP/CLI surfaces (`context-builder`, `diff-analyzer`, `explain-builder`, `onboard-builder`) | Yes (Node) |
| `homepage/` | Astro marketing site deployed to GitHub Pages | Separate build; **not** part of the tool runtime |
| `tests/` | Vitest/Python tests for skills, hooks, viewer, benchmarks | Dev only |
| `scripts/` | Benchmark and fake-graph generators | Dev only |
| `install.sh`, `install.ps1` | Installer/updater that clones the repo and symlinks skills into agent directories | Yes (shell/PowerShell) |
| `openspec/` | Planning artifacts for this hardening change | Docs |

Workspace definitions: root `pnpm-workspace.yaml` includes `understand-anything-plugin/packages/*`, `understand-anything-plugin`, and `homepage`.

## 3. Entry points

| Entry point | Trigger | Trust boundary crossed |
|---|---|---|
| `/understand` skill | User invokes slash command in an AI agent | Agent reads project files and sends content to the model provider |
| Auto-update hook | `PostToolUse` on Bash/exec commands matching `git commit\|merge\|cherry-pick\|rebase`; `SessionStart` staleness check | Unattended agent run + model egress |
| `skills/understand-dashboard` | User invokes dashboard skill | Starts a local HTTP server; may download and execute a release tarball |
| `packages/viewer/bin/viewer.mjs` | `npx <tarball>` or `pnpm --filter understand-anything-viewer` | Serves local graph/source previews |
| `packages/dashboard` Vite server | `pnpm dev:dashboard` or dashboard skill fallback | Serves graph/source previews; Vite dev endpoints |
| `packages/mcp/bin/understand-anything-mcp.mjs` | MCP client launch (stdio) | Exposes graph queries and launches viewer |
| `install.sh` / `install.ps1` | User runs installer | Clones upstream code and writes symlinks under `$HOME` |
| `skills/understand-figma` | User invokes Figma skill | Sends a Figma token + requests to `api.figma.com` |

## 4. Execution flows

### 4.1 Full analysis (`/understand`)

```
Phase 0  pre-flight: resolve PROJECT_ROOT/UA_DIR, build core if missing (may run pnpm install), read meta
Phase 1  project-scanner agent -> scan-project.mjs (git ls-files | walk) -> scan-result.json
Phase 1.5 compute-batches.mjs (semantic clustering) -> batches.json
Phase 2  up to 5 file-analyzer agents concurrently:
           extract-structure.mjs (tree-sitter WASM) -> batch-<i>.json
           agent reads source/config/docs for summaries
         merge-batch-graphs.py + validate-incremental-symbols.mjs -> assembled-graph.json
Phase 3  assemble-reviewer agent (review only)
Phase 4  architecture-analyzer agent -> layers.json; container-namer agent
Phase 5  tour-builder agent -> tour.json -> normalize-tour.mjs;
         code-lesson-writer agents -> code-lessons.*.json
Phase 6  inline validator (writes a .cjs into .ua/tmp and runs it) or graph-reviewer agent
Phase 7  write knowledge-graph.json, build-fingerprints.mjs, meta.json, trash cleanup
         then auto-invoke /understand-dashboard
```

### 4.2 Incremental update

`prepare-incremental.mjs` diffs the previous analyzed commit against HEAD using argument arrays and `--end-of-options`, re-scans, compares fingerprints and writes a plan (`SKIP`/`PARTIAL_UPDATE`/`ARCHITECTURE_UPDATE`/`FULL_UPDATE`). The plan drives targeted re-analysis, merge, optional architecture/tour regeneration, then `finalize-incremental.mjs` atomically writes the graph, fingerprints and meta.

### 4.3 Dashboard / viewer read path

```
browser -> /?token=<token>
        -> GET /knowledge-graph.json?token=...      (JSON, node filePaths relativised)
        -> GET /meta.json, /config.json, /diff-overlay.json, /code-lessons.json
        -> GET /staleness.json?token=...            (runs local git commands)
        -> GET /file-content.json?token=...&path=... (allowlist from graph nodes, 1 MB cap)
```

### 4.4 MCP path

```
MCP client --stdio JSON-RPC--> understand_status/search/explain/diff/onboard
                               -> loadGraph(root) -> in-process search/format
                            --> understand_dashboard -> spawn(viewer, [root, --port, 0, --no-open])
                                                     -> parse "Dashboard URL: ..." from stdout
```

## 5. Data flows and where data can go

| Data | Producer | Local sinks | Possible external sink |
|---|---|---|---|
| File inventory, sizes, categories, import map | `scan-project.mjs`, `extract-import-map.mjs` | `.ua/intermediate/scan-result.json` | Model context (scanner agent) |
| File structure (functions, classes, imports) | `extract-structure.mjs` (WASM) | `.ua/intermediate/*.json` | Model context |
| Source excerpts / full files | file-analyzer, reviewer, lesson, domain and design agents via `Read`/`Grep` | — | **Model provider chosen by the host agent** |
| Graph summaries, layers, tour, lessons | Agents | `.ua/knowledge-graph.json`, `code-lessons.json` | Model provider (generation), teammate clones (if committed) |
| Absolute host paths | Agent output (possible) | graph JSON (currently unsanitised on the primary save path) | Committed repository, dashboard (sanitised at serve time) |
| Figma document, styles, thumbnails | `FigmaApiSource` | graph JSON | `https://api.figma.com` (explicit, token in header) |
| Viewer tarball | GitHub release asset | npx cache | `github.com` (explicit, unverified integrity) |
| Benchmark JSON schema | `scripts/lib/large-repo-benchmark.mjs` | memory | `raw.githubusercontent.com` (dev script only) |
| Marketing assets (YouTube, trendshift) | `homepage/` | static site | Third-party origins (marketing site only) |

**No repository code opens a socket during analysis.** The only `fetch` in shipped runtime code is the Figma client. Therefore the dominant source-code egress is the model provider, mediated by agent prompts and permissions.

## 6. Trust boundaries

| # | Boundary | What crosses it | Current control |
|---|---|---|---|
| TB1 | Analyzed repository → scanner/parsers | File names, bytes | ignore rules; symlink skip in `scan-project.mjs`; **no secret deny-list** |
| TB2 | Analyzed repository → LLM agent | Source, README, manifests, config | Prompt wording for scanner/tour only; **no consent gate; no uniform untrusted-data clause** |
| TB3 | Agent runtime → model provider | Prompt content | Host-agent configuration; **no product-level visibility or opt-in** |
| TB4 | Repository config → product behaviour | `.ua/config.json`, `meta.json`, `.understandignore` | None for `autoUpdate`; commit hash validated in freshness paths, **not in legacy `getChangedFiles`** |
| TB5 | Local HTTP server → browser | Graph, lessons, source preview | Loopback binding + per-process token; **query-string transport; symlink/TOCTOU gap** |
| TB6 | MCP client → filesystem | `projectPath` | **None: any path accepted** |
| TB7 | Upstream GitHub → installer/viewer | Executable code/tarball | HTTPS + version tag; **no digest/signature, mutable branch for installer** |
| TB8 | Dependency ecosystem → build/runtime | Package code, WASM, native binaries | Lockfile, allow-listed build scripts; **no SBOM/provenance, tag-pinned CI actions** |
| TB9 | Analyzed repository → OS via agent shell | Commands, writes | Agent tool permissions granted by host; **broad in generated Kiro config** |

## 7. Critical components

- `packages/core/src/ignore-filter.ts` — decides what is readable/scannable (security-relevant default).
- `skills/understand/scan-project.mjs` — reads every candidate file; symlink-aware.
- `agents/file-analyzer.md` + `extract-structure.mjs` — the main source-reading stage.
- `hooks/post-tool-use-auto-update.mjs` — turns a commit into an unattended LLM run.
- `packages/core/src/persistence/index.ts` — the only sanitiser, currently bypassed by the pipeline.
- `packages/dashboard/vite.config.ts`, `packages/viewer/bin/viewer.mjs` — local data/source exposure.
- `packages/mcp/bin/understand-anything-mcp.mjs` — cross-project read surface.
- `install.sh` / `install.ps1` and `skills/understand-dashboard/SKILL.md` — code acquisition.

## 8. Optional or removable components

| Component | Needed for core function? | Security relevance |
|---|---|---|
| `homepage/` (Astro) | No | Adds Astro dependency/telemetry surface; build-only |
| `understand-figma` | No | Only component with a fixed external API and secret (`FIGMA_TOKEN`) |
| `understand-knowledge` | No | Reads arbitrary wiki content and sends it to the model |
| `understand-domain` | No | Extra model passes; no new egress destination |
| MCP server | No | Adds a cross-project read surface |
| Standalone viewer | No | Simplifies distribution but adds a download-and-run path |
| Benchmark scripts | No | One dev-only network fetch |
| `packages/tree-sitter-*-wasm` | Yes for Dart/Swift | Binary provenance risk |

Removing the homepage and the Figma/benchmark paths would shrink the surface without affecting the analyzer, dashboard, MCP or agent integration.

## 9. Current security-relevant defaults (observed)

- Servers bind `127.0.0.1`; the viewer binds explicitly, Vite is configured with `host: "127.0.0.1"`.
- Data endpoints require `?token=`; static assets do not.
- Source preview is allow-listed from graph `filePath` values, 1 MB cap, binary rejected.
- Graph JSON is sanitised **at serve time** (absolute paths relativised).
- Scan skips symlinks and binary directories; ignores build outputs and lockfiles.
- `.env` and key material are **not** in the default ignore list.
- Auto-update is enabled by `autoUpdate: true` in the analyzed project's `.ua/config.json` and then runs without confirmation.
- `SECURITY.md` describes the product as "local-only" and "does not phone home", while `/understand` necessarily sends source to the configured model provider.

## 10. Audit limitations

- No dynamic testing, fuzzing, or execution of the tool or its tests, per the engagement rules.
- Dependency advisories were checked only for Astro via public GitHub Advisory data; no full SCA run and no transitive CVE sweep.
- The repository history has 919 commits; only targeted history queries (sensitive files, binary additions, secret patterns) were performed.
- Third-party agent runtimes (Claude Code, Devin, Codex, OpenCode, Kiro, Cline, …) were not audited; their permission models determine the real blast radius of prompt injection.
- Git issues #20, #432 and #656 were read from the public tracker and re-verified against this commit; issue text is treated as a lead, not evidence.
- The vendored WASM binaries were not disassembled; their behaviour is assumed to be the upstream grammar.
- No conclusion about the absence of backdoors can be drawn from a static review alone.
