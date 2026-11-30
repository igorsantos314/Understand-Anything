import { describe, it, expect } from "vitest";
import { classify, normaliseAudit } from "../../scripts/check-advisories.mjs";

const audit = {
  advisories: {
    "1": {
      module_name: "lodash",
      severity: "high",
      title: "Prototype pollution",
      url: "https://example.invalid/1",
    },
    "2": {
      module_name: "astro",
      severity: "critical",
      title: "Build tool RCE",
      url: "https://example.invalid/2",
    },
  },
};

describe("dependency advisory review", () => {
  it("normalises and classifies build-only components", () => {
    const findings = classify(normaliseAudit(audit), ["astro"]);
    expect(findings).toHaveLength(2);
    const astro = findings.find((finding) => finding.module === "astro");
    expect(astro.buildOnly).toBe(true);
    const lodash = findings.find((finding) => finding.module === "lodash");
    expect(lodash.buildOnly).toBe(false);
  });

  it("handles the npm v7 vulnerability shape", () => {
    const findings = normaliseAudit({
      vulnerabilities: {
        minimist: { severity: "critical", name: "minimist" },
      },
    });
    expect(findings[0]).toMatchObject({ module: "minimist", severity: "critical" });
  });
});
