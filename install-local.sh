#!/usr/bin/env bash
# Local installer for Understand Anything — no git clone, no GitHub access.
#
# Usage:
#   ./install-local.sh [--platform <id>] [--target <dir>] [--no-build]
#                      [--uninstall] [--yes] [--help]
#
# Defaults: --platform opencode, skills linked into ~/.agents/skills,
#           plugin root symlinked at ~/.understand-anything-plugin,
#           launcher at ~/.local/bin/understand-anything.
#
# Environment overrides:
#   UA_PLUGIN_LINK   plugin-root symlink (default ~/.understand-anything-plugin)
#   UA_BIN_DIR       launcher directory (default ~/.local/bin)
#   UA_YES=1         non-interactive: accept dependency install
set -euo pipefail

REPO_ROOT="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_DIR="$REPO_ROOT/understand-anything-plugin"
PLUGIN_LINK="${UA_PLUGIN_LINK:-$HOME/.understand-anything-plugin}"
BIN_DIR="${UA_BIN_DIR:-$HOME/.local/bin}"
LAUNCHER="$BIN_DIR/understand-anything"
ASSUME_YES="${UA_YES:-0}"

PLATFORM="opencode"
TARGET=""
STYLE=""
DO_BUILD=1
UNINSTALL=0

usage() {
  cat <<'USAGE'
Understand Anything — local installer

Usage:
  ./install-local.sh [options]

Options:
  --platform <id>   Target platform (default: opencode).
                    gemini|codex|opencode|pi|openclaw|antigravity|vibe|vscode|
                    hermes|cline|kimi|trae|nanobot|kiro|devin|custom
  --target <dir>    Override the skills directory (implies --platform custom)
  --no-build        Skip building core/skill/viewer (use existing dist/)
  --uninstall       Remove links and the launcher (keeps this checkout)
  --yes             Non-interactive; accept dependency installation
  --help            Show this help

Environment:
  UA_PLUGIN_LINK    Plugin-root symlink (default ~/.understand-anything-plugin)
  UA_BIN_DIR        Launcher directory (default ~/.local/bin)
  UA_YES=1          Same as --yes
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --platform) PLATFORM="${2:?--platform requires a value}"; shift 2 ;;
    --target) TARGET="${2:?--target requires a directory}"; PLATFORM="custom"; shift 2 ;;
    --no-build) DO_BUILD=0; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    --yes) ASSUME_YES=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; usage >&2; exit 1 ;;
  esac
done

platform_row() {
  local id="$1"
  case "$id" in
    gemini|codex|opencode|pi|devin) printf '%s|%s|per-skill\n' "$id" "$HOME/.agents/skills" ;;
    openclaw) printf '%s|%s|folder\n' "$id" "$HOME/.openclaw/skills" ;;
    antigravity) printf '%s|%s|folder\n' "$id" "$HOME/.gemini/antigravity/skills" ;;
    vibe) printf '%s|%s|per-skill\n' "$id" "$HOME/.vibe/skills" ;;
    vscode) printf '%s|%s|per-skill\n' "$id" "$HOME/.copilot/skills" ;;
    hermes) printf '%s|%s|folder\n' "$id" "$HOME/.hermes/skills" ;;
    cline) printf '%s|%s|folder\n' "$id" "$HOME/.cline/skills" ;;
    kimi) printf '%s|%s|folder\n' "$id" "$HOME/.kimi-code/skills" ;;
    trae) printf '%s|%s|per-skill\n' "$id" "$HOME/.trae/skills" ;;
    nanobot) printf '%s|%s|per-skill\n' "$id" "$HOME/.nanobot/workspace/skills" ;;
    kiro) printf '%s|%s|per-skill\n' "$id" "$HOME/.kiro/skills" ;;
    custom) printf '%s|%s|per-skill\n' "$id" "${TARGET:-}" ;;
    *) printf 'Unknown platform: %s\n' "$id" >&2; exit 1 ;;
  esac
}

row="$(platform_row "$PLATFORM")"
TARGET="${TARGET:-$(printf '%s\n' "$row" | cut -d'|' -f2)}"
STYLE="$(printf '%s\n' "$row" | cut -d'|' -f3)"
if [[ -z "$TARGET" ]]; then
  printf 'Error: no target directory for platform %s\n' "$PLATFORM" >&2
  exit 1
fi

link_safe() {
  local source="$1" dest="$2"
  if [[ -e "$dest" && ! -L "$dest" ]]; then
    printf 'Error: %s exists and is not a symlink; refusing to overwrite.\n' "$dest" >&2
    exit 1
  fi
  ln -sfn "$source" "$dest"
  printf '  ✓ %s → %s\n' "$dest" "$source"
}

unlink_ours() {
  local dest="$1" marker="$2"
  [[ -L "$dest" ]] || return 0
  local resolved
  resolved="$(readlink "$dest" 2>/dev/null || true)"
  if [[ "$resolved" == *"$marker"* ]]; then
    rm -f "$dest"
    printf '  ✓ removed %s\n' "$dest"
  fi
}

uninstall() {
  printf -- '→ Removing local installation for %s\n' "$PLATFORM"
  if [[ "$STYLE" == "folder" ]]; then
    unlink_ours "$TARGET/understand-anything" "/understand-anything-plugin/skills"
  else
    shopt -s nullglob
    for skill_dir in "$PLUGIN_DIR"/skills/*/; do
      [[ -d "$skill_dir" ]] || continue
      unlink_ours "$TARGET/$(basename "$skill_dir")" "/understand-anything-plugin/skills/"
    done
    shopt -u nullglob
  fi
  if [[ -f "$LAUNCHER" ]] && grep -q "packages/viewer/bin/viewer.mjs" "$LAUNCHER" 2>/dev/null; then
    rm -f "$LAUNCHER"
    printf '  ✓ removed %s\n' "$LAUNCHER"
  fi
  unlink_ours "$PLUGIN_LINK" "$REPO_ROOT"
  printf 'Checkout kept at %s\n' "$REPO_ROOT"
}

if [[ "$UNINSTALL" == "1" ]]; then
  uninstall
  exit 0
fi

if [[ ! -f "$PLUGIN_DIR/package.json" ]]; then
  printf 'Error: %s does not look like the Understand Anything checkout.\n' "$REPO_ROOT" >&2
  exit 1
fi

node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || true)"
if [[ -z "$node_major" || "$node_major" -lt 22 ]]; then
  printf 'Error: Node.js >= 22 is required (found %s).\n' "$(node -v 2>/dev/null || echo none)" >&2
  exit 1
fi

PNPM=()
SHIM_DIR=""
if command -v pnpm >/dev/null 2>&1; then
  PNPM=(pnpm)
elif command -v corepack >/dev/null 2>&1; then
  PNPM=(corepack pnpm)
  SHIM_DIR="$(mktemp -d)"
  printf '#!/bin/sh\nexec corepack pnpm "$@"\n' > "$SHIM_DIR/pnpm"
  chmod +x "$SHIM_DIR/pnpm"
  export PATH="$SHIM_DIR:$PATH"
  trap 'rm -rf "$SHIM_DIR"' EXIT
else
  printf 'Error: pnpm >= 10 is required (or enable corepack).\n' >&2
  exit 1
fi

if [[ ! -d "$REPO_ROOT/node_modules" ]]; then
  printf 'Dependencies are not installed in %s.\n' "$REPO_ROOT" >&2
  printf 'Proposed command:\n  cd "%s" && %s install --frozen-lockfile\n' \
    "$REPO_ROOT" "${PNPM[*]}" >&2
  if [[ "$ASSUME_YES" != "1" ]]; then
    printf 'Re-run with --yes to install them automatically.\n' >&2
    exit 1
  fi
  ( cd "$REPO_ROOT" && "${PNPM[@]}" install --frozen-lockfile )
fi

if [[ "$DO_BUILD" == "1" ]]; then
  printf -- '→ Building core, skill and viewer\n'
  ( cd "$REPO_ROOT" && "${PNPM[@]}" --filter @understand-anything/core build )
  ( cd "$REPO_ROOT" && "${PNPM[@]}" --filter @understand-anything/skill build )
  ( cd "$REPO_ROOT" && "${PNPM[@]}" --filter understand-anything-viewer build )
fi

if [[ ! -f "$PLUGIN_DIR/packages/core/dist/index.js" ]]; then
  printf 'Error: core build missing at %s/packages/core/dist/index.js\n' "$PLUGIN_DIR" >&2
  exit 1
fi
if [[ ! -f "$PLUGIN_DIR/packages/viewer/dist/index.html" ]]; then
  printf 'Error: viewer build missing; rerun without --no-build.\n' >&2
  exit 1
fi

mkdir -p "$TARGET"
printf -- '→ Linking skills for %s (%s → %s)\n' "$PLATFORM" "$STYLE" "$TARGET"
if [[ "$STYLE" == "folder" ]]; then
  link_safe "$PLUGIN_DIR/skills" "$TARGET/understand-anything"
else
  shopt -s nullglob
  for skill_dir in "$PLUGIN_DIR"/skills/*/; do
    [[ -d "$skill_dir" ]] || continue
    link_safe "$skill_dir" "$TARGET/$(basename "$skill_dir")"
  done
  shopt -u nullglob
fi

printf -- '→ Linking plugin root\n'
link_safe "$PLUGIN_DIR" "$PLUGIN_LINK"

printf -- '→ Installing launcher\n'
mkdir -p "$BIN_DIR"
cat > "$LAUNCHER" <<LAUNCHER_EOF
#!/usr/bin/env bash
set -euo pipefail
exec node "$PLUGIN_LINK/packages/viewer/bin/viewer.mjs" "\$@"
LAUNCHER_EOF
chmod +x "$LAUNCHER"
printf '  ✓ %s\n' "$LAUNCHER"

cat <<EOF

✓ Installed Understand Anything locally.

  Platform:      $PLATFORM
  Skills:        $TARGET
  Plugin root:   $PLUGIN_LINK
  Launcher:      $LAUNCHER

Next steps:
  1. Restart your agent so it picks up the skills.
  2. In a project, run:  /understand
     - first run asks for machine-local consent before LLM egress
     - use /understand --offline for a no-egress structural pass
  3. View an existing graph:  understand-anything /path/to/project
  4. Optional MCP server:     node "$PLUGIN_LINK/packages/mcp/bin/understand-anything-mcp.mjs"

Uninstall:  "$REPO_ROOT/install-local.sh" --uninstall --platform "$PLATFORM"$([[ "$PLATFORM" == "custom" ]] && printf ' --target "%s"' "$TARGET")
EOF
