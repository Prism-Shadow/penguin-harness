/**
 * Behavioural scenarios for the read-only workspace inspection tools (`list_files`, `search_files`)
 * and their shared confinement, symlink, secret-store, approval, compaction, and prompt-cache rules.
 *
 * Scenarios:
 * - Given a workspace directory, when `list_files` runs without `glob`, then depth-1 entries are
 *   sorted deterministically with trailing `/` on directories and `.git` omitted; `depth: 2`
 *   includes nested entries up to depth 2.
 * - Given a `glob` (including brace expansion and directory-only trailing `/`), when `list_files`
 *   runs, then it walks the subtree, prunes non-matching directory prefixes, and returns matched
 *   relative paths.
 * - Given root and nested `.gitignore` rules (with `!` negation and directory-only patterns) plus
 *   `.git/info/exclude`, when `list_files` or `search_files` walks the workspace or a non-ignored
 *   subdirectory, then ignored entries are skipped; when `path` names an ignored directory or file
 *   directly, then that target is inspected.
 * - Given empty directories or zero-match globs with no caps hit, when `list_files` finishes, then
 *   it returns `[empty directory]` or `[no matching files]`.
 * - Given non-object JSON arguments, unrecognized argument names (`file_path`), invalid parameter
 *   types, regular file paths on `list_files`, or missing paths, when `list_files` or
 *   `search_files` runs, then validation fails before touching the filesystem, regular files point
 *   `list_files` callers to `read_file`, and missing-path hints omit `.vault.toml` and
 *   `.project_config.toml` (lexically and through symlinks).
 * - Given `limit`, `maxInspectedEntries`, `maxVisitedDirs`, or `maxOutputLength` caps on
 *   `list_files`, when any cap stops listing early (including zero matches so far), then an
 *   explicit partial-coverage footer names the cap hit instead of `[no matching files]`.
 * - Given LF, CRLF, multi-byte UTF-8, overlong minified lines, and lines straddling 256 KiB chunk
 *   boundaries, when `search_files` runs in regex or `literal: true` mode on a directory or single
 *   file, then matches render as `path:line: content` or `line: content` with 1-based line numbers
 *   matching `read_file` and clipped match windows.
 * - Given binary files (containing NUL bytes) and FIFO special files, when `search_files` walks a
 *   directory vs targets them directly, then directory walks skip them cleanly while direct calls
 *   reject them with `fatal` guidance.
 * - Given invalid regex syntax, static ReDoS patterns (`(a+)+`, `(a|a)+`, `(a?)+`, `(a+)\1+`,
 *   overlong patterns), or a runtime VM timeout, when `search_files` runs, then upfront checks fail
 *   before touching the filesystem and runtime timeouts terminate cleanly within milliseconds.
 * - Given exhaustive zero-match searches vs early stops on `limit`, `maxInspectedEntries`,
 *   `maxVisitedDirs`, `maxFileBytes`, `maxTotalBytes`, or `maxOutputLength`, when `search_files`
 *   finishes, then bare `[no matches]` appears only on exhaustive scans and every cap stop reports
 *   partial coverage naming the cap(s) hit.
 * - Given escaping symlinks, self-referential symlink loops, broken links, and sibling aliases
 *   (`aaa_link -> zzz_real`), when `list_files` and `search_files` run in-process and inside the
 *   confined `SandboxedFsHost` worker, then escaping/cyclic/broken/duplicate links are skipped
 *   without error and real sibling directories preserve their canonical paths.
 * - Given `.vault.toml` and `.project_config.toml` in mixed case and behind symlinks, when
 *   `list_files`, `search_files`, or `read_file` runs, then direct calls refuse them and walks and
 *   missing-path hints skip them silently.
 * - Given unavailable required confinement (`confineSpawn` throwing) or active worker confinement
 *   with concurrent operations, when one `search_files` call aborts via `AbortSignal`, then
 *   unavailable confinement fails closed and per-call cancellation stops only the aborted search
 *   without killing sibling operations on the shared worker.
 * - Given duplicate built-in names in config, compaction tool gating, cross-Agent subagents under
 *   `read-only` / `deny-all` approval, and mid-context approval switches, when a Session runs,
 *   then duplicate names deduplicate across schema/permission/dispatch, compaction keeps `list_files`
 *   and `search_files` gated while leaving advertised schemas warm, cross-Agent subagents evaluate
 *   permissions against the child Agent's effective tool definition, and approval switches preserve
 *   the wire tool prefix byte for byte.
 */
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toolCall, userText } from "@prismshadow/amsp/records";
import type { ApprovalDecision, AmspRecord, ToolCallPayload } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import { SandboxedFsHost, fsWorkerArgv } from "../src/environment/tools/fs-worker.js";
import { localFsPort } from "../src/environment/tools/fs-port.js";
import type { InspectionLimits } from "../src/environment/tools/inspection-ops.js";
import { LIST_FILES_NAME, createListFilesTool } from "../src/environment/tools/list-files.js";
import { READ_FILE_NAME } from "../src/environment/tools/read-file.js";
import { SEARCH_FILES_NAME, createSearchFilesTool } from "../src/environment/tools/search-files.js";
import { Session, defaultSystemConfig } from "../src/index.js";
import { compactionToolGate } from "../src/internal/compaction-tool-gate.js";
import type {
  ApproveFn,
  SpawnConfiner,
  SubagentRunner,
  ToolDefinitionConfig,
} from "../src/interfaces/index.js";
import {
  CHILD_SESSION_ID,
  META,
  collect,
  diagnoseSeries,
  formatDiagnostics,
  modelConfig,
  recordingModel,
} from "./helpers/prompt-cache/index.js";

const confining: SpawnConfiner = (argv) => ({
  argv: [...argv],
  env: { PENGUIN_TEST_INSPECTION_WORKER: "1" },
});

function defaultToolDef(
  name: string,
  over: Partial<ToolDefinitionConfig> = {},
): ToolDefinitionConfig {
  const base = defaultSystemConfig().tools!.builtin!.find((t) => t.name === name)!;
  return { ...structuredClone(base), ...over };
}

async function runEnvTool(
  env: Environment,
  name: string,
  rawOrObj: string | Record<string, unknown>,
  signal?: AbortSignal,
): Promise<{ output: string; status: string | undefined }> {
  const argsStr = typeof rawOrObj === "string" ? rawOrObj : JSON.stringify(rawOrObj);
  const call = toolCall({ name, arguments: argsStr, toolCallId: `tc-${name}` });
  let output = "";
  let status: string | undefined;
  for await (const msg of env.executeTool({
    toolCall: call,
    ...(signal ? { signal } : {}),
  })) {
    const p = msg.payload as { type?: string; output?: string; status?: string };
    if (p.type === "tool_call_output") {
      output = p.output ?? "";
      status = p.status;
    }
  }
  return { output, status };
}

async function runDirectTool(
  tool: ReturnType<typeof createListFilesTool>,
  args: unknown,
  workspaceDir: string,
  fs = localFsPort,
  signal?: AbortSignal,
): Promise<{ output: string; status: string }> {
  let output = "";
  const gen = tool.execute(args as Record<string, unknown>, {
    workspaceDir,
    toolCallId: "direct-1",
    fs,
    ...(signal ? { signal } : {}),
  });
  for (;;) {
    const step = await gen.next();
    if (step.done) {
      return { output, status: step.value?.status ?? "completed" };
    }
    const p = step.value.payload as { output?: string };
    if (p.output) output += p.output;
  }
}

describe("list_files and search_files", () => {
  let tmp: string;
  let outside: string;
  const cleanups: Array<() => Promise<void> | void> = [];

  beforeEach(async () => {
    tmp = await realpath(await mkdtemp(path.join(tmpdir(), "penguin-inspect-ws-")));
    outside = await realpath(await mkdtemp(path.join(tmpdir(), "penguin-inspect-out-")));
  });

  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
    await rm(tmp, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  function makeEnv(opts: { confined?: boolean; maxOutputLength?: number } = {}): Environment {
    const over =
      opts.maxOutputLength !== undefined ? { maxOutputLength: opts.maxOutputLength } : {};
    const env = new Environment({
      workspaceDir: tmp,
      toolConfig: {
        customTools: [
          defaultToolDef(READ_FILE_NAME),
          defaultToolDef(LIST_FILES_NAME, over),
          defaultToolDef(SEARCH_FILES_NAME, over),
        ],
        mcpServers: [],
      },
      ...(opts.confined ? { confineSpawn: () => confining } : {}),
    });
    cleanups.push(() => env.dispose());
    return env;
  }

  it.each([false, true])(
    "lists depth-1 and depth-bounded entries deterministically and skips .git (confined=%s)",
    async (confined) => {
      await mkdir(path.join(tmp, ".git", "objects"), { recursive: true });
      await writeFile(path.join(tmp, ".git", "HEAD"), "ref: refs/heads/main\n");
      await mkdir(path.join(tmp, "src", "nested"), { recursive: true });
      await writeFile(path.join(tmp, "README.md"), "# hi\n");
      await writeFile(path.join(tmp, "a.ts"), "export const a = 1;\n");
      await writeFile(path.join(tmp, "src", "index.ts"), "export * from './nested/b.js';\n");
      await writeFile(path.join(tmp, "src", "nested", "b.ts"), "export const b = 2;\n");
      // Worktree `.git` file inside a subfolder is also skipped.
      await mkdir(path.join(tmp, "subwt"));
      await writeFile(path.join(tmp, "subwt", ".git"), "gitdir: /elsewhere\n");
      await writeFile(path.join(tmp, "subwt", "ok.txt"), "ok\n");

      const env = makeEnv({ confined });
      const depth1 = await runEnvTool(env, LIST_FILES_NAME, {});
      expect(depth1.status).toBe("completed");
      expect(depth1.output.split("\n")).toEqual(["README.md", "a.ts", "src/", "subwt/"]);

      const depth2 = await runEnvTool(env, LIST_FILES_NAME, { depth: 2 });
      expect(depth2.status).toBe("completed");
      expect(depth2.output.split("\n")).toEqual([
        "README.md",
        "a.ts",
        "src/",
        "src/index.ts",
        "src/nested/",
        "subwt/",
        "subwt/ok.txt",
      ]);
    },
  );

  it("matches globs across the subtree with brace expansion and directory-only patterns", async () => {
    await mkdir(path.join(tmp, "packages", "core", "src"), { recursive: true });
    await mkdir(path.join(tmp, "packages", "web", "src"), { recursive: true });
    await mkdir(path.join(tmp, "docs"), { recursive: true });
    await writeFile(path.join(tmp, "packages", "core", "src", "a.ts"), "1\n");
    await writeFile(path.join(tmp, "packages", "web", "src", "b.tsx"), "2\n");
    await writeFile(path.join(tmp, "docs", "guide.md"), "3\n");

    const env = makeEnv();
    const codeOnly = await runEnvTool(env, LIST_FILES_NAME, {
      glob: "packages/**/*.{ts,tsx}",
    });
    expect(codeOnly.status).toBe("completed");
    expect(codeOnly.output.split("\n")).toEqual([
      "packages/core/src/a.ts",
      "packages/web/src/b.tsx",
    ]);

    const dirsOnly = await runEnvTool(env, LIST_FILES_NAME, { glob: "packages/*/" });
    expect(dirsOnly.status).toBe("completed");
    expect(dirsOnly.output.split("\n")).toEqual(["packages/core/", "packages/web/"]);
  });

  it.each([false, true])(
    "honors root/nested .gitignore and .git/info/exclude by default, while allowing direct path targeting of ignored targets (confined=%s)",
    async (confined) => {
      await mkdir(path.join(tmp, ".git", "info"), { recursive: true });
      await writeFile(path.join(tmp, ".git", "info", "exclude"), "*.secret-local\n");
      await writeFile(
        path.join(tmp, ".gitignore"),
        ["# build & deps", "node_modules/", "dist/", "*.log", "!important.log"].join("\n"),
      );
      await mkdir(path.join(tmp, "node_modules", "pkg"), { recursive: true });
      await writeFile(path.join(tmp, "node_modules", "pkg", "index.js"), "needle\n");
      await mkdir(path.join(tmp, "dist"), { recursive: true });
      await writeFile(path.join(tmp, "dist", "bundle.js"), "const needle = 42;\n");
      await mkdir(path.join(tmp, "packages", "app"), { recursive: true });
      await writeFile(path.join(tmp, "packages", "app", ".gitignore"), "generated/\n");
      await mkdir(path.join(tmp, "packages", "app", "generated"), { recursive: true });
      await writeFile(path.join(tmp, "packages", "app", "generated", "gen.ts"), "needle\n");
      await writeFile(path.join(tmp, "packages", "app", "debug.log"), "needle\n");
      await writeFile(path.join(tmp, "packages", "app", "important.log"), "needle kept\n");
      await writeFile(path.join(tmp, "packages", "app", "skip.secret-local"), "needle\n");
      await writeFile(path.join(tmp, "packages", "app", "main.ts"), "const needle = 1;\n");

      const env = makeEnv({ confined });

      // Workspace walk skips dist/, node_modules/, *.log (except !important.log), generated/, and .git/info/exclude.
      const listed = await runEnvTool(env, LIST_FILES_NAME, { glob: "**/*" });
      expect(listed.output.split("\n")).toEqual([
        ".gitignore",
        "packages/",
        "packages/app/",
        "packages/app/.gitignore",
        "packages/app/important.log",
        "packages/app/main.ts",
      ]);

      // Subdirectory walk (`packages/app`) still inherits workspace-root `.gitignore` (`*.log` / `!important.log`).
      const subSearch = await runEnvTool(env, SEARCH_FILES_NAME, {
        pattern: "needle",
        path: "packages/app",
      });
      expect(subSearch.output.split("\n")).toEqual([
        "important.log:1: needle kept",
        "main.ts:1: const needle = 1;",
      ]);

      // Naming an ignored directory (`dist`) or ignored file (`dist/bundle.js`) directly inspects it!
      const directIgnoredDir = await runEnvTool(env, LIST_FILES_NAME, { path: "dist" });
      expect(directIgnoredDir.status).toBe("completed");
      expect(directIgnoredDir.output).toBe("bundle.js");

      const directIgnoredSearch = await runEnvTool(env, SEARCH_FILES_NAME, {
        pattern: "needle",
        path: "dist",
      });
      expect(directIgnoredSearch.status).toBe("completed");
      expect(directIgnoredSearch.output).toBe("bundle.js:1: const needle = 42;");

      const directIgnoredFile = await runEnvTool(env, SEARCH_FILES_NAME, {
        pattern: "needle",
        path: "dist/bundle.js",
      });
      expect(directIgnoredFile.status).toBe("completed");
      expect(directIgnoredFile.output).toBe("1: const needle = 42;");
    },
  );

  it("returns [empty directory] and [no matching files] only when no cap stopped the walk", async () => {
    await mkdir(path.join(tmp, "empty"));
    await writeFile(path.join(tmp, "only.txt"), "hello\n");
    const env = makeEnv();

    const emptyRes = await runEnvTool(env, LIST_FILES_NAME, { path: "empty" });
    expect(emptyRes).toEqual({ status: "completed", output: "[empty directory]" });

    const noGlobMatch = await runEnvTool(env, LIST_FILES_NAME, { glob: "**/*.rs" });
    expect(noGlobMatch).toEqual({ status: "completed", output: "[no matching files]" });
  });

  it("rejects non-object JSON, unknown keys, and invalid types before touching the filesystem, and guides regular files to read_file", async () => {
    await writeFile(path.join(tmp, "plain.txt"), "hi\n");
    let confinerAsked = 0;
    const env = new Environment({
      workspaceDir: tmp,
      toolConfig: {
        customTools: [defaultToolDef(LIST_FILES_NAME), defaultToolDef(SEARCH_FILES_NAME)],
        mcpServers: [],
      },
      confineSpawn: () => {
        confinerAsked += 1;
        throw new Error("sandbox backend unavailable");
      },
    });
    cleanups.push(() => env.dispose());

    // Non-object JSON payloads fail upfront without consulting `confineSpawn`.
    for (const raw of ["[]", "123", "null", '"str"']) {
      const res = await runEnvTool(env, LIST_FILES_NAME, raw);
      expect(res.status).toBe("fatal");
      expect(res.output).toContain("arguments must be a JSON object");
    }
    // Unrecognized key (`file_path` typo) and bad parameter types fail before touching `fs`.
    const wrongKey = await runEnvTool(env, LIST_FILES_NAME, { file_path: "src" });
    expect(wrongKey.status).toBe("fatal");
    expect(wrongKey.output).toContain("Not a parameter of list_files: file_path");

    const badDepth = await runEnvTool(env, LIST_FILES_NAME, { depth: 0 });
    expect(badDepth.status).toBe("fatal");
    expect(badDepth.output).toContain('argument "depth" is invalid');

    const badLimit = await runEnvTool(env, LIST_FILES_NAME, { limit: "10" as unknown as number });
    expect(badLimit.status).toBe("fatal");
    expect(badLimit.output).toContain('argument "limit" is invalid');

    const dirOnlySearchGlob = await runEnvTool(env, SEARCH_FILES_NAME, {
      pattern: "x",
      glob: "src/",
    });
    expect(dirOnlySearchGlob.status).toBe("fatal");
    expect(dirOnlySearchGlob.output).toContain('glob ending with "/"');

    expect(confinerAsked).toBe(0);

    // Passing a regular file to `list_files` directs the model to `read_file`.
    const normalEnv = makeEnv();
    const fileOnList = await runEnvTool(normalEnv, LIST_FILES_NAME, { path: "plain.txt" });
    expect(fileOnList.status).toBe("fatal");
    expect(fileOnList.output).toContain("read_file");
  });

  it("reports partial coverage on list_files whenever limit, entry, directory, or output caps stop the walk early", async () => {
    await mkdir(path.join(tmp, "d1"));
    await mkdir(path.join(tmp, "d2"));
    await writeFile(path.join(tmp, "a.ts"), "1\n");
    await writeFile(path.join(tmp, "b.ts"), "2\n");
    await writeFile(path.join(tmp, "d1", "c.ts"), "3\n");
    await writeFile(path.join(tmp, "d2", "e.ts"), "4\n");

    const def = defaultToolDef(LIST_FILES_NAME);

    // Exact match count == limit (2 files match `*.ts` at root): NOT marked partial!
    const exact = await runDirectTool(createListFilesTool(def), { glob: "*.ts", limit: 2 }, tmp);
    expect(exact.output).toBe("a.ts\nb.ts");

    // 3rd match triggers `limit` partial note.
    const limited = await runDirectTool(
      createListFilesTool(def),
      { glob: "**/*.ts", limit: 2 },
      tmp,
    );
    expect(limited.output).toContain("a.ts\nb.ts\n[partial listing: showing 2 entries");
    expect(limited.output).toContain("the entry limit (2)");

    // Entry cap hit with zero glob matches so far must NEVER return `[no matching files]`.
    const entryCappedZero = await runDirectTool(
      createListFilesTool(def, undefined, { maxInspectedEntries: 2 }),
      { glob: "**/*.py" },
      tmp,
    );
    expect(entryCappedZero.output).not.toContain("[no matching files]");
    expect(entryCappedZero.output).toContain("[partial listing: showing 0 entries");
    expect(entryCappedZero.output).toContain("inspected-entry cap");

    // Visited-directory cap hit.
    const dirCapped = await runDirectTool(
      createListFilesTool(def, undefined, { maxVisitedDirs: 2 }),
      { glob: "**/*.ts" },
      tmp,
    );
    expect(dirCapped.output).toContain("visited-directory cap");

    // Output budget smaller than the joined entries trims cleanly while keeping the partial note intact.
    for (let i = 0; i < 30; i += 1) {
      await writeFile(path.join(tmp, `extra-module-${i}.ts`), "export {};\n");
    }
    const smallBudgetDef = defaultToolDef(LIST_FILES_NAME, { maxOutputLength: 265 });
    const budgetCapped = await runDirectTool(
      createListFilesTool(smallBudgetDef),
      { glob: "**/*.ts" },
      tmp,
    );
    expect(budgetCapped.output.length).toBeLessThanOrEqual(265);
    expect(budgetCapped.output).toContain("the output length limit");
  });

  it("scans logical UTF-8 lines across 256 KiB chunk boundaries, strips CRLF, and clips overlong matched lines", async () => {
    // Line 1 is 300 KiB (> 256 KiB chunk size) with multi-byte UTF-8 straddling byte 262,144 and
    // the search target near the end of line 1; line 2 uses CRLF.
    const prefix = "x".repeat(262_142) + "🎉"; // 262,142 + 4 = 262,146 bytes (crosses 262,144!)
    const line1 = `${prefix}_CHUNK_TARGET_END`;
    const content = `${line1}\r\nsecond line with LITERAL(a+b)\r\n`;
    await writeFile(path.join(tmp, "big-line.txt"), content, "utf8");

    const env = makeEnv();
    const chunkHit = await runEnvTool(env, SEARCH_FILES_NAME, {
      pattern: "🎉_CHUNK_TARGET_END$",
    });
    expect(chunkHit.status).toBe("completed");
    expect(chunkHit.output).toContain("big-line.txt:1: …");
    expect(chunkHit.output).toContain("🎉_CHUNK_TARGET_END");
    expect(chunkHit.output.length).toBeLessThan(700);

    const literalHit = await runEnvTool(env, SEARCH_FILES_NAME, {
      pattern: "LITERAL(a+b)",
      path: "big-line.txt",
      literal: true,
    });
    expect(literalHit.status).toBe("completed");
    // Single-file format is `line: content` with `\r` stripped, matching `read_file` line numbering.
    expect(literalHit.output).toBe("2: second line with LITERAL(a+b)");
  });

  it("skips binary files and FIFOs during directory searches, and rejects them with guidance on direct calls", async () => {
    await writeFile(path.join(tmp, "text.txt"), "find_me here\n");
    await writeFile(path.join(tmp, "bin.dat"), Buffer.from("find_me\0binary\n", "utf8"));

    let hasFifo = false;
    const fifoPath = path.join(tmp, "named.pipe");
    if (process.platform !== "win32") {
      const mk = spawnSync("mkfifo", [fifoPath]);
      hasFifo = mk.status === 0;
    }

    const env = makeEnv();
    const dirRes = await runEnvTool(env, SEARCH_FILES_NAME, { pattern: "find_me" });
    expect(dirRes.status).toBe("completed");
    expect(dirRes.output).toBe("text.txt:1: find_me here");

    const singleBin = await runEnvTool(env, SEARCH_FILES_NAME, {
      pattern: "find_me",
      path: "bin.dat",
    });
    expect(singleBin.status).toBe("fatal");
    expect(singleBin.output).toContain("binary file");

    if (hasFifo) {
      const singleFifo = await runEnvTool(env, SEARCH_FILES_NAME, {
        pattern: "find_me",
        path: "named.pipe",
      });
      expect(singleFifo.status).toBe("fatal");
      expect(singleFifo.output).toContain("not a regular file");
    }
  });

  it("rejects invalid and ReDoS-prone regexes before touching the filesystem, and bounds VM execution time", async () => {
    await writeFile(path.join(tmp, "sample.txt"), `${"a".repeat(500)}!\n`);
    let touchedFs = false;
    const trackingFs = {
      ...localFsPort,
      get sandboxed() {
        touchedFs = true;
        return false;
      },
    };
    const def = defaultToolDef(SEARCH_FILES_NAME);
    const tool = createSearchFilesTool(def);

    const badPatterns = [
      "[unclosed",
      "(a+)+$",
      "([a-z]*)*$",
      "(a|a)+$",
      "(a?)+$",
      "(a+)\\1+$",
      "a".repeat(1005),
    ];
    for (const pattern of badPatterns) {
      const res = await runDirectTool(tool, { pattern }, tmp, trackingFs);
      expect(res.status, pattern).toBe("fatal");
      expect(res.output, pattern).toContain('argument "pattern" is invalid');
    }
    expect(touchedFs).toBe(false);

    // Literal mode searches ReDoS-shaped strings safely as plain text.
    await writeFile(path.join(tmp, "lit.txt"), "pattern is (a+)+$ literally\n");
    const litOk = await runDirectTool(tool, { pattern: "(a+)+$", literal: true }, tmp);
    expect(litOk.status).toBe("completed");
    expect(litOk.output).toBe("lit.txt:1: pattern is (a+)+$ literally");
  });

  it.each([false, true])(
    "never emits bare [no matches] when any entry, directory, per-file byte, or aggregate byte cap stops search_files early (confined=%s)",
    async (confined) => {
      await mkdir(path.join(tmp, "sub1"));
      await mkdir(path.join(tmp, "sub2"));
      await writeFile(path.join(tmp, "a.txt"), "alpha line\n".repeat(30)); // 330 bytes
      await writeFile(path.join(tmp, "sub1", "b.txt"), "beta line\n".repeat(30));
      await writeFile(path.join(tmp, "sub2", "c.txt"), "gamma line\n");

      const host = confined ? new SandboxedFsHost() : null;
      if (host) cleanups.push(() => host.dispose());
      const fs = host
        ? host.portFor(confining(fsWorkerArgv(), { cwd: tmp, workspaceDir: tmp }))
        : localFsPort;
      const def = defaultToolDef(SEARCH_FILES_NAME);

      const runWithLimits = (args: Record<string, unknown>, limits?: InspectionLimits) =>
        runDirectTool(createSearchFilesTool(def, undefined, limits), args, tmp, fs);

      // Exhaustive zero-match scan -> bare `[no matches]`.
      const exhaustive = await runWithLimits({ pattern: "absent_token" });
      expect(exhaustive).toEqual({ status: "completed", output: "[no matches]" });

      // Per-file size cap hit with 0 matches -> explicit partial-coverage footer, NOT `[no matches]`.
      const perFileCap = await runWithLimits({ pattern: "absent_token" }, { maxFileBytes: 100 });
      expect(perFileCap.status).toBe("completed");
      expect(perFileCap.output).not.toBe("[no matches]");
      expect(perFileCap.output).toContain("per-file size cap (100 bytes) truncated");

      // Aggregate total scanned-byte cap hit with 0 matches -> explicit partial-coverage footer.
      const totalByteCap = await runWithLimits({ pattern: "absent_token" }, { maxTotalBytes: 200 });
      expect(totalByteCap.output).not.toBe("[no matches]");
      expect(totalByteCap.output).toContain("aggregate scanned-byte cap (200 bytes) reached");

      // Inspected-entry cap hit with 0 matches -> explicit partial-coverage footer.
      const entryCap = await runWithLimits({ pattern: "absent_token" }, { maxInspectedEntries: 1 });
      expect(entryCap.output).not.toBe("[no matches]");
      expect(entryCap.output).toContain("inspected-entry cap");

      // Visited-directory cap hit with 0 matches -> explicit partial-coverage footer.
      const dirCap = await runWithLimits({ pattern: "absent_token" }, { maxVisitedDirs: 1 });
      expect(dirCap.output).not.toBe("[no matches]");
      expect(dirCap.output).toContain("visited-directory cap");

      // Match limit hit -> shows `limit` matches + partial footer.
      const matchCap = await runWithLimits({ pattern: "alpha", limit: 2 });
      expect(matchCap.output.split("\n")).toHaveLength(3);
      expect(matchCap.output).toContain("match limit (2) reached");
    },
  );

  it.each([false, true])(
    "contains symlinks within the canonical inspection root and skips broken, cyclic, and duplicate-alias links (confined=%s)",
    async (confined) => {
      await writeFile(path.join(outside, "outside-secret.txt"), "OUTSIDE_LEAK\n");
      await mkdir(path.join(outside, "outside-dir"));
      await writeFile(path.join(outside, "outside-dir", "escape.txt"), "OUTSIDE_LEAK\n");

      await mkdir(path.join(tmp, "zzz_real"));
      await writeFile(path.join(tmp, "zzz_real", "inside.txt"), "INSIDE_OK\n");

      // Escaping file & directory symlinks, broken symlink, self-cycle, and earlier sibling alias.
      await symlink(path.join(outside, "outside-secret.txt"), path.join(tmp, "escape-file.txt"));
      await symlink(path.join(outside, "outside-dir"), path.join(tmp, "escape-dir"));
      await symlink(path.join(tmp, "missing-target"), path.join(tmp, "broken-link"));
      await symlink(tmp, path.join(tmp, "zzz_real", "loop-root"));
      await symlink(path.join(tmp, "zzz_real"), path.join(tmp, "aaa_alias"));

      const env = makeEnv({ confined });
      const listed = await runEnvTool(env, LIST_FILES_NAME, { glob: "**/*" });
      expect(listed.status).toBe("completed");
      expect(listed.output.split("\n")).toEqual(["zzz_real/", "zzz_real/inside.txt"]);

      const searched = await runEnvTool(env, SEARCH_FILES_NAME, { pattern: "LEAK|INSIDE_OK" });
      expect(searched.status).toBe("completed");
      expect(searched.output).toBe("zzz_real/inside.txt:1: INSIDE_OK");
    },
  );

  it.each([false, true])(
    "enforces case-insensitive .vault.toml and .project_config.toml guards across direct calls, walks, symlinks, and missing-path hints (confined=%s)",
    async (confined) => {
      await writeFile(path.join(tmp, ".vault.toml"), 'API_KEY = "top-secret"\n');
      await writeFile(path.join(tmp, ".Project_Config.toml"), 'token = "top-secret"\n');
      await mkdir(path.join(tmp, "sub"));
      await writeFile(path.join(tmp, "sub", ".VAULT.TOML"), 'NESTED = "top-secret"\n');
      await writeFile(path.join(tmp, "visible.toml"), 'ok = "public"\n');
      await symlink(path.join(tmp, ".vault.toml"), path.join(tmp, "alias-vault.txt"));

      const env = makeEnv({ confined });

      // Walks skip all secret-store files and symlink aliases silently.
      const listed = await runEnvTool(env, LIST_FILES_NAME, { glob: "**/*" });
      expect(listed.output.split("\n")).toEqual(["sub/", "visible.toml"]);

      const searched = await runEnvTool(env, SEARCH_FILES_NAME, { pattern: "top-secret|public" });
      expect(searched.output).toBe('visible.toml:1: ok = "public"');

      // Direct calls on lexical, mixed-case, or symlinked secret stores are refused.
      for (const secretTarget of [".vault.toml", ".Project_Config.toml", "alias-vault.txt"]) {
        const sRes = await runEnvTool(env, SEARCH_FILES_NAME, {
          pattern: "secret",
          path: secretTarget,
        });
        expect(sRes.status).toBe("fatal");
        expect(sRes.output).toContain("holds the user's secrets");

        const lRes = await runEnvTool(env, LIST_FILES_NAME, { path: secretTarget });
        expect(lRes.status).toBe("fatal");
        expect(lRes.output).toContain("holds the user's secrets");

        const rRes = await runEnvTool(env, READ_FILE_NAME, { file_path: secretTarget });
        expect(rRes.status).toBe("fatal");
        expect(rRes.output).toContain("holds the user's secrets");
      }

      // Missing-path hints omit `.vault.toml`, `.Project_Config.toml`, and `alias-vault.txt`!
      const missingList = await runEnvTool(env, LIST_FILES_NAME, { path: ".vault-typo" });
      expect(missingList.status).toBe("fatal");
      expect(missingList.output).toContain("visible.toml");
      expect(missingList.output).not.toContain(".vault.toml");
      expect(missingList.output).not.toContain(".Project_Config");
      expect(missingList.output).not.toContain("alias-vault");

      const missingRead = await runEnvTool(env, READ_FILE_NAME, { file_path: ".vault-typo" });
      expect(missingRead.status).toBe("fatal");
      expect(missingRead.output).not.toContain(".vault.toml");
      expect(missingRead.output).not.toContain(".Project_Config");
      expect(missingRead.output).not.toContain("alias-vault");
    },
  );

  it("fails closed when required sandbox confinement is unavailable, and attributes sandbox EACCES errors", async () => {
    await writeFile(path.join(tmp, "a.txt"), "hello\n");
    const unavailableEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: {
        customTools: [defaultToolDef(LIST_FILES_NAME), defaultToolDef(SEARCH_FILES_NAME)],
        mcpServers: [],
      },
      confineSpawn: () => () => {
        throw new Error("sandbox: no backend available on this host");
      },
    });
    cleanups.push(() => unavailableEnv.dispose());

    const listFail = await runEnvTool(unavailableEnv, LIST_FILES_NAME, {});
    expect(listFail.status).toBe("fatal");
    expect(listFail.output).toContain("no backend available");

    const searchFail = await runEnvTool(unavailableEnv, SEARCH_FILES_NAME, { pattern: "hello" });
    expect(searchFail.status).toBe("fatal");
    expect(searchFail.output).toContain("no backend available");

    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      const masked = path.join(tmp, "masked-dir");
      await mkdir(masked);
      await writeFile(path.join(masked, "secret.txt"), "masked\n");
      await chmod(masked, 0o000);
      try {
        const confinedEnv = makeEnv({ confined: true });
        // Direct inspection of unreadable/masked root fails closed naming the sandbox.
        const directMasked = await runEnvTool(confinedEnv, LIST_FILES_NAME, { path: "masked-dir" });
        expect(directMasked.status).toBe("fatal");
        expect(directMasked.output).toContain("refused by this session's sandbox");

        // Workspace walk skips unreadable masked descendant without failing the outer walk, and notes skipped dir.
        const outerWalk = await runEnvTool(confinedEnv, SEARCH_FILES_NAME, {
          pattern: "hello|masked",
        });
        expect(outerWalk.status).toBe("completed");
        expect(outerWalk.output).toContain("a.txt:1: hello");
        expect(outerWalk.output).toContain("1 unreadable directory skipped");
      } finally {
        await chmod(masked, 0o755);
      }
    }
  });

  it("cancels an aborted search on the shared confined worker without killing concurrent operations", async () => {
    for (let i = 0; i < 40; i += 1) {
      await writeFile(
        path.join(tmp, `f-${String(i).padStart(2, "0")}.txt`),
        "line content\n".repeat(200),
      );
    }
    const env = makeEnv({ confined: true });
    // Warm the shared confined worker first.
    expect((await runEnvTool(env, LIST_FILES_NAME, {})).status).toBe("completed");

    const abortCtrl = new AbortController();
    const siblingPromise = runEnvTool(env, READ_FILE_NAME, { file_path: "f-00.txt", limit: 2 });
    const searchPromise = runEnvTool(
      env,
      SEARCH_FILES_NAME,
      { pattern: "content" },
      abortCtrl.signal,
    );
    abortCtrl.abort();

    const [sibling, abortedSearch] = await Promise.all([siblingPromise, searchPromise]);
    expect(abortedSearch.status).toBe("aborted");
    expect(sibling.status).toBe("completed");
    expect(sibling.output).toContain("1\tline content");
  });

  it("deduplicates duplicate built-in tool entries across listTools, toolPermission, and executeTool", async () => {
    await writeFile(path.join(tmp, "item.txt"), "ok\n");
    const env = new Environment({
      workspaceDir: tmp,
      toolConfig: {
        customTools: [
          defaultToolDef(LIST_FILES_NAME, { description: "first", permission: "r" }),
          defaultToolDef(LIST_FILES_NAME, { description: "second", permission: "rw" }),
        ],
        mcpServers: [],
      },
    });
    cleanups.push(() => env.dispose());

    const listed = await env.listTools();
    expect(listed).toHaveLength(1);
    expect(listed[0]!.description).toBe("second");
    expect(env.toolPermission(LIST_FILES_NAME)).toBe("rw");
    const ran = await runEnvTool(env, LIST_FILES_NAME, {});
    expect(ran).toEqual({ status: "completed", output: "item.txt" });
  });

  it("gates list_files and search_files during context compaction summarization", () => {
    const gate = compactionToolGate(path.join(tmp, "scratchpad"));
    const mk = (name: string, args: Record<string, unknown>) =>
      toolCall({
        name,
        arguments: JSON.stringify(args),
        toolCallId: `c-${name}`,
      }) as AmspRecord<ToolCallPayload>;

    expect(gate(mk(READ_FILE_NAME, { file_path: "a.txt" })).allow).toBe(true);
    expect(gate(mk(LIST_FILES_NAME, {})).allow).toBe(false);
    expect(gate(mk(SEARCH_FILES_NAME, { pattern: "x" })).allow).toBe(false);
  });

  it("preserves byte-identical wire tool prefixes across approval switches and evaluates cross-Agent subagent permissions against the child Agent", async () => {
    await writeFile(path.join(tmp, "hello.ts"), "export const greeting = 'hi';\n");

    // Parent omits `list_files` and marks `search_files` as `rw`, while Child keeps default `"r"` on both.
    const childEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: {
        customTools: [
          defaultToolDef(LIST_FILES_NAME, { permission: "r" }),
          defaultToolDef(SEARCH_FILES_NAME, { permission: "r" }),
        ],
        mcpServers: [],
      },
    });
    cleanups.push(() => childEnv.dispose());
    const childTools = await childEnv.listTools();

    let childSession: Session | null = null;
    const subagentRunner: SubagentRunner = {
      async spawn() {
        return {
          sessionId: CHILD_SESSION_ID,
          takeMeta: () => null,
          async *run({ messages, signal, approve }) {
            return yield* childSession!.run(messages, {
              ...(signal ? { signal } : {}),
              ...(approve ? { approve } : {}),
            });
          },
          dispose: () => childSession!.dispose(),
        };
      },
    };

    const parentEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: {
        customTools: [
          defaultToolDef(SEARCH_FILES_NAME, { permission: "rw" }),
          defaultToolDef("run_subagent", { call_description: false }),
        ],
        mcpServers: [],
      },
      services: { subagentRunner },
    });
    cleanups.push(() => parentEnv.dispose());
    const parentTools = await parentEnv.listTools();

    const childModel = recordingModel(modelConfig({ tools: childTools }), [
      {
        toolCalls: [
          { id: "child_list", name: LIST_FILES_NAME, args: {} },
          { id: "child_search", name: SEARCH_FILES_NAME, args: { pattern: "greeting" } },
        ],
      },
      { text: "Child inspected workspace cleanly." },
    ]);
    childSession = new Session({
      meta: { ...META, session_id: CHILD_SESSION_ID },
      bootstrap: async () => ({ llm: childModel.model }),
      environment: childEnv,
      imagesDir: path.join(tmp, "child-scratch"),
      modelHasVision: true,
    });
    cleanups.push(() => childSession!.dispose());

    const parentModel = recordingModel(modelConfig({ tools: parentTools }), [
      {
        toolCalls: [{ id: "p_search_ro", name: SEARCH_FILES_NAME, args: { pattern: "greeting" } }],
      },
      { text: "Turn 1 done." },
      {
        toolCalls: [
          {
            id: "p_sub",
            name: "run_subagent",
            args: { prompt: "inspect files" },
          },
        ],
      },
      { text: "Turn 2 done." },
      {
        toolCalls: [{ id: "p_deny", name: SEARCH_FILES_NAME, args: { pattern: "greeting" } }],
      },
      { text: "Turn 3 done after denial." },
    ]);

    const parentSession = new Session({
      meta: META,
      bootstrap: async () => ({ llm: parentModel.model }),
      environment: parentEnv,
      imagesDir: path.join(tmp, "parent-scratch"),
      modelHasVision: true,
    });
    cleanups.push(() => parentSession.dispose());

    let mode: "read-only" | "allow-all" | "deny-all" = "read-only";
    const manualAsked: string[] = [];
    const hostApprove: ApproveFn = async (tc, context): Promise<ApprovalDecision> => {
      if (mode === "allow-all") return "allow";
      if (mode === "deny-all") return "deny";
      const perm =
        context !== undefined && "toolPermission" in context
          ? context.toolPermission
          : parentSession.toolPermission(tc.payload.name);
      if (perm === "r") return "allow";
      manualAsked.push(`${tc.payload.name}@${mode}`);
      return "allow";
    };

    // Turn 1 (`read-only`): parent's customized `search_files` (`rw`) asks manual confirmation.
    await collect(parentSession.run([userText("search parent")], { approve: hostApprove }));
    expect(manualAsked).toEqual(["search_files@read-only"]);

    // Turn 2 (still `read-only` when child executes!): `run_subagent` (`rw`) asks manual confirmation,
    // while child's `list_files` (`r`) and `search_files` (`r`) auto-approve from child's own toolset!
    manualAsked.length = 0;
    await collect(parentSession.run([userText("delegate discovery")], { approve: hostApprove }));
    expect(manualAsked).toEqual(["run_subagent@read-only"]);

    // Turn 3 (switch mid-context to `deny-all`): denies tool calls while keeping wire prefix intact!
    mode = "deny-all";
    const turn3Records = await collect(
      parentSession.run([userText("try under deny-all")], { approve: hostApprove }),
    );
    const deniedDecision = turn3Records.find(
      (r) => (r.payload as { type?: string }).type === "approval_decision",
    );
    expect((deniedDecision?.payload as { decision?: string } | undefined)?.decision).toBe("deny");

    // Every parent request across `read-only` -> `deny-all` extended its predecessor with zero tool-prefix drift!
    expect(parentModel.requests).toHaveLength(6);
    const reasons = diagnoseSeries(parentModel.requests);
    expect(
      reasons.every((r) => r.type === "none"),
      formatDiagnostics(parentModel.requests, reasons),
    ).toBe(true);
  });

  it("handles Unicode astral globs, POSIX character classes, malformed globs, BOM/subtree gitignore rules, pruned symlink aliases, binary byte budgets, mid-line byte-cap cuts, and compact Windows worker argv", async () => {
    // 1. Compact `fsWorkerArgv()` stays well below Windows `CreateProcessW`'s 32,767-unit ceiling
    //    even when a launcher JSON+base64-encodes the full job spec with 64 `maskPaths`.
    const argv = fsWorkerArgv();
    const simulatedJob = {
      workspaceRoot: "C:\\Users\\example\\Developer\\penguin-harness",
      writableRoots: ["C:\\Users\\example\\.penguin\\scratchpad"],
      maskPaths: Array.from({ length: 64 }, (_, i) => `C:\\Users\\example\\secret-${i}\\config`),
      command: argv,
    };
    const encodedArg = Buffer.from(JSON.stringify(simulatedJob), "utf8").toString("base64");
    expect(encodedArg.length).toBeLessThan(12000);

    const host = new SandboxedFsHost();
    cleanups.push(() => host.dispose());
    const workerFs = host.portFor(confining(fsWorkerArgv(), { cwd: tmp, workspaceDir: tmp }));
    const runList = (args: Record<string, unknown>, fs = localFsPort) =>
      runDirectTool(createListFilesTool(defaultToolDef(LIST_FILES_NAME)), args, tmp, fs);
    const runSearch = (
      args: Record<string, unknown>,
      opts?: { limits?: Parameters<typeof createSearchFilesTool>[2]; fs?: typeof localFsPort },
    ) =>
      runDirectTool(
        createSearchFilesTool(defaultToolDef(SEARCH_FILES_NAME), undefined, opts?.limits),
        args,
        tmp,
        opts?.fs ?? localFsPort,
      );

    // 2. Astral Unicode code points (`🎉`), POSIX bracket classes (`[:digit:]`), and malformed bracket rejection.
    await mkdir(path.join(tmp, "src"), { recursive: true });
    await writeFile(path.join(tmp, "src", "🎉.ts"), "export const party = 1;\n");
    await writeFile(path.join(tmp, "src", "file2.out"), "digit\n");
    if (process.platform !== "win32") {
      await writeFile(path.join(tmp, "windows\\notes.txt"), "slash-in-name\n");
    }

    for (const fs of [localFsPort, workerFs]) {
      const exactEmoji = await runList({ glob: "src/🎉.ts" }, fs);
      expect(exactEmoji).toEqual({ status: "completed", output: "src/🎉.ts" });
      const qmarkEmoji = await runList({ glob: "src/?.ts" }, fs);
      expect(qmarkEmoji).toEqual({ status: "completed", output: "src/🎉.ts" });
      const posixDigit = await runList({ glob: "src/file[[:digit:]].out" }, fs);
      expect(posixDigit).toEqual({ status: "completed", output: "src/file2.out" });
      if (process.platform !== "win32") {
        const rootStar = await runList({ glob: "windows*" }, fs);
        expect(rootStar).toEqual({ status: "completed", output: "windows\\notes.txt" });
      }
    }

    for (const badGlob of ["[z-a]", "[abc", "file[[:bogus:]]"]) {
      const badList = await runList({ glob: badGlob });
      expect(badList.status).toBe("fatal");
      expect(badList.output).toContain("glob");
    }

    // 3. `.gitignore` UTF-8 BOM + `**/review-cache/**` subtree rule (ignores files inside, not dir entry itself).
    await writeFile(
      path.join(tmp, ".gitignore"),
      "\uFEFFsample.ignore\n**/review-cache/**\nsrc/file[[:digit:]].out\n",
    );
    await writeFile(path.join(tmp, "sample.ignore"), "ignored-bom\n");
    await mkdir(path.join(tmp, "review-cache"), { recursive: true });
    await writeFile(path.join(tmp, "review-cache", "one.txt"), "inside-cache\n");
    await mkdir(path.join(tmp, "sub", "deeper", "review-cache"), { recursive: true });
    await writeFile(
      path.join(tmp, "sub", "deeper", "review-cache", "two.txt"),
      "inside-deep-cache\n",
    );

    const afterIgnore = await runList({ glob: "**/*" });
    expect(afterIgnore.status).toBe("completed");
    expect(afterIgnore.output).not.toContain("sample.ignore");
    expect(afterIgnore.output).not.toContain("file2.out");
    expect(afterIgnore.output).not.toContain("one.txt");
    expect(afterIgnore.output).not.toContain("two.txt");
    expect(afterIgnore.output).toContain("review-cache/");
    expect(afterIgnore.output).toContain("sub/deeper/review-cache/");

    // 4. Pruned real directory does NOT block an explicit glob through a symlink alias (`.claude -> .agents`).
    await mkdir(path.join(tmp, ".agents", "skills"), { recursive: true });
    await writeFile(path.join(tmp, ".agents", "skills", "SKILL.md"), "# Skill\n");
    await symlink(
      path.join(tmp, ".agents"),
      path.join(tmp, ".claude"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const viaAlias = await runList({ glob: ".claude/skills/SKILL.md" });
    expect(viaAlias).toEqual({ status: "completed", output: ".claude/skills/SKILL.md" });
    const viaWildcard = await runList({ glob: "**/SKILL.md" });
    expect(viaWildcard).toEqual({ status: "completed", output: ".agents/skills/SKILL.md" });

    // 5. Binary probes count toward `maxTotalBytes` so subsequent unprobed files trigger partial coverage.
    await mkdir(path.join(tmp, "icons"), { recursive: true });
    const pngStub = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]),
      Buffer.alloc(120, 0x41),
    ]);
    await writeFile(path.join(tmp, "icons", "1.png"), pngStub);
    await writeFile(path.join(tmp, "icons", "2.png"), pngStub);
    const binBudget = await runSearch(
      { path: "icons", glob: "*.png", pattern: "test" },
      { limits: { maxTotalBytes: 64 } },
    );
    expect(binBudget.status).toBe("completed");
    expect(binBudget.output).toContain("[partial search: showing 0 matches");
    expect(binBudget.output).toContain("aggregate scanned-byte cap (64 bytes) reached");

    // 6. Mid-line `maxFileBytes` cut does NOT falsely satisfy `$` on an incomplete trailing fragment.
    await writeFile(path.join(tmp, "pkg.json"), '{\n  "name": "@prismshadow/penguin-core"\n}\n');
    const midLineCut = await runSearch(
      { path: "pkg.json", pattern: '"name"$' },
      { limits: { maxFileBytes: 10 } },
    );
    expect(midLineCut.status).toBe("completed");
    expect(midLineCut.output).not.toContain('2:   "name"');
    expect(midLineCut.output).toContain("[partial search: showing 0 matches");
    expect(midLineCut.output).toContain("per-file size cap (10 bytes) truncated 1 file");
  });

  it("enforces multi-hop secret chains, ignore-file containment, .git symlink skipping, ..cache containment, tiny maxOutputLength footers, and unreadable-file partial notices", async () => {
    const host = new SandboxedFsHost();
    cleanups.push(() => host.dispose());
    const workerFs = host.portFor(confining(fsWorkerArgv(), { cwd: tmp, workspaceDir: tmp }));

    // 1. Multi-hop symlink chain `outer_alias -> .vault.toml -> backing_plain.toml`:
    //    `realpath` resolves to `backing_plain.toml`, yet intermediate hop `.vault.toml` is caught!
    await writeFile(path.join(outside, "backing_plain.toml"), 'API_KEY = "top-secret"\n');
    await symlink(path.join(outside, "backing_plain.toml"), path.join(tmp, ".vault.toml"));
    await symlink(path.join(tmp, ".vault.toml"), path.join(tmp, "outer_alias.toml"));

    // Also create in-root `..cache` dir + symlink and `.git` dir + symlink alias `git_alias -> .git`.
    await mkdir(path.join(tmp, "..cache"), { recursive: true });
    await writeFile(path.join(tmp, "..cache", "entry.txt"), "dotdot-ok\n");
    await symlink(
      path.join(tmp, "..cache"),
      path.join(tmp, "cache_link"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await mkdir(path.join(tmp, ".git", "objects"), { recursive: true });
    await writeFile(path.join(tmp, ".git", "HEAD"), "ref: refs/heads/main\n");
    await symlink(
      path.join(tmp, ".git"),
      path.join(tmp, "git_alias"),
      process.platform === "win32" ? "junction" : "dir",
    );

    // Subdirectory `sub` has a symlinked `.gitignore` pointing OUTSIDE `sub` (`../outside.ignore`).
    await writeFile(path.join(tmp, "outside.ignore"), "keep.txt\n");
    await mkdir(path.join(tmp, "sub"), { recursive: true });
    await writeFile(path.join(tmp, "sub", "keep.txt"), "visible-in-sub\n");
    await symlink(path.join(tmp, "outside.ignore"), path.join(tmp, "sub", ".gitignore"));

    for (const fs of [localFsPort, workerFs]) {
      const listTool = createListFilesTool(defaultToolDef(LIST_FILES_NAME));
      const searchTool = createSearchFilesTool(defaultToolDef(SEARCH_FILES_NAME));

      // Direct search on `outer_alias.toml` is refused as `.vault.toml`.
      const aliasSearch = await runDirectTool(
        searchTool,
        { path: "outer_alias.toml", pattern: "API_KEY" },
        tmp,
        fs,
      );
      expect(aliasSearch.status).toBe("fatal");
      expect(aliasSearch.output).toContain(".vault.toml");

      // Missing child beneath `.vault.toml` or `outer_alias.toml` never confirms file existence.
      const vaultChild = await runDirectTool(listTool, { path: ".vault.toml/missing" }, tmp, fs);
      expect(vaultChild.status).toBe("fatal");
      expect(vaultChild.output).not.toContain("exists but is a file");

      // Root walk omits `outer_alias.toml` and `git_alias`, while keeping `..cache/`.
      const rootWalk = await runDirectTool(listTool, { glob: "**/*" }, tmp, fs);
      expect(rootWalk.status).toBe("completed");
      expect(rootWalk.output).not.toContain("outer_alias.toml");
      expect(rootWalk.output).not.toContain("git_alias");
      expect(rootWalk.output).not.toContain("HEAD");
      expect(rootWalk.output).toContain("..cache/entry.txt");

      // Subdirectory walk ignores `sub/.gitignore -> ../outside.ignore` (outside `sub` inspection root).
      const subList = await runDirectTool(listTool, { path: "sub" }, tmp, fs);
      expect(subList).toEqual({ status: "completed", output: "keep.txt" });

      // Tiny `maxOutputLength: 32` keeps `[partial` intact within 32 chars (never sliced by Environment).
      const tinyListTool = createListFilesTool(
        defaultToolDef(LIST_FILES_NAME, { maxOutputLength: 32 }),
      );
      const tinyList = await runDirectTool(tinyListTool, { glob: "**/*" }, tmp, fs);
      expect(tinyList.output.length).toBeLessThanOrEqual(32);
      expect(tinyList.output).toContain("[partial");

      const tinySearchTool = createSearchFilesTool(
        defaultToolDef(SEARCH_FILES_NAME, { maxOutputLength: 20 }),
      );
      const tinySearch = await runDirectTool(tinySearchTool, { pattern: "dotdot-ok" }, tmp, fs);
      expect(tinySearch.output.length).toBeLessThanOrEqual(20);
      expect(tinySearch.output).toContain("[partial: out cap]");
    }

    // Parent-component multi-hop symlink chain `parent_hop -> .project_config.toml -> real_dir`:
    // accessing `parent_hop/inside.txt` catches `.project_config.toml` in the parent link chain!
    await mkdir(path.join(outside, "real_backing_dir"), { recursive: true });
    await writeFile(path.join(outside, "real_backing_dir", "inside.txt"), "secret-via-parent\n");
    await symlink(
      path.join(outside, "real_backing_dir"),
      path.join(tmp, ".project_config.toml"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await symlink(
      path.join(tmp, ".project_config.toml"),
      path.join(tmp, "parent_hop"),
      process.platform === "win32" ? "junction" : "dir",
    );
    for (const fs of [localFsPort, workerFs]) {
      const parentChainSearch = await runDirectTool(
        createSearchFilesTool(defaultToolDef(SEARCH_FILES_NAME)),
        { path: "parent_hop/inside.txt", pattern: "secret" },
        tmp,
        fs,
      );
      expect(parentChainSearch.status).toBe("fatal");
      expect(parentChainSearch.output).toContain(".project_config.toml");
    }

    // Worker fails closed on unmapped WSL UNC paths when `WSL_DISTRO_NAME` is unset or mismatched.
    if (process.platform !== "win32") {
      await expect(
        workerFs.stat("\\\\wsl.localhost\\OtherDistro\\home\\user"),
      ).rejects.toMatchObject({ code: "EACCES" });
    }

    // Unreadable candidate file in directory search reports partial coverage instead of `[no matches]`.
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      await mkdir(path.join(tmp, "locked-dir"), { recursive: true });
      const secretFile = path.join(tmp, "locked-dir", "locked.txt");
      await writeFile(secretFile, "needle\n");
      await chmod(secretFile, 0o000);
      cleanups.push(() => chmod(secretFile, 0o600).catch(() => undefined));

      const lockedSearch = await runDirectTool(
        createSearchFilesTool(defaultToolDef(SEARCH_FILES_NAME)),
        { path: "locked-dir", pattern: "needle" },
        tmp,
        localFsPort,
      );
      expect(lockedSearch.status).toBe("completed");
      expect(lockedSearch.output).not.toBe("[no matches]");
      expect(lockedSearch.output).toContain("1 unreadable file skipped");
    }
  });
});
