import { describe, it, expect, afterAll } from "vitest";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { copyFixture, makeTemp, makeGraph, cleanupTemp, REPO_ROOT } from "./helpers.mjs";

afterAll(cleanupTemp);

const SAVE = join(
  REPO_ROOT,
  "understand-anything-plugin",
  "skills",
  "understand",
  "save-graph.mjs",
);

function dirtyGraph(projectRoot) {
  const graph = makeGraph({
    filePath: join(projectRoot, "src", "a.ts"),
    nodeId: `file:${join(projectRoot, "src", "a.ts")}`,
  });
  graph.nodes.push({
    id: `file:${join(projectRoot, "..", "outside", "b.ts")}`,
    type: "file",
    name: "b.ts",
    filePath: join(projectRoot, "..", "outside", "b.ts"),
    summary: "outside",
    tags: ["x"],
    complexity: "simple",
  });
  graph.edges.push({
    source: graph.nodes[1].id,
    target: graph.nodes[0].id,
    type: "imports",
    direction: "forward",
    weight: 0.7,
  });
  return graph;
}

describe("sanitised graph saving", () => {
  it("rewrites absolute node paths and ids and keeps edges consistent", () => {
    const root = makeTemp("ua-sec-save-");
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
    mkdirSync(join(root, ".ua"), { recursive: true });
    const input = join(root, "input-graph.json");
    writeFileSync(input, JSON.stringify(dirtyGraph(root)));

    const result = spawnSync(process.execPath, [SAVE, root, input], {
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);

    const raw = readFileSync(join(root, ".ua", "knowledge-graph.json"), "utf8");
    expect(raw).not.toContain(root);
    expect(raw).not.toContain(join(root, "..", "outside"));

    const saved = JSON.parse(raw);
    expect(saved.nodes[0].filePath).toBe("src/a.ts");
    expect(saved.nodes[0].id).toBe("file:src/a.ts");
    expect(saved.nodes[1].filePath).toBe("b.ts");
    expect(saved.nodes[1].id).toBe("file:b.ts");
    expect(saved.edges[0].source).toBe("file:b.ts");
    expect(saved.layers[0].nodeIds).toEqual(["file:src/a.ts"]);
  });

  it("detects absolute paths without rewriting", () => {
    const root = copyFixture("hostile-config");
    const graph = dirtyGraph(root);
    writeFileSync(join(root, ".ua", "knowledge-graph.json"), JSON.stringify(graph));
    const before = readFileSync(join(root, ".ua", "knowledge-graph.json"), "utf8");

    const result = spawnSync(process.execPath, [SAVE, "--check-paths", root], {
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr + result.stdout).toMatch(/absolute path/i);
    expect(readFileSync(join(root, ".ua", "knowledge-graph.json"), "utf8")).toBe(before);
  });

  it("passes check-paths on a clean graph", () => {
    const root = makeTemp("ua-sec-save-clean-");
    mkdirSync(join(root, ".ua"), { recursive: true });
    writeFileSync(
      join(root, ".ua", "knowledge-graph.json"),
      JSON.stringify(makeGraph()),
    );
    const result = spawnSync(process.execPath, [SAVE, "--check-paths", root], {
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);
  });

  it("routes incremental finalisation through the sanitising writer", () => {
    const source = readFileSync(
      join(
        REPO_ROOT,
        "understand-anything-plugin",
        "skills",
        "understand",
        "finalize-incremental.mjs",
      ),
      "utf8",
    );
    expect(source).toContain("core.saveGraphArtifact");
    expect(source).not.toMatch(/atomicWriteJson\(graphPath, graph\)/);
    expect(source).not.toMatch(/atomicWriteJson\(graphPath, \{/);
  });
});
