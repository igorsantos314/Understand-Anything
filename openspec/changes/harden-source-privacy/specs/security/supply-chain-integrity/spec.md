# Spec Delta

## Purpose

Defines the controls that keep the tool's own dependency, installation, update and build chain trustworthy, so a compromised dependency or upstream change cannot gain code execution or silently replace audited code.

## ADDED Requirements

### Requirement: Deterministic dependency resolution

Installations used for analysis MUST resolve dependencies from the committed lockfile with frozen-lockfile semantics. Dependency versions MUST be exact or accompanied by a lockfile that is verified, and lifecycle build scripts MUST run only for an explicit allow-list of packages.

#### Scenario: Install from lockfile

- **WHEN** dependencies are installed for a release or analysis run
- **THEN** the lockfile is used in frozen mode and the install fails rather than silently resolving new versions

#### Scenario: Unknown lifecycle script

- **WHEN** a dependency requests an install or build script that is not allow-listed
- **THEN** the script does not run

#### Scenario: Lockfile drift

- **WHEN** the manifest and lockfile disagree
- **THEN** the install fails with a clear error

### Requirement: Pinned and verified upstream code

The installer and any self-update mechanism MUST fetch a specific reviewed revision rather than a mutable branch head, and MUST verify the integrity of downloaded executables, tarballs and packages before running them. A verification failure MUST abort without executing the artifact.

#### Scenario: Installer clone

- **WHEN** the installer clones or updates the tool
- **THEN** it checks out a pinned commit or signed tag and reports the revision

#### Scenario: Viewer tarball

- **WHEN** the dashboard fast path downloads a release tarball
- **THEN** the tarball's digest or signature is verified against a published value before execution

#### Scenario: Digest mismatch

- **WHEN** a downloaded artifact does not match the expected digest
- **THEN** it is deleted and the fallback path is not executed automatically

#### Scenario: No verification material

- **WHEN** verification material is unavailable
- **THEN** the system requires explicit user confirmation or refuses the download-and-run path

### Requirement: No implicit package installation or build

Analysis and dashboard startup MUST NOT install packages, rebuild native modules or run package scripts without informing the user and obtaining consent, except when the user explicitly requested that setup step.

#### Scenario: Core build missing

- **WHEN** an analysis needs a build artifact that is absent
- **THEN** the system explains the required build and asks before running any installer

#### Scenario: Dashboard fast path fails

- **WHEN** the prebuilt viewer cannot be verified or started
- **THEN** the system does not silently fall back to installing dependencies without consent

### Requirement: CI/CD integrity

Continuous-integration workflows MUST pin third-party actions to immutable commit SHAs, install with frozen lockfiles, use least-privilege token permissions, and fail on unexpected dependency or lockfile changes.

#### Scenario: Workflow action reference

- **WHEN** a workflow references a third-party action
- **THEN** the reference is a full commit SHA with a version comment

#### Scenario: Dependency change in a pull request

- **WHEN** a pull request changes manifests or the lockfile
- **THEN** the pipeline surfaces the change for review and runs integrity checks

#### Scenario: Workflow token scope

- **WHEN** a workflow job does not need write access
- **THEN** its permissions are read-only

### Requirement: Software bill of materials and binary provenance

Every release MUST publish a software bill of materials covering direct and transitive dependencies, and every vendored or precompiled binary (including WASM grammars and native parsers) MUST record its upstream source, version and integrity digest.

#### Scenario: Release publication

- **WHEN** a release is produced
- **THEN** an SBOM is generated and attached or linked

#### Scenario: Vendored WASM grammar

- **WHEN** a grammar binary is added or updated
- **THEN** its upstream repository, pinned revision and checksum are recorded and verified in CI

#### Scenario: Unrecorded binary

- **WHEN** a binary artifact has no provenance record
- **THEN** the release check fails

### Requirement: Dependency risk review

Dependencies MUST be reviewed for known advisories, abandonment, typosquatting and unnecessary privilege. A dependency that is only used by an optional, non-runtime component MUST NOT block or expand the runtime trust boundary, and runtime components MUST NOT depend on build-only tooling.

#### Scenario: Advisory affects an optional component

- **WHEN** an advisory affects only the marketing site or an optional build tool
- **THEN** it is tracked and patched on its own schedule without being represented as runtime exposure

#### Scenario: Advisory affects runtime parsing or serving

- **WHEN** an advisory affects a dependency used during analysis or serving
- **THEN** it is treated as a release blocker until mitigated

#### Scenario: Unused dependency

- **WHEN** a dependency is not required by any shipped path
- **THEN** it is removed rather than trusted

### Requirement: Auditable updates preserve local fixes

Updates MUST be reviewable before execution, MUST preserve locally applied security fixes, and MUST NOT silently replace audited code. The version and source revision in use MUST be reportable by a single command.

#### Scenario: Update available

- **WHEN** an update is available
- **THEN** the user can inspect the target revision and the changed files before applying it

#### Scenario: Local hardening present

- **WHEN** the local checkout contains security fixes not present upstream
- **THEN** the update process detects the divergence and refuses to overwrite silently

#### Scenario: Version reporting

- **WHEN** the user asks which version is running
- **THEN** the system reports the package version and source revision
