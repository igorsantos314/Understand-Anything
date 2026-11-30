# Reporting security issues

Thanks for taking the time to disclose responsibly.

## How to report

Please use GitHub's [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing/privately-reporting-a-security-vulnerability)
on this repository. That keeps the report visible to the maintainer without
exposing the details publicly.

If private reporting is unavailable for any reason, open a regular issue
titled `security: brief description` **without** any exploit details, and
the maintainer will reply with a private channel.

## What to include

- A description of the issue and its potential impact.
- Steps to reproduce — minimal is fine, a full PoC is not required.
- Affected versions if you've narrowed them down.
- Whether you'd like to be credited in the eventual fix.

## What to expect

- Initial acknowledgement within a few days.
- A fix or mitigation plan within ~30 days for confirmed issues; longer for
  cases that require coordinated disclosure with upstream dependencies.
- Public credit once a fix has shipped, if you'd like.

## Scope

This project is a **local-first** static-analysis tool. The structural analyzers, graph storage, incremental comparison and dashboard run on the developer's machine and do not make network requests. The dashboard's file-content endpoint is gated behind an access token and a graph-derived path allowlist.

However, `/understand` is an LLM pipeline: the host agent (Claude Code, Devin, Codex, OpenCode, …) reads source excerpts, README/manifests and configuration files and sends them to the model provider configured in that agent. That transfer is **not** performed by repository code, but it is performed on the analyzed content. Understand Anything now requires a recorded, machine-local consent decision before those stages run, stores auto-update enablement outside the analyzed repository, excludes credential material by default, and offers `--offline` for deterministic analysis without any model call.

What stays on the machine:

- File inventory, structural extraction, fingerprints, graph JSON, lessons, diff overlays and logs.
- The dashboard and viewer bind to `127.0.0.1` only and serve read-only data behind a per-process token.

What can leave the machine, only with explicit consent:

- Prompts derived from source excerpts, README/manifests and configuration files, sent to the configured model provider.
- Figma document data, only when the user runs `/understand-figma` with a Figma token.
- A version-pinned viewer tarball, downloaded from GitHub when the dashboard fast path is used.

The committed graph (`.ua/` or `.understand-anything/`) is architecture metadata and should be treated as confidential unless the repository audience is trusted. It contains summaries, layer names and tour/lesson text, not full file bodies by design.

Issues we care about:

- Code execution triggered by analyzing a hostile project (e.g. a path in a
  hostile file leaking outside the analyzed directory, or untrusted JSON in
  the graph being executed by the dashboard).
- The dashboard's file-content endpoint serving files outside the allowlist.
- The `/understand` skill running shell commands derived from untrusted
  paths or contents.

Issues that are **out of scope**:

- Bugs that require a malicious local user with write access to the
  analyzed project (they could just edit the source directly).
- Anything that requires the user to copy a malicious URL and paste it back
  into the dashboard.
