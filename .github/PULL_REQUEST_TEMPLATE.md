## Summary

<!-- One or two sentences on what this PR changes and why. -->

## Linked issue(s)

<!-- e.g. Closes #123, Refs #456. Leave empty if there's no tracking issue. -->

## How I tested this

<!-- Concrete steps. "Ran the test suite" is fine; "Ran /understand on a 3k-file
Swift repo and verified the dashboard shows non-empty edges" is better. -->

- [ ] `pnpm lint`
- [ ] `pnpm --filter @understand-anything/core test`
- [ ] `pnpm test`
- [ ] Manual smoke test (describe above)

## Security checklist

<!-- Required for changes touching data flow, servers, agents, installers or dependencies. See docs/security/SECURITY_POLICY.md. -->

- [ ] No new outbound destination without an entry in `docs/security/SECURITY_POLICY.md`
- [ ] Consent/offline behavior preserved (no source egress without machine-local consent)
- [ ] Paths canonicalised; symlinks refused; writes confined to the data directory
- [ ] Commands use argument arrays; refs validated with `--end-of-options`
- [ ] Agent prompts label project content as untrusted; no new unnecessary tool grants
- [ ] Server routes remain read-only and credential-gated; Host/Origin checks intact
- [ ] Dependencies pinned; lockfile updated; no unlisted lifecycle script
- [ ] Regression test added in `tests/security/` (or explained why not)
- [ ] N/A — no security-relevant surface changed

## Versioning

<!-- If this PR ships a user-visible behavior change, bump the version in ALL
seven manifests per CLAUDE.md. If it's docs/tests/internal-only, leave them
alone and the maintainer will bump on merge. -->

- [ ] Version bumped in all seven manifests, OR
- [ ] N/A — internal/docs-only change
