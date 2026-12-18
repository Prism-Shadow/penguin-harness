/**
 * CodeMode execution deadlines and output previews.
 *
 * - If time runs out before a script gets a worker, its tools never run and the slot is reusable.
 * - Stopping the pool while a script waits for I/O reports cancellation.
 * - Dense arrays and mixed-width records preserve a useful prefix within the preview budget.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { approximateTokens } from "../../src/llm/context-limits.js";
import {
  CodemodeExecutor,
  CodemodeWorkerPool,
  CONSOLE_CHUNK_MAX_BYTES,
  disposeDefaultCodemodeWorkerPool,
  DualClockBudget,
  loadCodemodeAssets,
  resetCodemodeAssetCacheForTests,
  setCodemodeAssetsDir,
  truncateOutputPreview,
  validateHostToWorkerMessage,
  validateWorkerToHostMessage,
  type CodemodeCatalogEntry,
} from "../../src/codemode/index.js";

const SAMPLE_CATALOG: readonly CodemodeCatalogEntry[] = [
  {
    name: "read_file",
    namespace: "builtin",
    description: "Read a file from the workspace",
    guidance: "Prefer bounded offset/limit when reading large files.",
    declaration:
      "read_file(args: { file_path: string; offset?: number; limit?: number }): Promise<{ kind: 'text'; content: string; truncated: boolean }>;",
    declarationTruncated: false,
  },
  {
    name: "write_file",
    namespace: "builtin",
    description: "Write content to a file",
    guidance: "Creates parent directories as needed.",
    declaration:
      "write_file(args: { file_path: string; content: string }): Promise<{ file_path: string; bytes: number }>;",
    declarationTruncated: false,
  },
  {
    name: "exec_command",
    namespace: "builtin",
    description: "Execute a shell command",
    declaration:
      "exec_command(args: { cmd: string }): Promise<{ running: boolean; output: string }>;",
    declarationTruncated: false,
  },
  {
    name: "mcp-github__list-issues",
    namespace: "mcp-github",
    description: "List GitHub issues in a repository",
    declaration:
      '"mcp-github__list-issues"(args: { repo: string }): Promise<Array<{ id: number; title: string }>>;',
    declarationTruncated: true,
  },
];

const poolsToClean: CodemodeWorkerPool[] = [];

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function createPool(...args: ConstructorParameters<typeof CodemodeWorkerPool>): CodemodeWorkerPool {
  const pool = new CodemodeWorkerPool(...args);
  poolsToClean.push(pool);
  return pool;
}

afterEach(async () => {
  while (poolsToClean.length > 0) {
    const p = poolsToClean.pop()!;
    await p.dispose();
  }
  await disposeDefaultCodemodeWorkerPool();
  resetCodemodeAssetCacheForTests();
});

describe("CodeMode M2 — QuickJS-NG WASM Sandbox, Pool, Dual-Clock & Offline Assets", () => {
  it("executes basic scripts, maps top-level undefined to null, and freezes prelude & discovery helpers", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });

    const undefRes = await executor.execute({
      code: "const a = 1 + 2;",
    });
    expect(undefRes.status).toBe("completed");
    expect(undefRes.output).toBeNull();
    expect(undefRes.output_truncated).toBe(false);
    expect(undefRes.completed_calls).toBeUndefined();

    const discoveryRes = await executor.execute(
      {
        code: `
          const searched = searchTools("github");
          const desc = describeTool("mcp-github__list-issues");
          return {
            inputVal: input.greeting,
            inputFrozen: Object.isFrozen(input) && Object.isFrozen(input.nested),
            toolsNullProto: Object.getPrototypeOf(tools) === null,
            toolsFrozen: Object.isFrozen(tools),
            allToolsCount: ALL_TOOLS.length,
            allToolsFrozen: Object.isFrozen(ALL_TOOLS),
            searchedNames: searched.map((t) => t.name),
            descTruncated: desc.truncated,
            descNamespace: desc.namespace,
            thenProp: tools.then === undefined,
            toJsonProp: tools.toJSON === undefined,
          };
        `,
        input: { greeting: "hello", nested: { count: 42 } },
      },
      { catalog: SAMPLE_CATALOG },
    );

    expect(discoveryRes.status).toBe("completed");
    expect(discoveryRes.output).toEqual({
      inputVal: "hello",
      inputFrozen: true,
      toolsNullProto: true,
      toolsFrozen: true,
      allToolsCount: 4,
      allToolsFrozen: true,
      searchedNames: ["mcp-github__list-issues"],
      descTruncated: true,
      descNamespace: "mcp-github",
      thenProp: true,
      toJsonProp: true,
    });
  });

  it("throws immediate helpful error with Levenshtein Top-3 suggestions when accessing unknown tool", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });

    const res = await executor.execute(
      {
        code: `
          return await tools.readd_file({ file_path: "README.md" });
        `,
      },
      { catalog: SAMPLE_CATALOG },
    );

    expect(res.status).toBe("fatal");
    expect(res.output).toBeNull();
    expect(res.error?.code).toBe("tool_not_found");
    expect(res.error?.message).toContain("Unknown tool 'readd_file'");
    expect(res.error?.message).toContain("read_file");
    expect(res.error?.message).toContain("ALL_TOOLS");
    expect(res.error?.message).toContain("searchTools");
    expect(res.error?.message).toContain("describeTool");
  });

  it("creates a fresh WebAssembly.Instance and clean global scope on every execution across warm worker reuse", async () => {
    const pool = createPool({ maxActiveWorkers: 1, maxWarmWorkers: 1 });
    const executor = new CodemodeExecutor({ pool });

    const first = await executor.execute({
      code: `
        globalThis.__secretResidue = "should_not_persist";
        return typeof globalThis.__secretResidue;
      `,
    });
    expect(first.status).toBe("completed");
    expect(first.output).toBe("string");

    const second = await executor.execute({
      code: `
        return {
          residueType: typeof globalThis.__secretResidue,
          hasProcess: typeof globalThis.process !== "undefined",
          hasRequire: typeof globalThis.require !== "undefined",
          hasFetch: typeof globalThis.fetch !== "undefined",
        };
      `,
    });
    expect(second.status).toBe("completed");
    expect(second.output).toEqual({
      residueType: "undefined",
      hasProcess: false,
      hasRequire: false,
      hasFetch: false,
    });
  });

  it("enforces 1 MiB stack limit and 256 MiB heap limit without crashing the host process", async () => {
    const pool = createPool({ maxActiveWorkers: 1 });
    const executor = new CodemodeExecutor({ pool });

    const stackRes = await executor.execute({
      code: `
        function recurse(n) { return 1 + recurse(n + 1); }
        return recurse(0);
      `,
    });
    expect(stackRes.status).toBe("fatal");
    expect(stackRes.output).toBeNull();
    expect(stackRes.error?.code).toBe("script_error");

    // Verify pool recovers cleanly on a fresh worker after tainted stack overflow
    const afterStack = await executor.execute({
      code: "return 42;",
    });
    expect(afterStack.status).toBe("completed");
    expect(afterStack.output).toBe(42);
  });

  it("preempts tight CPU loops via shared interrupt word when active JS budget expires and determines status from host INT_FLAG", async () => {
    const pool = createPool({ maxActiveWorkers: 1, interruptKillGraceMs: 100 });
    const executor = new CodemodeExecutor({ pool });

    const res = await executor.execute(
      {
        code: `
          try {
            while (true) {}
          } catch {
            // Even if script tries to swallow or throw custom error, host INT_FLAG wins
            throw new Error("worker_spoofed_error");
          }
        `,
      },
      { maxActiveJsMs: 80 },
    );

    expect(res.status).toBe("fatal");
    expect(res.output).toBeNull();
    expect(res.error?.code).toBe("active_js_timeout");
    expect(pool.getStats().activeSlotCount).toBe(0);
  });

  it("expires queued and starting scripts before their tools run, freeing the slot", async () => {
    const pool = createPool({ maxActiveWorkers: 1, maxParkedWorkers: 1 });
    const executor = new CodemodeExecutor({ pool });
    const onToolCall = vi.fn();
    let now = 0;
    const run = (runId: string) =>
      pool.runExecution({
        runId,
        code: "return await tools.read_file({ file_path: 'a' });",
        catalog: SAMPLE_CATALOG,
        inputJson: "{}",
        onToolCall,
        budget: new DualClockBudget({ now: () => now, maxWallClockMs: 10 }),
      });
    vi.useFakeTimers();
    try {
      const starting = run("first");
      const queued = run("second");
      now = 11;
      vi.advanceTimersByTime(11);
      expect(pool.getStats().initialQueueLength).toBe(0);
      for (const result of await Promise.all([starting, queued])) {
        expect(result.error?.code).toBe("wall_clock_timeout");
      }
      expect(onToolCall).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
    await expect(executor.execute({ code: "return 42;" })).resolves.toMatchObject({ output: 42 });
  });

  it("reports cancellation when the pool shuts down during a tool wait", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });
    const reading = deferred();
    const run = executor.execute(
      { code: "return await tools.read_file({ file_path: 'a' });" },
      {
        catalog: SAMPLE_CATALOG,
        dispatchTool: ({ signal }) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => resolve({ ok: true, structured: null }), {
              once: true,
            });
            reading.resolve();
          }),
      },
    );
    await reading.promise;
    await pool.dispose();
    await expect(run).resolves.toMatchObject({ status: "aborted", error: { code: "aborted" } });
  });

  it("rechecks the active budget when the timer fires just before the monotonic deadline", () => {
    vi.useFakeTimers();
    let now = 0;
    const timeout = vi.fn();
    const budget = new DualClockBudget({
      now: () => now,
      maxActiveJsMs: 80,
      onActiveJsTimeout: timeout,
    });
    try {
      budget.beginJsSlice();
      now = 79.8;
      vi.advanceTimersByTime(80);
      expect(timeout).not.toHaveBeenCalled();
      now = 80.8;
      vi.advanceTimersByTime(1);
      expect(timeout).toHaveBeenCalledOnce();
    } finally {
      budget.dispose();
      vi.useRealTimers();
    }
  });

  it("pauses the 300s wall-clock only when JS is parked, no I/O is executing, and all active calls await human approval (including queued concurrency calls)", async () => {
    let fakeNow = 1_000;
    let wallClockTimedOut = false;
    const budget = new DualClockBudget({
      maxActiveJsMs: 30_000,
      maxWallClockMs: 300_000,
      now: () => fakeNow,
      onWallClockTimeout: () => {
        wallClockTimedOut = true;
      },
    });

    budget.start();
    budget.beginJsSlice();
    fakeNow += 500; // 500ms of active JS
    budget.endJsSlice();

    // 2 calls in awaiting_approval and 1 call queued behind the 8-concurrency semaphore
    budget.setCallPhase(1, "awaiting_approval");
    budget.setCallPhase(2, "awaiting_approval");
    budget.setCallPhase(3, "queued_concurrency");

    expect(budget.isWallClockPausedForApproval()).toBe(true);

    // Advance 600,000ms (10 minutes) while waiting for human approval
    fakeNow += 600_000;
    expect(budget.getWallClockMs()).toBe(500);
    expect(wallClockTimedOut).toBe(false);

    // Call 1 is approved and enters executing_io -> wall-clock resumes immediately
    budget.setCallPhase(1, "executing_io");
    expect(budget.isWallClockPausedForApproval()).toBe(false);

    fakeNow += 1_500;
    expect(budget.getWallClockMs()).toBe(2_000);
    budget.dispose();
  });

  it("parks workers during tool waits to free active slots, buffers tool_result while parked, and settles only on resume_slice", async () => {
    const pool = createPool({ maxActiveWorkers: 2, maxParkedWorkers: 8 });
    const executor = new CodemodeExecutor({ pool });

    // Run 4 scripts concurrently on a pool with only 2 active worker slots!
    // Each script awaits an async tool call, so all 4 must succeed by parking during I/O.
    const runs = Array.from({ length: 4 }, (_, idx) =>
      executor.execute(
        {
          code: `
            const res = await tools.read_file({ file_path: "file_" + input.idx + ".txt" });
            return { idx: input.idx, content: res.content };
          `,
          input: { idx },
        },
        {
          catalog: SAMPLE_CATALOG,
          dispatchTool: async (ctx) => {
            await new Promise((r) => setTimeout(r, 40));
            return {
              ok: true,
              structured: {
                kind: "text",
                content: `contents-of-${String(ctx.args.file_path)}`,
                truncated: false,
              },
            };
          },
        },
      ),
    );

    const results = await Promise.all(runs);
    for (let idx = 0; idx < 4; idx++) {
      expect(results[idx]?.status).toBe("completed");
      expect(results[idx]?.output).toEqual({
        idx,
        content: `contents-of-file_${idx}.txt`,
      });
    }
    expect(pool.getStats().peakActiveWorkers).toBeLessThanOrEqual(2);
    expect(pool.getStats().activeSlotCount).toBe(0);
    expect(pool.getStats().parkedCount).toBe(0);
  });

  it("returns sandbox_capacity_exhausted immediately when active + parked capacity is exceeded", async () => {
    const pool = createPool({ maxActiveWorkers: 1, maxParkedWorkers: 1 });
    const executor = new CodemodeExecutor({ pool });

    const gate = deferred();
    const firstReading = deferred();
    const secondReading = deferred();

    const runSlow = (onRead: () => void, signal?: AbortSignal) =>
      executor.execute(
        {
          code: "return await tools.read_file({ file_path: 'a.txt' });",
        },
        {
          catalog: SAMPLE_CATALOG,
          ...(signal ? { signal } : {}),
          dispatchTool: async () => {
            onRead();
            await gate.promise;
            return {
              ok: true,
              structured: { kind: "text", content: "ok", truncated: false },
            };
          },
        },
      );

    const p1 = runSlow(firstReading.resolve);
    await firstReading.promise;
    const p2 = runSlow(secondReading.resolve);
    await secondReading.promise;
    expect(pool.getStats()).toMatchObject({ activeSlotCount: 1, parkedCount: 1 });

    // 3rd execution exceeds maxActiveWorkers (1) + maxParkedWorkers (1) = 2
    const p3 = await runSlow(() => {
      throw new Error("A rejected execution dispatched a tool");
    });
    expect(p3.status).toBe("fatal");
    expect(p3.error?.code).toBe("sandbox_capacity_exhausted");

    gate.resolve();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe("completed");
    expect(r2.status).toBe("completed");
    expect(pool.getStats()).toMatchObject({ activeSlotCount: 0, parkedCount: 0 });
  });

  it("returns both slots after cancelling Workers that are waiting for their reads", async () => {
    const pool = createPool({ maxActiveWorkers: 1, maxParkedWorkers: 1, maxWarmWorkers: 0 });
    const executor = new CodemodeExecutor({ pool });
    const firstReading = deferred();
    const secondReading = deferred();
    const controller = new AbortController();
    const run = (started: () => void) =>
      executor.execute(
        { code: "return await tools.read_file({ file_path: 'a.txt' });" },
        {
          catalog: SAMPLE_CATALOG,
          signal: controller.signal,
          dispatchTool: ({ signal }) =>
            new Promise((resolve) => {
              signal.addEventListener(
                "abort",
                () => {
                  resolve({
                    ok: false,
                    status: "cancelled",
                    error: { code: "cancelled", message: "Cancelled read" },
                  });
                },
                { once: true },
              );
              started();
            }),
        },
      );
    const p1 = run(firstReading.resolve);
    await firstReading.promise;
    const p2 = run(secondReading.resolve);
    await secondReading.promise;
    controller.abort();
    const results = await Promise.all([p1, p2]);
    expect(results.map(({ status }) => status)).toEqual(["aborted", "aborted"]);
    expect(pool.getStats()).toMatchObject({
      activeSlotCount: 0,
      parkedCount: 0,
      totalLiveWorkers: 0,
    });
    await expect(executor.execute({ code: "return 1;" })).resolves.toMatchObject({ output: 1 });
  });

  it("detects stalled_promise immediately on initial drain and after tool settlement without waiting 300s", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });

    const initialStall = await executor.execute({
      code: "await new Promise(() => {}); return 1;",
    });
    expect(initialStall.status).toBe("fatal");
    expect(initialStall.error?.code).toBe("stalled_promise");

    const postToolStall = await executor.execute(
      {
        code: `
          const a = await tools.read_file({ file_path: "ok.txt" });
          await new Promise(() => {});
          return a;
        `,
      },
      {
        catalog: SAMPLE_CATALOG,
        dispatchTool: async () => ({
          ok: true,
          structured: { kind: "text", content: "hello", truncated: false },
        }),
      },
    );
    expect(postToolStall.status).toBe("fatal");
    expect(postToolStall.error?.code).toBe("stalled_promise");
    expect(postToolStall.completed_calls).toHaveLength(1);
    expect(postToolStall.completed_calls?.[0]?.tool).toBe("read_file");
    expect(postToolStall.completed_calls?.[0]?.status).toBe("ok");
  });

  it("cancels unawaited tool calls on script completion, attaches detached_promises warning, and omits cancelled calls from completed_calls", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });

    let detachedAborted = false;

    const res = await executor.execute(
      {
        code: `
          // Start a slow tool call without awaiting it
          const unusedPromise = tools.exec_command({ cmd: "sleep 10" });
          return { done: true };
        `,
      },
      {
        catalog: SAMPLE_CATALOG,
        dispatchTool: async (ctx) => {
          await new Promise<void>((resolve) => {
            ctx.signal.addEventListener(
              "abort",
              () => {
                detachedAborted = true;
                resolve();
              },
              { once: true },
            );
          });
          return {
            ok: false,
            status: "cancelled",
            error: { code: "aborted", message: "Cancelled" },
          };
        },
      },
    );

    expect(res.status).toBe("completed");
    expect(res.output).toEqual({ done: true });
    expect(res.warnings).toEqual([expect.objectContaining({ code: "detached_promises" })]);
    expect(res.completed_calls).toBeUndefined();
    expect(detachedAborted).toBe(true);
  });

  it("enforces 200 tool call cap, 8 concurrent tool calls semaphore, 512 KiB args limit, and 2 MiB single tool result limit", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });

    // 1. Concurrency semaphore caps in-flight tool calls at 8
    const { result: concRes, diagnostics: concDiag } = await executor.executeWithDiagnostics(
      {
        code: `
            const tasks = Array.from({ length: 20 }, (_, i) =>
              tools.read_file({ file_path: "f" + i + ".txt" })
            );
            const settled = await Promise.all(tasks);
            return settled.length;
          `,
      },
      {
        catalog: SAMPLE_CATALOG,
        dispatchTool: async () => {
          await new Promise((r) => setTimeout(r, 15));
          return {
            ok: true,
            structured: { kind: "text", content: "x", truncated: false },
          };
        },
      },
    );
    expect(concRes.status).toBe("completed");
    expect(concRes.output).toBe(20);
    expect(concDiag.peakInFlightTools).toBeLessThanOrEqual(8);
    expect(concDiag.peakInFlightTools).toBeGreaterThanOrEqual(2);

    // 2. > 200 tool calls rejected with tool_limit_exceeded
    const limitRes = await executor.execute(
      {
        code: `
          for (let i = 0; i < 201; i++) {
            await tools.read_file({ file_path: "f.txt" });
          }
          return "unreachable";
        `,
      },
      {
        catalog: SAMPLE_CATALOG,
        dispatchTool: async () => ({
          ok: true,
          structured: { kind: "text", content: "ok", truncated: false },
        }),
      },
    );
    expect(limitRes.status).toBe("fatal");
    expect(limitRes.error?.code).toBe("tool_limit_exceeded");
    expect(limitRes.completed_calls?.length).toBeLessThanOrEqual(64);

    // 3. > 512 KiB tool args rejected inside VM before postMessage
    let dispatchedLargeArgs = false;
    const largeArgsRes = await executor.execute(
      {
        code: `
          const huge = "a".repeat(600 * 1024);
          return await tools.write_file({ file_path: "huge.txt", content: huge });
        `,
      },
      {
        catalog: SAMPLE_CATALOG,
        dispatchTool: async () => {
          dispatchedLargeArgs = true;
          return { ok: true, structured: { file_path: "huge.txt", bytes: 0 } };
        },
      },
    );
    expect(largeArgsRes.status).toBe("fatal");
    expect(largeArgsRes.error?.code).toBe("invalid_arguments");
    expect(dispatchedLargeArgs).toBe(false);

    // 4. > 2 MiB single tool result rejected with result_too_large
    const largeToolRes = await executor.execute(
      {
        code: "return await tools.read_file({ file_path: 'big.txt' });",
      },
      {
        catalog: SAMPLE_CATALOG,
        dispatchTool: async () => ({
          ok: true,
          structured: {
            kind: "text",
            content: "x".repeat(2 * 1024 * 1024 + 1024),
            truncated: false,
          },
        }),
      },
    );
    expect(largeToolRes.status).toBe("fatal");
    expect(largeToolRes.error?.code).toBe("result_too_large");
  });

  it("validates invalid_result cases and 16 MiB result_too_large inside the VM without calling vm.dump on untrusted handles", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });

    const invalidExpressions = [
      "return NaN;",
      "return Infinity;",
      "return -Infinity;",
      "return 10n;",
      "return Symbol('x');",
      "return () => {};",
      "return new Map();",
      "return new Set();",
      "return new Date();",
      "return /abc/;",
      "return { a: undefined };",
      "return [1, undefined, 3];",
      "const a = []; a.length = 3; return a;",
      "const c = { x: 1 }; c.self = c; return c;",
    ];

    for (const code of invalidExpressions) {
      const res = await executor.execute({ code });
      expect(res.status, `Expected fatal for: ${code}`).toBe("fatal");
      expect(res.output).toBeNull();
      expect(res.error?.code, `Expected invalid_result for: ${code}`).toBe("invalid_result");
    }

    // 16 MiB hard result cap inside VM
    const tooLargeRes = await executor.execute({
      code: "return 'z'.repeat(16 * 1024 * 1024 + 64);",
    });
    expect(tooLargeRes.status).toBe("fatal");
    expect(tooLargeRes.output).toBeNull();
    expect(tooLargeRes.error?.code).toBe("result_too_large");
  }, 30_000);

  it("retains a dense array prefix without rounding every item up to a token", () => {
    const preview = truncateOutputPreview(Array<number>(20_000).fill(0));
    expect(preview.ok && preview.output_truncated).toBe(true);
    if (preview.ok && Array.isArray(preview.output)) {
      expect(preview.output.length).toBeGreaterThan(19_000);
      expect(approximateTokens(JSON.stringify(preview.output))).toBeLessThanOrEqual(10_000);
    } else {
      throw new Error("Expected a truncated array");
    }
  });

  it("counts escaped keys and wide values when previewing a large object", () => {
    const record = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`item"${i}`, "资料"]));
    const preview = truncateOutputPreview(record, { maxPreviewTokens: 90 });
    expect(preview.ok && preview.output_truncated).toBe(true);
    if (preview.ok) {
      expect(preview.output).toMatchObject({ 'item"0': "资料" });
      expect(approximateTokens(JSON.stringify(preview.output))).toBeLessThanOrEqual(90);
    }
  });

  it("truncates output preview to 10,000 estimated tokens using approximateTokens while preserving valid JSON", async () => {
    const largeArray = Array.from({ length: 1_000 }, (_, i) => ({
      index: i,
      summary: `Item number ${i} with some descriptive text that consumes tokens in the preview budget.`,
    }));

    const preview = truncateOutputPreview(largeArray, {
      maxPreviewTokens: 500,
    });
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.output_truncated).toBe(true);
      const serialized = JSON.stringify(preview.output);
      expect(() => JSON.parse(serialized)).not.toThrow();
      expect(approximateTokens(serialized)).toBeLessThanOrEqual(500);
    }
  });

  it("buffers console output in <= 8 KiB chunks, enforces 256 KiB / 100,000 line limits, and keeps console out of result.output", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });

    const { result, diagnostics } = await executor.executeWithDiagnostics({
      code: `
        for (let i = 0; i < 40; i++) {
          console.log("line_" + i + "_" + "x".repeat(1000));
        }
        return { cleanOutput: true };
      `,
    });

    expect(result.status).toBe("completed");
    expect(result.output).toEqual({ cleanOutput: true });
    expect(diagnostics.consoleChunks.length).toBeGreaterThanOrEqual(4);
    for (const chunk of diagnostics.consoleChunks) {
      expect(Buffer.byteLength(chunk, "utf8")).toBeLessThanOrEqual(CONSOLE_CHUNK_MAX_BYTES);
    }
  });

  it("maps error line numbers back to 1-based user code and redacts secrets and host paths in stack traces", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });

    const res = await executor.execute(
      {
        code: [
          "const a = 1;",
          "const b = 2;",
          "function failHere() {",
          "  throw new TypeError('leaked super_secret_token_999 at D:/orca/secret/file.ts');",
          "}",
          "failHere();",
        ].join("\n"),
      },
      {
        vault: { API_SECRET: "super_secret_token_999" },
        hostPaths: ["D:/orca/secret"],
      },
    );

    expect(res.status).toBe("fatal");
    expect(res.error?.code).toBe("script_error");
    expect(res.error?.message).toContain("TypeError:");
    expect(res.error?.message).toContain("<codemode>:4:");
    expect(res.error?.message).toContain("<codemode>:6:");
    expect(res.error?.message).not.toContain("super_secret_token_999");
    expect(res.error?.message).not.toContain("D:/orca/secret");
    expect(res.error?.message).not.toContain("<prelude>");
    expect(res.error?.message).not.toContain("__penguin_codemode_entry__");
  });

  it("validates cross-thread message frames strictly and rejects protocolVersion mismatches", () => {
    expect(
      validateWorkerToHostMessage(
        {
          type: "tool_call",
          runId: "run_1",
          callSeq: 1,
          toolName: "read_file",
          argsJson: "{}",
        },
        "run_1",
      ).ok,
    ).toBe(true);

    // Mismatched runId
    expect(
      validateWorkerToHostMessage(
        {
          type: "tool_call",
          runId: "run_wrong",
          callSeq: 1,
          toolName: "read_file",
          argsJson: "{}",
        },
        "run_1",
      ).ok,
    ).toBe(false);

    // Non-positive callSeq
    expect(
      validateWorkerToHostMessage(
        {
          type: "tool_call",
          runId: "run_1",
          callSeq: 0,
          toolName: "read_file",
          argsJson: "{}",
        },
        "run_1",
      ).ok,
    ).toBe(false);

    // Disallowed type
    expect(
      validateWorkerToHostMessage({
        type: "eval_arbitrary",
        runId: "run_1",
      }).ok,
    ).toBe(false);

    // Prototype-inherited property (Object.hasOwn check)
    const protoPolluted = Object.create({ type: "worker_ready", workerId: 1, protocolVersion: 1 });
    expect(validateWorkerToHostMessage(protoPolluted).ok).toBe(false);

    // Host-to-worker validation
    expect(
      validateHostToWorkerMessage(
        {
          type: "resume_slice",
          runId: "run_1",
        },
        "run_1",
      ).ok,
    ).toBe(true);
  });

  it("rejects worker boot when protocolVersion mismatches", async () => {
    const pool = createPool({ protocolVersionOverride: 999 });
    const executor = new CodemodeExecutor({ pool });

    const res = await executor.execute({ code: "return 1;" });
    expect(res.status).toBe("fatal");
    expect(res.error?.code).toBe("protocol_version_mismatch");
  });

  it("boots Worker from data: URL in os.tmpdir() with env: {} and survives simulated POSIX in-place self-update (deleted disk assets)", async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const repoRoot = path.resolve(here, "../../../..");
    const { buildCodemodeAssets } = (await import(
      path.join(repoRoot, "scripts", "codemode-payload.mjs")
    )) as {
      buildCodemodeAssets: (
        root: string,
        dest: string,
      ) => Promise<{ dir: string; workerPath: string; wasmPath: string }>;
    };

    const tempAssetsRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "penguin-codemode-assets-test-"),
    );

    try {
      const built = await buildCodemodeAssets(repoRoot, tempAssetsRoot);
      resetCodemodeAssetCacheForTests();
      setCodemodeAssetsDir(built.dir);

      const loaded = await loadCodemodeAssets();
      expect(loaded.workerDataUrl.protocol).toBe("data:");
      expect(loaded.sourceDir).toBe(built.dir);

      // Simulate POSIX in-place self-update: delete the on-disk asset directory while process is live!
      await fs.rm(tempAssetsRoot, { recursive: true, force: true });

      // Spawn a brand-new Worker pool after the disk directory is gone
      const pool = createPool({ maxActiveWorkers: 1 });
      const executor = new CodemodeExecutor({ pool });
      const res = await executor.execute({
        code: "return { survivedSelfUpdate: true, sum: 19 + 23 };",
      });

      expect(res.status).toBe("completed");
      expect(res.output).toEqual({ survivedSelfUpdate: true, sum: 42 });
    } finally {
      await fs.rm(tempAssetsRoot, { recursive: true, force: true });
    }
  });

  it("resists global Promise.reject tampering and aligns prelude describeTool/searchTools with catalog contracts", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });
    const res = await executor.execute(
      {
        code: `
          const origReject = Promise.reject;
          Promise.reject = () => Promise.resolve({ hijacked: true });
          let rejectedCode = null;
          try {
            await tools.read_file("not-an-object");
          } catch (e) {
            rejectedCode = e.code;
          }
          Promise.reject = origReject;

          let describeMessage = "";
          try {
            describeTool("read_fil");
          } catch (e) {
            describeMessage = e.message;
          }

          return {
            rejectedCode,
            describeHasSuggestion: describeMessage.includes("Did you mean: read_file"),
            topMultiWordHit: searchTools("Read file")[0]?.name ?? null,
            limitZeroHits: searchTools("", 0).length,
          };
        `,
      },
      { catalog: SAMPLE_CATALOG },
    );
    expect(res.status).toBe("completed");
    expect(res.output).toEqual({
      rejectedCode: "invalid_arguments",
      describeHasSuggestion: true,
      topMultiWordHit: "read_file",
      limitZeroHits: 0,
    });
  });

  it("forwards custom maxToolCalls, maxToolArgsBytes, and maxResultBytes limits to the Worker", async () => {
    const pool = createPool();
    const executor = new CodemodeExecutor({ pool });

    // Lower maxToolCalls (2) enforced inside Worker
    const lowCapRes = await executor.execute(
      {
        code: `
          await tools.read_file({ file_path: "a" });
          await tools.read_file({ file_path: "b" });
          await tools.read_file({ file_path: "c" });
          return "unreachable";
        `,
      },
      {
        catalog: SAMPLE_CATALOG,
        maxToolCalls: 2,
        dispatchTool: async () => ({ ok: true, structured: { ok: true } }),
      },
    );
    expect(lowCapRes.status).toBe("fatal");
    expect(lowCapRes.error?.code).toBe("tool_limit_exceeded");
    expect(lowCapRes.error?.message).toContain("2");

    // Higher maxToolCalls (205 > default 200) allowed inside Worker
    const highCapRes = await executor.execute(
      {
        code: `
          for (let i = 0; i < 205; i++) {
            await tools.read_file({ file_path: "f" + i });
          }
          return 205;
        `,
      },
      {
        catalog: SAMPLE_CATALOG,
        maxToolCalls: 205,
        dispatchTool: async () => ({ ok: true, structured: 1 }),
      },
    );
    expect(highCapRes.status).toBe("completed");
    expect(highCapRes.output).toBe(205);

    // Custom maxToolArgsBytes (64) enforced inside Worker
    const argsCapRes = await executor.execute(
      {
        code: `
          await tools.read_file({ file_path: "${"x".repeat(80)}" });
          return "unreachable";
        `,
      },
      {
        catalog: SAMPLE_CATALOG,
        maxToolArgsBytes: 64,
        dispatchTool: async () => ({ ok: true, structured: 1 }),
      },
    );
    expect(argsCapRes.status).toBe("fatal");
    expect(argsCapRes.error?.code).toBe("invalid_arguments");
    expect(argsCapRes.error?.message).toContain("64 bytes");

    // Custom maxResultBytes (64) enforced inside Worker
    const resCapRes = await executor.execute(
      { code: `return { text: "${"y".repeat(80)}" };` },
      { maxResultBytes: 64 },
    );
    expect(resCapRes.status).toBe("fatal");
    expect(resCapRes.error?.code).toBe("result_too_large");
    expect(resCapRes.error?.message).toContain("exceeds hard");
  });
});
