#!/usr/bin/env bash
# Build local-only distribution artifacts:
#   dist/understand-anything-local-<version>.tgz
#   dist/understand-anything-installer-<version>.run  (self-extracting)
#
# The payload contains source, skills, agents and built dist/ output. It does
# not contain node_modules or .git; install-local.sh runs a frozen install on
# the target machine when dependencies are missing.
set -euo pipefail

REPO_ROOT="$(cd -P "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(node -p "require('$REPO_ROOT/understand-anything-plugin/package.json').version")"
DIST_DIR="$REPO_ROOT/dist"
STAGE_ROOT="$DIST_DIR/local-package"
STAGE="$STAGE_ROOT/understand-anything"
TARBALL="$DIST_DIR/understand-anything-local-$VERSION.tgz"
RUNNER="$DIST_DIR/understand-anything-installer-$VERSION.run"

if ! command -v pnpm >/dev/null 2>&1 && ! command -v corepack >/dev/null 2>&1; then
  printf 'Error: pnpm or corepack is required.\n' >&2
  exit 1
fi

PNPM=(pnpm)
SHIM_DIR=""
if ! command -v pnpm >/dev/null 2>&1; then
  PNPM=(corepack pnpm)
  SHIM_DIR="$(mktemp -d)"
  printf '#!/bin/sh\nexec corepack pnpm "$@"\n' > "$SHIM_DIR/pnpm"
  chmod +x "$SHIM_DIR/pnpm"
  export PATH="$SHIM_DIR:$PATH"
  trap 'rm -rf "$SHIM_DIR"' EXIT
fi

printf -- '→ Building packages for %s\n' "$VERSION"
( cd "$REPO_ROOT" && "${PNPM[@]}" --filter @understand-anything/core build )
( cd "$REPO_ROOT" && "${PNPM[@]}" --filter @understand-anything/skill build )
( cd "$REPO_ROOT" && "${PNPM[@]}" --filter understand-anything-viewer build )

rm -rf "$STAGE_ROOT"
mkdir -p "$STAGE"
printf -- '→ Staging payload\n'
tar -C "$REPO_ROOT" -cf - \
  --exclude='./.git' \
  --exclude='./node_modules' \
  --exclude='*/node_modules' \
  --exclude='./dist' \
  --exclude='./homepage' \
  --exclude='./benchmark-results' \
  --exclude='*.log' \
  . | tar -C "$STAGE" -xf -

chmod +x "$STAGE/install-local.sh" "$STAGE/scripts/package-local.sh"

printf -- '→ Writing %s\n' "$TARBALL"
tar -C "$STAGE_ROOT" -czf "$TARBALL" understand-anything

printf -- '→ Writing self-extracting %s\n' "$RUNNER"
cat > "$RUNNER" <<'RUNNER_HEADER'
#!/usr/bin/env bash
set -euo pipefail
INSTALL_ROOT="${UA_INSTALL_ROOT:-$HOME/.understand-anything/local}"
mkdir -p "$INSTALL_ROOT"
OFFSET="$(awk '/^__ARCHIVE_BELOW__$/ { print NR + 1; exit }' "$0")"
tail -n +"$OFFSET" "$0" | tar -xz -C "$INSTALL_ROOT"
exec "$INSTALL_ROOT/understand-anything/install-local.sh" "$@"
__ARCHIVE_BELOW__
RUNNER_HEADER
cat "$TARBALL" >> "$RUNNER"
chmod +x "$RUNNER"
rm -rf "$STAGE_ROOT"

cat <<EOF

✓ Local artifacts ready:

  $TARBALL
    tar -xzf "$TARBALL" -C /some/dir
    /some/dir/understand-anything/install-local.sh --platform opencode

  $RUNNER
    "$RUNNER" --platform opencode

Both require Node.js >= 22 and run a frozen dependency install on first use
when node_modules is absent. Use --help for options.
EOF
