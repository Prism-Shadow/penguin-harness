/**
 * The isolated evaluation cell.
 *
 * - `inspectIsolation` offers Docker only when both the daemon and the eval image are present;
 *   bubblewrap is a diagnostic only, and there is no host fallback.
 * - The Docker plan is read-only, capability-free, bounded and mounts only the run's own roots.
 * - Given a working CLI that writes a file and reports `thread.started`, a run returns the
 *   session id, the final agent message, the artifact digest and the candidate Skill hashes,
 *   archives the raw JSONL, and deletes the workspace and the credential copy.
 * - Given the final message arrives as `event_msg`, it is still returned; given no agent message,
 *   `final_output` is omitted.
 * - Given a non-zero exit the status is failed; given no thread at all it throws
 *   `source_unavailable` instead of inventing an id.
 * - Given a deadline it kills the process tree, reports timeout, and still archives what it saw.
 * - A workspace path that resolves outside its root is refused.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { computeSkillBundleSha256, RsiError } from "@prismshadow/rsi-protocol";
import {
  collectArtifacts,
  collectWorkspaceDiff,
  DEFAULT_EVAL_IMAGE,
  dockerBackend,
  dockerEvalCommand,
  inspectIsolation,
  MAX_DIFF_FILE_BYTES,
  MAX_DIFF_TOTAL_BYTES,
  runEvaluation,
  sweepEvalCells,
  writeUnderRoot,
} from "../src/eval.js";
import { fixtureBackend } from "./fixtures/eval-fixture.js";
const dirs: string[] = [];

function scratch(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rsi-eval-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function request(overrides: Record<string, unknown> = {}) {
  return {
    case_id: "case-1",
    prompt: "Fix the test.",
    timeout_s: 10,
    async: false,
    workspace_files: [{ rel_path: "src/a.ts", encoding: "utf8" as const, content: "export {};" }],
    candidate_skills: [],
    ...overrides,
  };
}

describe("isolation probing", () => {
  it("prefers Docker and skips the bubblewrap probe once Docker answers", () => {
    expect(
      inspectIsolation({
        docker: () => true,
        bubblewrap: () => {
          throw new Error("the bubblewrap probe must not run");
        },
        image: () => true,
      }),
    ).toEqual({
      docker: true,
      bubblewrap: false,
      backend: "docker",
    });
    // Bubblewrap is reported as a diagnostic but this build has no backend for it.
    expect(inspectIsolation({ docker: () => false, bubblewrap: () => true })).toEqual({
      docker: false,
      bubblewrap: true,
      backend: null,
    });
    expect(inspectIsolation({ docker: () => false, bubblewrap: () => false })).toEqual({
      docker: false,
      bubblewrap: false,
      backend: null,
    });
  });

  it("does not offer Docker when the eval image is missing", () => {
    expect(inspectIsolation({ docker: () => true, image: () => false })).toEqual({
      docker: true,
      bubblewrap: false,
      backend: null,
    });
  });
});

describe("eval image configuration", () => {
  it("keeps the built-in image version in sync with the build version file", () => {
    const version = readFileSync(
      path.resolve(process.cwd(), "../../docker/rsi-codex-cell/VERSION"),
      "utf8",
    ).trim();
    expect(DEFAULT_EVAL_IMAGE).toBe(`rsi-codex-cell:${version}`);
  });

  it("uses the host uid on non-root POSIX and 65532 otherwise", () => {
    const plan = dockerBackend("img").command({ work: "w", home: "h", tmp: "t" });
    const userIndex = plan.args.indexOf("--user");
    const expected =
      process.platform !== "win32" && typeof process.getuid === "function" && process.getuid() !== 0
        ? `${process.getuid()}:${process.getgid?.() ?? 65532}`
        : "65532:65532";
    expect(plan.args[userIndex + 1]).toBe(expected);
    expect(dockerEvalCommand({ work: "w", home: "h", tmp: "t", user: "1000:1001" }).args).toContain(
      "1000:1001",
    );
  });
});

describe("docker plan", () => {
  it("locks down the container and mounts only the run's roots", () => {
    const plan = dockerEvalCommand({
      work: "C:\\state\\eval\\r1\\work",
      home: "C:\\state\\eval\\r1\\home",
      tmp: "C:\\state\\eval\\r1\\tmp",
    });
    expect(plan.command).toBe("docker");
    for (const flag of [
      "-i",
      "--rm",
      "--read-only",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--pids-limit=192",
    ]) {
      expect(plan.args).toContain(flag);
    }
    expect(plan.args.join(" ")).toContain("-v C:\\state\\eval\\r1\\work:/work");
    expect(plan.args.join(" ")).toContain("CODEX_HOME=/rsi/home");
    expect(plan.args.slice(-9)).toEqual([
      "exec",
      "--json",
      "--skip-git-repo-check",
      "--strict-config",
      "--sandbox",
      "danger-full-access",
      "-C",
      "/work",
      "-",
    ]);
  });
});

describe("a run", () => {
  it("returns the session, final output, artifacts and candidate hashes, then deletes the cell", async () => {
    const stateDir = scratch();
    const bundle = {
      name: "review-helper",
      kind: "skill" as const,
      content_sha256: "",
      files: [
        {
          rel_path: "SKILL.md",
          encoding: "utf8" as const,
          content: "---\nname: review-helper\n---\nbody\n",
        },
      ],
    };
    bundle.content_sha256 = computeSkillBundleSha256(
      bundle.files.map((f) => ({ rel_path: f.rel_path, bytes: Buffer.from(f.content, "utf8") })),
    );

    const result = await runEvaluation({
      stateDir,
      request: request({ candidate_skills: [bundle] }),
      backend: fixtureBackend("ok"),
      newRunId: () => "run-1",
    });

    expect(result).toMatchObject({
      status: "completed",
      session_id: "thr_mock",
      final_output: "mock final answer",
      candidate_hashes: { "review-helper": bundle.content_sha256 },
    });
    expect(result.duration_ms).toBeGreaterThanOrEqual(0);
    const artifact = result.artifacts.find((a) => a.rel_path === "out.txt");
    expect(artifact).toBeDefined();
    expect(artifact?.sha256).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(artifact?.bytes).toBeGreaterThan(0);
    expect(result.workspace_diff?.changed_paths).toContain("out.txt");
    expect(result.workspace_diff?.removed_paths).toEqual([]);
    expect(result.workspace_diff?.output_files[0]).toMatchObject({
      rel_path: "out.txt",
      encoding: "utf8",
    });

    const root = path.join(stateDir, "eval", "run-1");
    expect(existsSync(path.join(root, "archive", "run-1.jsonl"))).toBe(true);
    expect(existsSync(path.join(root, "archive", "run-1.result.json"))).toBe(true);
    expect(existsSync(path.join(root, "work"))).toBe(false);
    expect(existsSync(path.join(root, "home"))).toBe(false);
  });

  it("extracts an event_msg final answer", async () => {
    const result = await runEvaluation({
      stateDir: scratch(),
      request: request(),
      backend: fixtureBackend("event-msg"),
      newRunId: () => "run-event",
    });
    expect(result.final_output).toBe("event final answer");
  });

  it("omits final_output when the harness emits no agent message", async () => {
    const result = await runEvaluation({
      stateDir: scratch(),
      request: request(),
      backend: fixtureBackend("no-output"),
      newRunId: () => "run-no-output",
    });
    expect(result.final_output).toBeUndefined();
  });

  it("reports failed on a non-zero exit", async () => {
    const result = await runEvaluation({
      stateDir: scratch(),
      request: request(),
      backend: fixtureBackend("fail"),
      newRunId: () => "run-fail",
    });
    expect(result.status).toBe("failed");
    expect(result.session_id).toBe("thr_mock");
    expect(result.final_output).toBeUndefined();
  });

  it("refuses to invent a session id when no thread started", async () => {
    await expect(
      runEvaluation({
        stateDir: scratch(),
        request: request(),
        backend: fixtureBackend("no-thread"),
        newRunId: () => "run-none",
      }),
    ).rejects.toMatchObject({ code: "source_unavailable", phase: "eval" });
  });

  it("kills the tree at the deadline and reports timeout", async () => {
    const started = Date.now();
    const result = await runEvaluation({
      stateDir: scratch(),
      request: request({ timeout_s: 1 }),
      backend: fixtureBackend("hang"),
      newRunId: () => "run-hang",
    });
    expect(result.status).toBe("timeout");
    expect(result.session_id).toBe("thr_mock");
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});

describe("startup sweep", () => {
  it("removes a crashed cell's credential roots but keeps its archive", () => {
    const stateDir = scratch();
    const cell = path.join(stateDir, "eval", "r1");
    writeUnderRoot(cell, "work/out.txt", Buffer.from("x"));
    writeUnderRoot(cell, "home/auth.json", Buffer.from("{}"));
    writeUnderRoot(cell, "tmp/a", Buffer.from("x"));
    mkdirSync(path.join(cell, "archive"), { recursive: true });
    writeFileSync(path.join(cell, "archive", "r1.jsonl"), "{}\n");

    const orphan = path.join(stateDir, "eval", "r2");
    writeUnderRoot(orphan, "work/a.txt", Buffer.from("x"));

    expect(sweepEvalCells(stateDir)).toBe(1);
    expect(existsSync(path.join(cell, "work"))).toBe(false);
    expect(existsSync(path.join(cell, "home"))).toBe(false);
    expect(existsSync(path.join(cell, "tmp"))).toBe(false);
    expect(existsSync(path.join(cell, "archive", "r1.jsonl"))).toBe(true);
    expect(existsSync(orphan)).toBe(false);
  });
});

describe("workspace and artifact safety", () => {
  it("refuses a path that resolves outside the root", () => {
    const root = scratch();
    expect(() => writeUnderRoot(root, "../escape.txt", Buffer.from("x"))).toThrow(RsiError);
    expect(existsSync(path.join(root, "..", "escape.txt"))).toBe(false);
  });

  it("hashes files and skips tool metadata directories", () => {
    const root = scratch();
    writeUnderRoot(root, "a.txt", Buffer.from("hello"));
    writeUnderRoot(root, ".git/HEAD", Buffer.from("ref"));
    const artifacts = collectArtifacts(root);
    expect(artifacts.map((a) => a.rel_path)).toEqual(["a.txt"]);
    const expected = `sha256:${createHash("sha256").update("hello").digest("hex")}`;
    expect(artifacts[0]).toMatchObject({ bytes: 5, sha256: expected });
  });
});

describe("collectWorkspaceDiff", () => {
  const initial = (
    files: Array<{ rel_path: string; content: string; encoding?: "utf8" | "base64" }>,
  ) =>
    files.map((f) => ({
      rel_path: f.rel_path,
      encoding: f.encoding ?? ("utf8" as const),
      content: f.content,
    }));

  it("lists added, modified, and deleted paths with unchanged files omitted", () => {
    const root = scratch();
    const init = initial([
      { rel_path: "keep.txt", content: "same" },
      { rel_path: "gone.txt", content: "bye" },
      { rel_path: "edit.txt", content: "v1" },
    ]);
    writeUnderRoot(root, "keep.txt", Buffer.from("same"));
    writeUnderRoot(root, "edit.txt", Buffer.from("v2"));
    writeUnderRoot(root, "new.txt", Buffer.from("fresh"));
    const artifacts = collectArtifacts(root);
    const diff = collectWorkspaceDiff(root, init, artifacts);
    expect(diff.removed_paths).toEqual(["gone.txt"]);
    expect(diff.changed_paths).toEqual(["edit.txt", "new.txt"].sort());
    expect(diff.output_files.map((f) => f.rel_path).sort()).toEqual(["edit.txt", "new.txt"]);
    expect(diff.output_files.find((f) => f.rel_path === "edit.txt")).toMatchObject({
      encoding: "utf8",
      content: "v2",
    });
  });

  it("emits base64 for binary outputs", () => {
    const root = scratch();
    const bytes = Buffer.from([0xff, 0x00, 0xab]);
    writeUnderRoot(root, "bin.dat", bytes);
    const artifacts = collectArtifacts(root);
    const diff = collectWorkspaceDiff(root, [], artifacts);
    expect(diff.output_files[0]).toMatchObject({
      rel_path: "bin.dat",
      encoding: "base64",
      content: bytes.toString("base64"),
    });
  });

  it("truncates a single file above the per-file cap", () => {
    const root = scratch();
    const big = Buffer.alloc(MAX_DIFF_FILE_BYTES + 1, 0x61);
    writeUnderRoot(root, "big.bin", big);
    const artifacts = collectArtifacts(root);
    const diff = collectWorkspaceDiff(root, [], artifacts);
    expect(diff.output_files[0]).toMatchObject({
      rel_path: "big.bin",
      encoding: null,
      content: "",
      truncated: true,
      bytes: MAX_DIFF_FILE_BYTES + 1,
    });
  });

  it("truncates when the total encoded budget would be exceeded", () => {
    const root = scratch();
    const chunk = "a".repeat(40 * 1024);
    const paths = Array.from({ length: 14 }, (_, i) => `f${i + 1}.txt`);
    for (const rel of paths) writeUnderRoot(root, rel, Buffer.from(chunk));
    const artifacts = collectArtifacts(root);
    const diff = collectWorkspaceDiff(root, [], artifacts);
    const truncated = diff.output_files.filter((f) => f.truncated === true);
    const full = diff.output_files.filter((f) => f.truncated !== true);
    expect(full.length).toBeGreaterThan(0);
    expect(truncated.length).toBeGreaterThan(0);
    const encodedSum = full.reduce((sum, f) => sum + Buffer.byteLength(f.content, "utf8"), 0);
    expect(encodedSum).toBeLessThanOrEqual(MAX_DIFF_TOTAL_BYTES);
  });

  it("adds less than 50 ms latency on a 200-file fixture", () => {
    const root = scratch();
    const init = initial(
      Array.from({ length: 200 }, (_, i) => ({ rel_path: `files/${i}.txt`, content: `seed-${i}` })),
    );
    for (const file of init) {
      writeUnderRoot(
        root,
        file.rel_path,
        Buffer.from(file.content, file.encoding === "base64" ? "base64" : "utf8"),
      );
    }
    writeUnderRoot(root, "files/50.txt", Buffer.from("mutated"));
    writeUnderRoot(root, "files/199.txt", Buffer.from("mutated-too"));
    const artifacts = collectArtifacts(root);
    const started = performance.now();
    const diff = collectWorkspaceDiff(root, init, artifacts);
    const elapsed = performance.now() - started;
    expect(diff.changed_paths).toContain("files/50.txt");
    expect(elapsed).toBeLessThan(50);
  });
});
