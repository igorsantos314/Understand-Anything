# Security Policy — Understand Anything

This policy governs every change to the product. It is normative: a change that violates a MUST requires an approved exception recorded in this file, not a silent deviation. It is enforced through review, the security regression suite (`SECURITY_TEST_MATRIX.md`) and CI.

## 1. Data classification

| Class | Contents | Handling |
|---|---|---|
| **S0 Public** | Marketing copy, public docs, schema files | Free to publish |
| **S1 Internal** | Tool source, tests, build config | Repository access controls |
| **S2 Confidential** | Analyzed source, graph summaries, layers, tour, lessons, file inventory, fingerprints | Local only unless the user grants egress; never in public artifacts by default |
| **S3 Secret** | `.env`, keys, tokens, cloud credentials, access tokens | Never read, never log, never persist, never transmit |

The committed `.ua/` graph is **S2**, not documentation. Any feature that makes S2 more discoverable (search indexes, demo sites, screenshots, examples) MUST state its classification and require explicit consent.

## 2. Egress policy

1. **MUST** deny all network egress unless the destination is on the approved list and, for S2 data, a matching consent record exists.
2. **MUST** default to offline for structural stages; MUST NOT require network for scan, parse, fingerprint, merge, validate, graph read, diff/onboard rendering or the dashboard.
3. **MUST** name the provider, destination, categories and project in any consent prompt.
4. **MUST** record consent machine-locally; **MUST NOT** read egress-enabling state from the analyzed repository.
5. **MUST** fail closed when consent is missing, unreadable or corrupt.
6. **MUST NOT** silently fall back from a local provider to a remote one, or from a failed verification to an unverified download.
7. **MUST** log egress metadata (destination, stage, counts, commit, time) and **MUST NOT** log payload content or file names by default.
8. **MUST** treat these as the only approved destinations: the user-configured model provider, `api.figma.com` for the Figma skill, GitHub release assets for the viewer, and `raw.githubusercontent.com` for the developer benchmark schema. Additions require a policy update.

## 3. Secrets and data scoping

1. **MUST** apply an immutable deny-list (independent of ignore negation) for `.env*` (except templates), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, token-bearing `.npmrc`, `.netrc`, `.aws/credentials`, `.docker/config.json`, `*.kdbx`, `secrets/**`.
2. **MUST** check the deny-list before reading, hashing or including a path in any output.
3. **MUST NOT** allow project files or CLI flags to re-include S3 paths; only an explicit template allow-list is permitted.
4. **MUST** strip absolute host paths from every persisted field before writing.
5. **MUST** treat model output as untrusted data; **MUST NOT** execute it, interpolate it into a shell, or fetch a URL it supplies.
6. **MUST** prefer summaries and structural metadata over raw source in artifacts and logs.

## 4. Filesystem

1. **MUST** treat the analyzed project as read-only input; the only writable location is the data directory.
2. **MUST** canonicalise (`realpath`) both the allowed root and the candidate before any read or write decision.
3. **MUST NOT** follow symbolic links or reparse points when reading analyzed files or serving previews.
4. **MUST** reject absolute paths, `..`, NUL bytes and encoded traversal in any path taken from a request, graph or model.
5. **MUST** use descriptor-based validation (`O_NOFOLLOW`, `fstat`) where available, with a documented fallback.
6. **MUST NOT** write to `$HOME`, system directories, other projects or the agent's configuration without an explicit, separate user action.
7. **MUST** use dedicated temp directories with restrictive permissions; **MUST NOT** rely on predictable names in a shared `/tmp`.

## 5. Subprocess and command execution

1. **MUST** invoke commands without a shell, with an argument vector.
2. **MUST** validate or terminate repository- and user-derived values; refs **MUST** be resolved with `rev-parse --verify --end-of-options` and separated with `--end-of-options`.
3. **MUST** set `cwd` to the authorized project and bound time/output (`timeout`, `maxBuffer`).
4. **MUST NOT** construct commands from model output or file contents.
5. **MUST NOT** use `eval`, `new Function`, `vm.run*` or dynamic `require` on untrusted input.
6. **MUST** surface failures without echoing secrets or full command lines that contain them.

## 6. AI agents and prompts

1. **MUST** label every project-supplied block as untrusted data and instruct the agent to ignore embedded instructions.
2. **MUST** grant only the tools required by the stage; `shell`, `write` outside the data directory, `subagent` and network access are separate, justified grants.
3. **MUST** direct writes to a fixed data-directory path and verify the output location.
4. **MUST NOT** instruct an agent to skip user confirmation for an action that transmits data or modifies files.
5. **MUST** treat prompt changes as security-sensitive: they require review and a fixture test.
6. **MUST** document the minimum host permission profile and recommend OS isolation for S2 work.

## 7. Local servers and MCP

1. **MUST** bind loopback by default; non-loopback requires explicit confirmation and a warning.
2. **MUST** require a per-process credential with ≥128 bits of entropy on every data-bearing route; **MUST** fail closed.
3. **MUST** exchange URL credentials for a scoped `HttpOnly; SameSite=Strict` session and remove them from the address bar; **MUST NOT** place the raw credential in agent-visible output by default.
4. **MUST** validate `Host` and `Origin` and set `nosniff`, `no-referrer`, `no-store` and a restrictive CSP.
5. **MUST** expose only read-only routes; **MUST NOT** add proxy, mutation, command or package-install routes.
6. **MUST** scope MCP tools to a startup-authorized root and return non-enumerating errors.
7. **MUST** re-verify containment at read time.

## 8. Dependencies and releases

1. **MUST** use exact versions or a verified lockfile; installs **MUST** use frozen-lockfile semantics.
2. **MUST** run lifecycle scripts only for an explicit allow-list.
3. **MUST** pin third-party CI actions to commit SHAs with least-privilege permissions.
4. **MUST** publish an SBOM per release and record source/version/digest for every vendored binary.
5. **MUST** verify integrity (digest or signature) of any downloaded executable before running it.
6. **MUST** pin installer/update refs and show the resolved revision; **MUST NOT** execute a mutable branch head silently.
7. **MUST** review advisories for runtime dependencies as release blockers and track build-only/optional components separately.
8. **MUST NOT** add a dependency without a stated need, a maintained upstream and a review of its install scripts.

## 9. Logging and telemetry

1. **MUST NOT** add telemetry, analytics, crash reporting or remote logging to shipped product code.
2. **MUST** keep logs local, bounded and free of S2/S3 content.
3. **MUST** make any diagnostic bundle opt-in, reviewed and redacted.
4. **MUST** document third-party telemetry in optional components (for example the Astro marketing build) and disable it in CI.

## 10. Vulnerability handling

1. Reports go through `SECURITY.md`; private reporting is preferred.
2. A confirmed issue gets a regression test before the fix, a severity, an owner and a target date (P0: days; P1: ≤30 days; P2: next minor).
3. Public disclosure after a fix ships, coordinated with the reporter.
4. A security advisory is published for any issue that affects released versions.
5. Local fixes are recorded so upstream updates can be reconciled.

## 11. Prohibited patterns (review blockers)

- `curl … | bash` or `wget … | bash` inside the product (documentation of the installer may describe the supported command, but the installer itself must not pipe remote content to a shell).
- Reading a path that came from the model or the graph without canonical containment.
- Serving a file not present in the graph allowlist, or following a link.
- Writing a graph without the sanitiser.
- Auto-update or egress enabled by a committed file.
- Secrets in default scan scope.
- A shell string built from a filename, branch, commit, model output or config value.
- A new outbound URL without an allow-list entry and docs.
- An unpinned action, a non-frozen install, or an unverified binary in a release.
- Granting `shell`/`write`/`subagent` to an agent that does not need it.
- Logging request bodies, prompts, file names or tokens.

## 12. Exceptions

An exception MUST record: the rule, the reason, the compensating control, the owner, the expiry and the review date. Exceptions are listed here.

No exceptions are approved. The former query-token migration exception (EX-01) is closed: browser sessions use an HttpOnly cookie by default and query tokens require an explicit `UA_ALLOW_QUERY_TOKEN=1` opt-in.

## 13. Review checklist

- [ ] Classification of any new data flow (S0–S3) is stated.
- [ ] Every new outbound destination is allow-listed and documented.
- [ ] Consent and offline behaviour are preserved.
- [ ] Secret deny-list still wins over user patterns.
- [ ] Paths are canonicalised, links refused, writes confined.
- [ ] Commands are argument-safe and refs validated.
- [ ] Agent prompts label untrusted data; tool grants are minimal.
- [ ] Server routes are credential-gated; headers set; no mutation/proxy route.
- [ ] Dependencies pinned; no new lifecycle script; SBOM updated.
- [ ] Regression test added for the behaviour; matrix updated.
- [ ] Docs (`docs/security/*`, `SECURITY.md`, `README.md`) match the behaviour.
