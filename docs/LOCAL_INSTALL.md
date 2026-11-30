# Local Installation Guide

This fork is meant to run from a local checkout. It does **not** need GitHub
Actions, a marketplace, or a release download. There is no standalone binary:
the product is a Node.js plugin plus a local viewer, so the installable units
are the skills and the `understand-anything` launcher.

Everything below works offline after dependencies are installed once.

## TL;DR

From this checkout:

```bash
# 1. Install/build/link for your agent (default: opencode)
bash install-local.sh --platform opencode

# 2. Restart your agent, then in a project:
/understand

# 3. Open an existing graph in the local viewer:
understand-anything /path/to/project
```

If `~/.local/bin` is not on your `PATH`, run the launcher by absolute path or
add that directory to `PATH`.

## Requirements

| Requirement | Why |
|---|---|
| Node.js >= 22 | Runtime for the CLI, parser and viewer |
| pnpm >= 10 (or `corepack`) | Workspace install and builds |
| Python 3 | Incremental merge helpers (`merge-batch-graphs.py`) |
| A C/C++ toolchain (`make`, `g++`, `python3`) | Native tree-sitter prebuilds, if the prebuilt binary is unavailable |
| macOS/Linux (or WSL/Git Bash) | `install-local.sh` is Bash |

The script never clones or downloads the tool. It only runs
`pnpm install --frozen-lockfile` when `node_modules` is missing (dependencies
still come from the npm registry), then builds locally.

## Option A — install from this checkout (recommended)

```bash
cd /path/to/Understand-Anything
bash install-local.sh --platform opencode
```

What it does:

1. Verifies Node.js and pnpm (falls back to `corepack pnpm`).
2. Optionally installs dependencies if `node_modules` is absent.
3. Builds `@understand-anything/core`, `@understand-anything/skill` and the
   standalone viewer.
4. Symlinks the skills into your agent's skills directory.
5. Symlinks the plugin root at `~/.understand-anything-plugin`.
6. Writes the `understand-anything` launcher into `~/.local/bin`.

Supported `--platform` values: `gemini`, `codex`, `opencode`, `pi`, `openclaw`,
`antigravity`, `vibe`, `vscode`, `hermes`, `cline`, `kimi`, `trae`, `nanobot`,
`kiro`, `devin`, `custom`.

Use `--target` for a non-standard skills directory:

```bash
bash install-local.sh --target "$HOME/.config/opencode/skills"
```

Useful flags:

| Flag | Meaning |
|---|---|
| `--no-build` | Reuse existing `packages/*/dist` |
| `--yes` | Non-interactive dependency install |
| `--uninstall` | Remove links and launcher, keep the checkout |
| `--help` | Show all options |

Environment overrides: `UA_PLUGIN_LINK` (default `~/.understand-anything-plugin`),
`UA_BIN_DIR` (default `~/.local/bin`), `UA_YES=1`.

## Option B — self-extracting installer

Build the artifacts once:

```bash
bash scripts/package-local.sh
```

This writes:

- `dist/understand-anything-local-<version>.tgz`
- `dist/understand-anything-installer-<version>.run`

Run the self-extracting installer:

```bash
./dist/understand-anything-installer-2.9.8.run --platform opencode
```

It extracts a persistent copy to `~/.understand-anything/local/understand-anything`
(override with `UA_INSTALL_ROOT`) and runs the same installer. On first use it
will run a frozen dependency install if `node_modules` is absent.

## Option C — portable tarball

```bash
mkdir -p ~/tools
tar -xzf dist/understand-anything-local-2.9.8.tgz -C ~/tools
~/tools/understand-anything/install-local.sh --platform opencode
```

## After installation

1. **Restart your agent** (opencode, Claude Code, Devin, …) so it discovers the
   symlinked skills.
2. In the target project, run `/understand`.
   - First run asks for **machine-local consent** before sending source to the
     configured model provider.
   - `--offline` runs scan + fingerprints only, with no model or external API
     call.
3. View the graph:

   ```bash
   understand-anything /path/to/project
   # or with an explicit port
   understand-anything /path/to/project --port 5173 --no-open
   ```

4. Optional MCP server for agents that support it:

   ```bash
   node ~/.understand-anything-plugin/packages/mcp/bin/understand-anything-mcp.mjs \
     --project /path/to/project
   ```

   Register that command in your MCP client configuration. The server only
   accepts projects inside the root given at startup (or `DEVIN_PROJECT_DIR` /
   the current directory).

## Verification

```bash
# Launcher exists and the viewer starts
understand-anything --help

# Core and skill builds exist
test -f understand-anything-plugin/packages/core/dist/index.js
test -f understand-anything-plugin/packages/viewer/dist/index.html

# Local test suite (optional but recommended)
corepack pnpm test
```

## Uninstall

```bash
bash install-local.sh --platform opencode --uninstall
```

If you installed with `--target`, pass the same target:

```bash
bash install-local.sh --target "$HOME/.config/opencode/skills" --uninstall
```

This removes only symlinks that point into this checkout and the launcher. The
checkout itself is kept.

## Security notes

- The viewer binds to `127.0.0.1`, requires an HttpOnly session cookie, and
  serves only graph-listed files with canonical path containment.
- Credential files (`.env`, keys, tokens) are excluded by default.
- `/understand` is the only path that can send source to a model provider, and
  it requires explicit consent. Use `--offline` for a no-egress pass.
- The committed `.ua/` graph is architecture metadata; keep it private.
- This fork has no `.github/` CI. Run `pnpm test`, `pnpm lint` and
  `pnpm security:check` locally before using a new revision.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `pnpm: command not found` | `corepack enable pnpm` or install pnpm 10 |
| Native module build errors | Install `python3`, `make`, `g++`; rerun `pnpm install --frozen-lockfile` |
| `viewer build missing` | Run without `--no-build`, or `pnpm --filter understand-anything-viewer build` |
| Skills not discovered | Check the target directory for your agent version; use `--target` |
| Port already in use | `understand-anything --port 0` (OS-assigned) or another port |
| Need to remove everything | `install-local.sh --uninstall`, then delete the checkout/extracted copy |
