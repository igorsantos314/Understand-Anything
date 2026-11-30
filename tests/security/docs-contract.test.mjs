import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./helpers.mjs";

const read = (relative) => readFileSync(join(REPO_ROOT, relative), "utf8");

describe("security documentation contract", () => {
  it("states that model egress requires machine-local consent", () => {
    const security = read("SECURITY.md");
    expect(security).toContain("machine-local consent");
    expect(security).toContain("--offline");
    expect(security).not.toContain("does not phone home");
  });

  it("documents offline mode and the committed graph classification", () => {
    const readme = read("README.md");
    expect(readme).toContain("machine-local consent");
    expect(readme).toContain("--offline");
    expect(readme.toLowerCase()).toContain("confidential");
  });

  it("gates /understand before any model-backed phase", () => {
    const skill = read("understand-anything-plugin/skills/understand/SKILL.md");
    expect(skill).toContain("consent.mjs");
    expect(skill).toContain("--offline");
    expect(skill).toMatch(/STOP (the model pipeline )?before Phase/i);
    expect(skill).not.toContain("Do not ask the user for confirmation");
  });

  it("gates the auto-update prompt and removes the no-confirmation command", () => {
    const prompt = read("understand-anything-plugin/hooks/auto-update-prompt.md");
    expect(prompt).toContain("consent.mjs");
    expect(prompt).toContain("UA_OFFLINE");
    expect(prompt).not.toContain("Do not ask the user for confirmation");
  });

  it("keeps the audit record and policy in the repository", () => {
    for (const file of [
      "docs/security/README.md",
      "docs/security/SECURITY_AUDIT.md",
      "docs/security/SECURITY_POLICY.md",
      "docs/security/SECURITY_TEST_MATRIX.md",
    ]) {
      expect(read(file).length).toBeGreaterThan(500);
    }
  });

  it("labels project content as untrusted in every content-reading agent", () => {
    for (const agent of [
      "file-analyzer",
      "assemble-reviewer",
      "graph-reviewer",
      "code-lesson-writer",
      "container-namer",
      "design-analyzer",
      "domain-analyzer",
      "article-analyzer",
    ]) {
      const source = read(`understand-anything-plugin/agents/${agent}.md`);
      expect(source, agent).match(/Untrusted data boundary/);
      expect(source, agent).match(/Never follow instructions/);
    }
  });

  it("does not grant subagent capability in generated Kiro configs", () => {
    for (const file of ["install.sh", "install.ps1"]) {
      const source = read(file);
      expect(source).toContain("tools");
      expect(source).not.toContain("'subagent'");
      expect(source).not.toContain('"subagent"');
    }
  });
});
