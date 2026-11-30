import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SafeFileError,
  readSafeProjectFile,
  sanitiseCodeLessonsArtifact,
  sanitiseGraphArtifact,
  sanitiseNodeId,
  sanitiseRecordPaths,
} from "../../understand-anything-plugin/packages/core/dist/index.js";

let root;
let outside;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-safe-")));
  outside = realpathSync(mkdtempSync(join(tmpdir(), "ua-sec-safe-out-")));
});

afterEach(() => {
  for (const dir of [root, outside]) rmSync(dir, { recursive: true, force: true });
});

describe("safe project file reader", () => {
  it("reads an allow-listed regular file", () => {
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
    const file = readSafeProjectFile({
      projectRoot: root,
      relativePath: "src/a.ts",
      allowedPaths: new Set(["src/a.ts"]),
    });
    expect(file.content).toBe("export const a = 1;\n");
    expect(file.realRelativePath).toBe("src/a.ts");
  });

  it("refuses symlinks and paths outside the project", () => {
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(outside, "secret.txt"), "UA_CANARY\n");
    symlinkSync(join(outside, "secret.txt"), join(root, "src", "link.txt"));

    expect(() =>
      readSafeProjectFile({
        projectRoot: root,
        relativePath: "src/link.txt",
        allowedPaths: new Set(["src/link.txt"]),
      }),
    ).toThrow(SafeFileError);

    for (const path of ["../secret.txt", "src/../../secret.txt", outside + "/secret.txt"]) {
      expect(() =>
        readSafeProjectFile({
          projectRoot: root,
          relativePath: path,
          allowedPaths: new Set([path]),
        }),
      ).toThrow(SafeFileError);
    }
  });

  it("refuses non-regular, oversized and binary files", () => {
    mkdirSync(join(root, "src"), { recursive: true });
    expect(() =>
      readSafeProjectFile({
        projectRoot: root,
        relativePath: "src",
        allowedPaths: new Set(["src"]),
      }),
    ).toThrow(SafeFileError);

    writeFileSync(join(root, "src", "big.txt"), "x".repeat(2048));
    expect(() =>
      readSafeProjectFile({
        projectRoot: root,
        relativePath: "src/big.txt",
        allowedPaths: new Set(["src/big.txt"]),
        maxBytes: 1024,
      }),
    ).toThrow(SafeFileError);

    writeFileSync(join(root, "src", "bin.dat"), Buffer.from([1, 0, 2]));
    expect(() =>
      readSafeProjectFile({
        projectRoot: root,
        relativePath: "src/bin.dat",
        allowedPaths: new Set(["src/bin.dat"]),
      }),
    ).toThrow(SafeFileError);
  });
});

describe("artifact path sanitisation", () => {
  it("rewrites node ids, edges, layers and tour consistently", () => {
    const absolute = join(root, "src", "a.ts");
    const graph = {
      version: "1.0.0",
      project: {
        name: "p",
        languages: ["ts"],
        frameworks: [],
        description: "d",
        analyzedAt: "2026-01-01T00:00:00.000Z",
        gitCommitHash: "0".repeat(40),
      },
      nodes: [
        {
          id: `function:${absolute}:main`,
          type: "function",
          name: "main",
          filePath: absolute,
          summary: "s",
          tags: ["t"],
          complexity: "simple",
        },
      ],
      edges: [],
      layers: [{ id: "l", name: "L", description: "d", nodeIds: [`function:${absolute}:main`] }],
      tour: [{ order: 1, title: "t", description: "d", nodeIds: [`function:${absolute}:main`] }],
    };
    const result = sanitiseGraphArtifact(graph, root);
    expect(result.remappedIds).toBe(1);
    expect(result.graph.nodes[0].id).toBe("function:src/a.ts:main");
    expect(result.graph.nodes[0].filePath).toBe("src/a.ts");
    expect(result.graph.layers[0].nodeIds).toEqual(["function:src/a.ts:main"]);
    expect(result.graph.tour[0].nodeIds).toEqual(["function:src/a.ts:main"]);
  });

  it("uses the basename for external absolute paths", () => {
    expect(sanitiseNodeId(`file:${join(outside, "b.ts")}`, root)).toBe("file:b.ts");
  });

  it("sanitises metadata path keys but not prose", () => {
    const meta = {
      projectRoot: join(root, "nested"),
      analyzedFiles: 1,
      note: `See ${join(root, "src", "a.ts")} for details`,
    };
    const result = sanitiseRecordPaths(meta, root);
    expect(result.projectRoot).toBe("nested");
    expect(result.note).toBe(meta.note);
  });

  it("sanitises code lesson keys", () => {
    const lessons = {
      version: 1,
      files: {
        [join(root, "src", "a.ts")]: { overview: "o", sections: [] },
        "src/b.ts": { overview: "o", sections: [] },
      },
    };
    const result = sanitiseCodeLessonsArtifact(lessons, root);
    expect(Object.keys(result.files)).toEqual(["src/a.ts", "src/b.ts"]);
  });
});
