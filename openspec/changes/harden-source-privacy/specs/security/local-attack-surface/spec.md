# Spec Delta

## Purpose

Defines the trust boundaries of the locally served dashboard, the standalone viewer and the MCP server, so that graph data, source-file previews and host capabilities are not disclosed beyond the authorized project and user.

## ADDED Requirements

### Requirement: Loopback-only serving

Every HTTP server started by the product MUST bind to a loopback address by default. Binding to a non-loopback interface MUST require an explicit user action and MUST be reported as exposing the project data to the network.

#### Scenario: Default dashboard start

- **WHEN** the dashboard or viewer starts without an explicit host override
- **THEN** it listens only on `127.0.0.1`

#### Scenario: Explicit non-loopback binding

- **WHEN** the user requests a non-loopback bind
- **THEN** the system warns that graph and source previews become reachable from the network and requires confirmation

### Requirement: Data endpoints require an unguessable credential

All graph, metadata, lessons, staleness and file-content endpoints MUST require a per-process credential with at least 128 bits of entropy. Requests with a missing or wrong credential MUST fail closed with no data. Static assets MAY be served without it.

#### Scenario: Missing credential

- **WHEN** a data endpoint is requested without the credential
- **THEN** the response is an authorization failure and contains no graph, path or freshness data

#### Scenario: Wrong credential

- **WHEN** a data endpoint is requested with an incorrect credential
- **THEN** the response is indistinguishable from the missing-credential case

#### Scenario: Credential rotation

- **WHEN** the server restarts
- **THEN** a new credential is generated unless the user supplied one explicitly

### Requirement: Credential transport does not persist secrets

The access credential MUST NOT be written to shell history, committed files, agent transcripts by design, or cross-origin referrers. Where a URL carries the credential for first-load convenience, the page MUST exchange it for a same-origin session mechanism and remove it from the address bar, and outbound links MUST NOT propagate it.

#### Scenario: Initial URL contains credential

- **WHEN** the dashboard loads from a URL containing the credential
- **THEN** the credential is exchanged for a scoped session and removed from the visible URL

#### Scenario: User follows an external link

- **WHEN** content rendered by the dashboard links to another origin
- **THEN** the request carries no credential and no referrer containing it

#### Scenario: Tool output shares access

- **WHEN** an agent-facing tool reports how to open the dashboard
- **THEN** it does not place the raw credential in model-visible output by default

### Requirement: Requests are validated against the expected origin

The server MUST validate the `Host` header against the loopback names it was started with and MUST reject state-changing or credentialed requests whose `Origin` is not the served origin. This protects against DNS-rebinding and cross-site requests from other local pages.

#### Scenario: Rebinding host

- **WHEN** a request arrives with a `Host` that does not match the bound loopback address and port
- **THEN** the request is rejected before routing

#### Scenario: Cross-origin credentialed request

- **WHEN** a cross-origin page attempts a credentialed data request
- **THEN** the request is rejected and no data is returned

### Requirement: File previews are confined to the authorized project

The file-content endpoint MUST resolve the requested path and verify, using canonical filesystem paths, that it remains inside the project root and matches a graph-listed file. It MUST refuse symbolic links and other reparse points, and MUST re-verify containment at read time to avoid time-of-check/time-of-use escapes.

#### Scenario: Traversal attempt

- **WHEN** a request contains `..`, an absolute path, an encoded traversal sequence or a NUL byte
- **THEN** the request is rejected and no file is read

#### Scenario: Symlink inside the project

- **WHEN** a graph-listed path is a symbolic link, including one committed by a contributor
- **THEN** the file is not served

#### Scenario: Graph-listed file outside the project

- **WHEN** a graph node references a path outside the project root
- **THEN** the file is not served

#### Scenario: Replacement between check and read

- **WHEN** the file is replaced by a link or a different inode between validation and read
- **THEN** the read fails closed

### Requirement: Served surface is read-only

The dashboard and viewer MUST NOT expose endpoints that mutate project files, execute commands, install packages or proxy arbitrary network requests. The only accepted inputs are read queries for allow-listed artifacts.

#### Scenario: Mutation attempt

- **WHEN** a request attempts to write, delete or execute anything through the dashboard or viewer
- **THEN** no such route exists and the request fails

#### Scenario: Proxy attempt

- **WHEN** a request supplies a URL for the server to fetch
- **THEN** the server does not perform the fetch

### Requirement: MCP access is scoped to an authorized project

The MCP server MUST restrict tool calls to a project root established at startup or explicitly authorized by the user, rather than accepting an arbitrary filesystem path from the client. Attempts to escape the authorized root MUST fail without disclosing whether the target exists.

#### Scenario: Client supplies another path

- **WHEN** a tool call supplies a project path outside the authorized root
- **THEN** the call is rejected with a non-enumerating error

#### Scenario: Dashboard launch for unauthorized project

- **WHEN** a client asks to launch the dashboard for an unauthorized path
- **THEN** no server is started and no file listing is returned

### Requirement: Agent tools follow least privilege

Agent definitions and generated platform configurations MUST grant only the tools required for the declared task. Execution of shell commands, writing files outside the project data directory, installing dependencies and network access MUST be separately authorized capabilities, not implicit defaults.

#### Scenario: Read-only analysis stage

- **WHEN** an agent stage only classifies or summarizes already-extracted data
- **THEN** it is not granted shell execution or write access outside the data directory

#### Scenario: Generated platform configuration

- **WHEN** the installer writes an agent configuration
- **THEN** it does not request shell, write and subagent permissions that the workflow does not use

#### Scenario: Agent requests elevation

- **WHEN** an agent attempts an operation beyond its granted capability
- **THEN** the operation is denied and the denial is reported

### Requirement: Subprocess execution is argument-safe

Every operating-system command MUST be invoked without a shell, with an argument vector, with repository- or user-controlled values validated or terminated by an end-of-options marker, and with the working directory fixed to the authorized project.

#### Scenario: Ref-like value from project metadata

- **WHEN** a commit reference read from project artifacts is used in a command
- **THEN** it is first resolved and validated as a commit and cannot be interpreted as an option

#### Scenario: Path with shell metacharacters

- **WHEN** a path contains spaces, quotes or metacharacters
- **THEN** it is passed as a single argument and is not evaluated by a shell

#### Scenario: Unsupported option input

- **WHEN** a value begins with a dash where a ref or path is expected
- **THEN** the command rejects it before execution
