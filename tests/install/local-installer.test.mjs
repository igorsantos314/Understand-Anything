import { describe, it, expect, afterAll } from "vitest";
import { existsSync, mkdtempSync, readdirSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const INSTALLER = join(ROOT, "install-local.sh");
const roots = [];

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function makeRoot(prefix) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  roots.push(root);
  return root;
}

describe.skipIf(process.platform === "win32")("local installer", () => {
  it("links skills, installs a working launcher, and uninstalls cleanly", () => {
    const temp = makeRoot("ua-local-install-");
    const target = join(temp, "skills");
    const pluginLink = join(temp, "plugin");
    const binDir = join(temp, "bin");
    const env = {
      ...process.env,
      UA_PLUGIN_LINK: pluginLink,
      UA_BIN_DIR: binDir,
    };
    const args = [
      INSTALLER,
      "--platform",
      "opencode",
      "--target",
      target,
      "--no-build",
    ];

    const installed = spawnSync("bash", args, { encoding: "utf8", env });
    expect(installed.status, installed.stderr).toBe(0);
    expect(existsSync(join(target, "understand"))).toBe(true);
    expect(existsSync(join(target, "understand-dashboard"))).toBe(true);
    expect(existsSync(pluginLink)).toBe(true);

    const launcher = join(binDir, "understand-anything");
    expect(existsSync(launcher)).toBe(true);
    const help = spawnSync(launcher, ["--help"], { encoding: "utf8", env });
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain("Usage: understand-anything-viewer");

    const removed = spawnSync(
      "bash",
      [INSTALLER, "--platform", "opencode", "--target", target, "--uninstall"],
      { encoding: "utf8", env },
    );
    expect(removed.status, removed.stderr).toBe(0);
    expect(readdirSync(target)).toEqual([]);
    expect(existsSync(launcher)).toBe(false);
    expect(existsSync(pluginLink)).toBe(false);
  });
});
