# Release security checklist

Run this before tagging a release. It is the upstream-review control for a tool
that executes code from a repository and a release asset.

- [ ] `pnpm install --frozen-lockfile` and `pnpm test` are green.
- [ ] `pnpm --filter @understand-anything/core test`, `pnpm lint` and `pnpm security:check` are green.
- [ ] Review the diff of trust-sensitive files since the last release: `install.sh`, `install.ps1`, `hooks/**`, `agents/**`, `skills/**`, `packages/{core,dashboard,mcp,viewer}/**`, `.github/workflows/**`.
- [ ] No new outbound URL outside the allow-list in `docs/security/SECURITY_POLICY.md`.
- [ ] No new dependency without a stated need and a reviewed install script.
- [ ] SBOM generated (`node scripts/generate-sbom.mjs`) and attached to the release.
- [ ] Viewer tarball packed with `pnpm --filter understand-anything-viewer pack:release`; `.tgz.sha256` attached; `verify-digest.mjs` passes.
- [ ] Vendored binary provenance verified (`pnpm security:check`).
- [ ] Advisory review run; no blocking runtime critical/high; build-only findings tracked.
- [ ] Versions synchronized across the seven manifests listed in `CLAUDE.md` (including the MCP package).
- [ ] Local security fixes not present upstream are identified; update process refuses to overwrite them.
- [ ] Release notes state the pinned revision, digest and any security-relevant behavior change.
