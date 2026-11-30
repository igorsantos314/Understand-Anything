# Spec Delta

## Purpose

Defines how Understand Anything keeps analyzed source code, credentials and derived architecture data private: when content may leave the machine, what must never be read, and how persisted artifacts are sanitised.

## ADDED Requirements

### Requirement: Explicit consent before LLM egress

The system MUST obtain an explicit, recorded user decision before sending any content derived from the analyzed project to a remote model provider. The decision MUST identify the provider/endpoint, the categories of data sent, and the project it applies to. Analysis that performs no LLM calls MUST remain available without that consent.

#### Scenario: First analysis of a project

- **WHEN** a user starts an analysis that will dispatch model-backed agents for a project with no recorded egress decision
- **THEN** the system presents the provider, the data categories (source excerpts, file paths, README/manifests, config files) and the option to cancel
- **AND** no model call is made until the user accepts

#### Scenario: Consent declined

- **WHEN** the user declines remote model processing
- **THEN** the system runs only the deterministic structural stages it can complete locally
- **AND** reports which stages were skipped and that no semantic graph was produced

#### Scenario: Consent recorded

- **WHEN** the user accepts for a project and provider
- **THEN** subsequent runs for that project and provider proceed without re-prompting
- **AND** the decision can be revoked, after which the prompt returns

### Requirement: Machine-local egress configuration

Egress consent and auto-update enablement MUST be stored outside the analyzed repository, or in a location that project content cannot silently author. A committed project file MUST NOT be able to enable remote transmission or unattended analysis on its own.

#### Scenario: Repository ships an enabling config

- **WHEN** a cloned project contains a data-directory config that enables auto-update or remote processing
- **THEN** the system ignores the egress-enabling fields from that file
- **AND** reports that machine-local consent is required

#### Scenario: User enables auto-update

- **WHEN** the user enables auto-update on their machine for a project
- **THEN** the choice is stored in machine-local state scoped to that project path

### Requirement: Automatic updates require per-run authorization

Any automatic post-commit or session-start analysis MUST require prior machine-local opt-in, MUST be disclosed as an LLM egress event, and MUST NOT run unattended on a repository whose configuration or ignore rules were changed by that commit without review.

#### Scenario: Commit with auto-update enabled

- **WHEN** a commit is detected and machine-local auto-update is enabled
- **THEN** the update runs only after confirming the project is trusted for unattended egress
- **AND** records the analyzed commit, files sent and provider locally

#### Scenario: Commit with auto-update disabled or absent

- **WHEN** a commit is detected without machine-local opt-in
- **THEN** no analysis and no model call occurs

#### Scenario: Commit changes trust-sensitive configuration

- **WHEN** a commit modifies the project's ignore rules, egress configuration or agent instructions
- **THEN** automatic update pauses and asks for confirmation before sending content

### Requirement: Secret-bearing files are excluded by default

The scanner MUST apply a non-overridable deny-list for credential material, including `.env` and variants, private keys, credential stores and provider token files, before any file content is read, fingerprinted or sent to a model. Project-controlled ignore files MUST NOT be able to re-include deny-listed paths.

#### Scenario: Environment file present

- **WHEN** the project contains a tracked or untracked `.env` file
- **THEN** the file is excluded from the scan and no content or digest of it is persisted or transmitted
- **AND** the exclusion is reported as a security exclusion, not a normal ignore

#### Scenario: Negation attempts to re-include a secret

- **WHEN** a project ignore file contains a negation that matches a deny-listed secret path
- **THEN** the deny-list still wins

#### Scenario: Non-git fallback walk

- **WHEN** the scanner falls back to a recursive directory walk
- **THEN** the same deny-list applies

### Requirement: Persisted artifacts contain no host-identifying paths

Every graph write path MUST pass through the same sanitiser that converts absolute paths inside the project to project-relative paths and reduces external absolute paths to a basename. This applies to full analysis, incremental finalisation, subdomain merges and any auxiliary sidecar that records file paths.

#### Scenario: Model emits an absolute path

- **WHEN** a node's file path is absolute and inside the project root
- **THEN** the persisted value is project-relative

#### Scenario: Model emits an external absolute path

- **WHEN** a node's file path is absolute and outside the project root
- **THEN** only the basename is persisted

#### Scenario: Artifact committed

- **WHEN** the user commits the data directory as documented
- **THEN** no home directory, username or parent-directory layout appears in the committed JSON

### Requirement: Local-only structural processing and transparent egress

Structural scanning, parsing, fingerprinting and graph storage MUST work without network access. Every outbound destination MUST be documented, allow-listed by purpose, and disabled in offline mode, except destinations the user explicitly authorizes for the current operation. Silent fallback from a local provider to a remote one is forbidden.

#### Scenario: Offline mode

- **WHEN** offline mode is active
- **THEN** structural analysis, incremental comparison, graph reads and the dashboard work
- **AND** any stage requiring a remote model or external API is skipped with a clear message

#### Scenario: Unauthorized destination

- **WHEN** a component attempts a network request to a destination not in the active allow-list
- **THEN** the request is blocked and the attempt is logged locally without payload content

#### Scenario: Provider unavailable

- **WHEN** a configured local model endpoint is unavailable
- **THEN** the system reports the failure and does not silently use a remote provider

### Requirement: Data minimisation in artifacts and logs

Persisted graphs, lessons and logs MUST contain summaries and structural metadata rather than raw source bodies, and logs MUST NOT contain source excerpts, tokens or credentials. Any local egress log MUST record metadata only (time, provider, destination, file count, commit) and be readable and deletable by the user.

#### Scenario: Graph persistence

- **WHEN** the graph is saved
- **THEN** it contains no full file bodies and no credential values

#### Scenario: Egress log inspection

- **WHEN** the user inspects the local egress log
- **THEN** entries contain destination, counts and commit identifiers but no source text

#### Scenario: Error reporting

- **WHEN** a network or model call fails
- **THEN** the error surfaced to the user and written to logs omits request bodies and secrets
