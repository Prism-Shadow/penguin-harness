/**
 * The isolated evaluation cell.
 *
 * - `inspectIsolation` offers Docker, else bubblewrap, else nothing; there is no host fallback.
 * - The Docker plan is read-only, capability-free, bounded and mounts only the run's own roots.
 * - Given a working CLI that writes a file and reports `thread.started`, a run returns the
 *   session id, the artifact digest and the candidate Skill hashes, archives the raw JSONL, and
 *   deletes the workspace and the credential copy.
 * - Given a non-zero exit the status is failed; given no thread at all it throws
 *   `source_unavailable` instead of inventing an id.
 * - Given a deadline it kills the process tree, reports timeout, and still archives what it saw.
 * - A workspace path that resolves outside its root is refused.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { computeSkillBundleSha256, RsiError } from "@prismshadow/rsi-protocol";
import {
  collectArtifacts,
  dockerEvalCommand,
  inspectIsolation,
  runEvaluation,
  writeUnderRoot,
  type EvalBackend,
} from "../src/drivers/codex/eval.js";

const FIXTURE = path.resolve(import.meta.dirname, "fixtures", "eval", "fake-codex.mjs");
const dirs: string[] = [];

function scratch(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rsi-eval-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixtureBackend(mode: string): EvalBackend {
  return {
    kind: "docker",
    command: ({ work }) => ({
      command: process.execPath,
      args: [FIXTURE, work],
      env: { ...process.env, MOCK_EVAL_MODE: mode },
    }),
  };
}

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
  it("offers Docker first, then bubblewrap, then nothing", () => {
    expect(inspectIsolation({ docker: () => true, bubblewrap: () => true })).toEqual({
      docker: true,
      bubblewrap: true,
      backend: "docker",
    });
    expect(inspectIsolation({ docker: () => false, bubblewrap: () => true })).toEqual({
      docker: false,
      bubblewrap: true,
      backend: "bubblewrap",
    });
    expect(inspectIsolation({ docker: () => false, bubblewrap: () => false })).toEqual({
      docker: false,
      bubblewrap: false,
      backend: null,
    });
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
      "workspace-write",
      "-C",
      "/work",
      "-",
    ]);
  });
});

describe("a run", () => {
  it("returns the session, artifacts and candidate hashes, then deletes the cell", async () => {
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
      candidate_hashes: { "review-helper": bundle.content_sha256 },
    });
    expect(result.duration_ms).toBeGreaterThanOrEqual(0);
    const artifact = result.artifacts.find((a) => a.rel_path === "out.txt");
    expect(artifact).toBeDefined();
    expect(artifact?.sha256).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(artifact?.bytes).toBeGreaterThan(0);

    const root = path.join(stateDir, "eval", "run-1");
    expect(existsSync(path.join(root, "archive", "run-1.jsonl"))).toBe(true);
    expect(existsSync(path.join(root, "archive", "run-1.result.json"))).toBe(true);
    expect(existsSync(path.join(root, "work"))).toBe(false);
    expect(existsSync(path.join(root, "home"))).toBe(false);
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
