/**
 * Runtime teardown across reloads, idle eviction, unmoved switches, and racing deletions:
 *
 * - Given a running child of an idle parent, when a credential refresh replaces that parent
 *   runtime and the Session is then removed, deletion cancels the original child.
 * - Given a retired runtime whose child finished and whose cleanup has started, when Session
 *   deletion begins mid-cleanup, deletion waits for that cleanup to finish.
 * - Given a hosted child resume in flight across optional credential reload, when Session
 *   deletion begins, deletion drains the child resume and disposes it before returning.
 * - Given an idle Session evicted by `sweepIdle`, its runtime is disposed and a racing
 *   Session, Agent, Project, or server teardown waits for the in-flight cleanup.
 * - Given an in-flight `ensureEntry` load raced by a single Session, Agent, Project, or server
 *   teardown, teardown waits for both the load and `dispose()` to settle and rejects the task.
 * - Given a Session reloaded while an evicted runtime's `dispose()` is still settling, the old
 *   teardown does not erase the replacement runtime's hosted-child status or live run tail.
 * - Given an idle Session invalidated without background work or replaced via `adopt`, the
 *   superseded runtime is disposed immediately and cleanup errors are logged without throwing.
 * - Given a stranded `startSwitch` runtime whose switch throws or finishes unmoved, `dropUnmoved`
 *   disposes it unless pending background work or retired runtimes still pin the entry.
 * - Given concurrent `preload`, `startTask`, `startSwitch`, `adopt`, or mid-load invalidation and
 *   deletion racing on an unloaded or invalidated Session, plain loads share one runtime and every
 *   superseded or displaced `RuntimeSession` is disposed without leaking.
 */
import { expect, it } from "vitest";
import {
  Environment,
  assistantText,
  sessionMeta,
  toolCall,
  userText,
  withOrigin,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { AgentStateStore } from "../src/runtime/agent-state.js";
import { ChannelHub } from "../src/runtime/channel.js";
import { SessionSources } from "../src/runtime/session-sources.js";
import { SessionManager } from "../src/runtime/session-manager.js";
import { fakeSession, sessionRow } from "./fixtures/session.js";
import { waitFor } from "./helpers.js";

const gate = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

it.each(["session", "agent", "project", "shutdown", "task", "reload-failure"] as const)(
  "%s preserves child ownership across runtime reload",
  async (scope) => {
    const db = openDatabase(":memory:");
    const sessions = wire(SessionsRepo, { db });
    const channels = new ChannelHub();
    const row = sessionRow("session-reloaded-removal");
    sessions.insert(row);
    const started = gate(),
      stopped = gate();
    let childSignal: AbortSignal | undefined;
    const env = new Environment({
      workspaceDir: process.cwd(),
      toolConfig: {
        customTools: [{ name: "run_subagent", description: "test", permission: "rw" }],
        mcpServers: [],
      },
      services: {
        subagentRunner: {
          spawn: async () => ({
            sessionId: "child-original-runtime",
            async *run({ signal }) {
              childSignal = signal;
              started.resolve();
              await new Promise<void>((resolve) => {
                if (signal?.aborted) resolve();
                else signal?.addEventListener("abort", () => resolve(), { once: true });
              });
              stopped.resolve();
              return null;
            },
            dispose() {},
          }),
        },
      },
    });
    const manager = new SessionManager({
      sessions,
      channels,
      sources: new SessionSources(),
      loader: {
        load: async () => {
          if (scope === "reload-failure") throw new Error("reload failed");
          return fakeSession(row.sessionId);
        },
      },
      recorder: { record: async () => {} },
      log: () => {},
    });
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        dispose: () => env.dispose(),
        hasRunningBackgroundSubagents: () => env.hasRunningBackgroundSubagents(),
        listBackgroundSubagents: () => env.listBackgroundSubagents(),
        abortBackgroundSubagentRun: (id) => env.abortBackgroundSubagentRun(id),
      }),
    );
    try {
      for await (const msg of env.executeTool({
        toolCall: toolCall({
          name: "run_subagent",
          toolCallId: "spawn",
          arguments: JSON.stringify({ prompt: "work", run_in_background: true }),
        }),
      }))
        void msg;
      await started.promise;
      manager.invalidateProjectRuntimes(row.projectId);
      if (scope === "reload-failure")
        await expect(manager.preload(row.sessionId)).rejects.toThrow("reload failed");
      else {
        await manager.preload(row.sessionId);
        manager.invalidateProjectRuntimes(row.projectId);
        await manager.preload(row.sessionId);
      }
      expect(childSignal?.aborted).toBe(false);
      manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
      if (scope === "shutdown") await manager.shutdown();
      else if (scope === "task") manager.abortTask(row.sessionId);
      else
        await Promise.allSettled(
          scope === "project"
            ? manager.abortProject(row.projectId)
            : scope === "agent"
              ? manager.beginAgentDeletion(row.projectId, row.agentId)
              : manager.beginSessionDeletion(row.sessionId),
        );
      expect(childSignal?.aborted).toBe(scope !== "task");
    } finally {
      await env.dispose();
      await stopped.promise;
      await manager.shutdown();
      channels.dispose();
      db.close();
    }
  },
);

it("waits for a retired runtime that finished its child and is already being cleaned up", async () => {
  const db = openDatabase(":memory:");
  const sessions = wire(SessionsRepo, { db });
  const channels = new ChannelHub();
  const row = sessionRow("session-retired-cleanup");
  sessions.insert(row);
  const disposing = gate();
  const release = gate();
  let running = true;
  let cleanups = 0;
  const manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: { load: async () => fakeSession(row.sessionId) },
    recorder: { record: async () => {} },
    log: () => {},
  });
  manager.adopt(
    row,
    fakeSession(row.sessionId, {
      hasRunningBackgroundSubagents: () => running,
      async dispose() {
        cleanups++;
        disposing.resolve();
        await release.promise;
      },
    }),
  );
  try {
    manager.invalidateProjectRuntimes(row.projectId);
    await manager.preload(row.sessionId);
    running = false;
    manager.sweepIdle();
    await disposing.promise;
    let removed = false;
    const removal = Promise.all(manager.beginSessionDeletion(row.sessionId)).then(() => {
      removed = true;
    });
    await Promise.resolve();
    expect(removed).toBe(false);
    release.resolve();
    await removal;
    expect(cleanups).toBe(1);
  } finally {
    release.resolve();
    await manager.shutdown();
    channels.dispose();
    db.close();
  }
});

it.each([false, true])(
  "drains a host child resume before deletion (credentials reloaded: %s)",
  async (reload) => {
    const db = openDatabase(":memory:");
    const sessions = wire(SessionsRepo, { db });
    const channels = new ChannelHub();
    const row = sessionRow("session-parent-with-pending-revival");
    sessions.insert(row);
    const childId = "session-child-87654321";
    const entered = gate(),
      releaseHandle = gate(),
      disposing = gate(),
      releaseCleanup = gate();
    const parentEntered = gate(),
      releaseParent = gate();
    let runs = 0,
      removals = 0;
    const env = new Environment({
      workspaceDir: process.cwd(),
      toolConfig: { customTools: [], mcpServers: [] },
      services: {
        subagentRunner: {
          async spawn() {
            throw new Error("unexpected child creation");
          },
          async resume() {
            entered.resolve();
            await releaseHandle.promise;
            return {
              sessionId: childId,
              async *run() {
                runs++;
                return null;
              },
              async dispose() {
                disposing.resolve();
                await releaseCleanup.promise;
                removals++;
              },
            };
          },
        },
      },
    });
    const active = {
      async *run() {
        parentEntered.resolve();
        await releaseParent.promise;
        return null;
      },
    };
    const manager = new SessionManager({
      sessions,
      channels,
      sources: new SessionSources(),
      traces: {
        ownedSubagents: async () => [
          {
            sessionId: childId,
            agentId: row.agentId,
            alias: null,
            spawnedAt: row.createdAt,
            title: null,
            position: "0.1",
            turnKey: "0.0",
          },
        ],
      },
      loader: { load: async () => fakeSession(row.sessionId, active) },
      recorder: { record: async () => {} },
      log: () => {},
    });
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        ...active,
        hasRunningBackgroundSubagents: () => env.hasRunningBackgroundSubagents(),
        sendToBackgroundSubagent: (...args) => env.sendToBackgroundSubagent(...args),
        disposeSubagents: () => env.disposeSubagents(),
        dispose: () => env.dispose(),
      }),
    );
    try {
      const message = manager.sendToSubagent(row.sessionId, childId, [userText("resume original")]);
      await entered.promise;
      if (reload) {
        manager.invalidateProjectRuntimes(row.projectId);
        await manager.preload(row.sessionId);
      }
      await manager.startTask(row.sessionId, [userText("another parent task")]);
      await parentEntered.promise;
      let removed = false;
      const removal = Promise.all(manager.beginSessionDeletion(row.sessionId)).then(() => {
        removed = true;
      });
      releaseHandle.resolve();
      await disposing.promise;
      releaseParent.resolve();
      await Promise.resolve();
      expect(removed).toBe(false);
      expect(runs).toBe(0);
      releaseCleanup.resolve();
      expect(await message).toBe("gone");
      await removal;
      expect(removals).toBe(1);
    } finally {
      releaseHandle.resolve();
      releaseParent.resolve();
      releaseCleanup.resolve();
      await manager.shutdown();
      await env.dispose();
      channels.dispose();
      db.close();
    }
  },
);

it.each(["session", "agent", "project", "shutdown"] as const)(
  "sweeping an idle entry disposes its runtime and makes %s teardown wait for cleanup",
  async (scope) => {
    const db = openDatabase(":memory:");
    const sessions = wire(SessionsRepo, { db });
    const channels = new ChannelHub();
    const row = sessionRow(`session-sweep-${scope}`);
    sessions.insert(row);
    const disposing = gate();
    const release = gate();
    let disposed = 0;

    const manager = new SessionManager({
      sessions,
      channels,
      sources: new SessionSources(),
      loader: { load: async () => fakeSession(row.sessionId) },
      recorder: { record: async () => {} },
      log: () => {},
    });

    try {
      manager.adopt(
        row,
        fakeSession(row.sessionId, {
          async dispose() {
            disposed++;
            disposing.resolve();
            await release.promise;
          },
        }),
      );
      manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
      await disposing.promise;

      let settled = false;
      const teardown = (
        scope === "shutdown"
          ? manager.shutdown(5000)
          : Promise.all(
              scope === "project"
                ? manager.abortProject(row.projectId)
                : scope === "agent"
                  ? manager.beginAgentDeletion(row.projectId, row.agentId)
                  : manager.beginSessionDeletion(row.sessionId),
            )
      ).then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      release.resolve();
      await teardown;
      expect(disposed).toBe(1);
    } finally {
      release.resolve();
      await manager.shutdown();
      channels.dispose();
      db.close();
    }
  },
);

it.each(["session", "agent", "project", "shutdown"] as const)(
  "a single %s teardown racing an in-flight load waits for load and dispose and rejects the task",
  async (scope) => {
    const db = openDatabase(":memory:");
    const sessions = wire(SessionsRepo, { db });
    const channels = new ChannelHub();
    const row = sessionRow(`session-inflight-${scope}`);
    sessions.insert(row);

    const loadEntered = gate();
    const loadRelease = gate();
    const disposeEntered = gate();
    const disposeRelease = gate();
    let oldDisposed = 0;
    let newDisposed = 0;

    const manager = new SessionManager({
      sessions,
      channels,
      sources: new SessionSources(),
      loader: {
        load: async () => {
          loadEntered.resolve();
          await loadRelease.promise;
          return fakeSession(row.sessionId, {
            async dispose() {
              newDisposed++;
              disposeEntered.resolve();
              await disposeRelease.promise;
            },
          });
        },
      },
      recorder: { record: async () => {} },
      log: () => {},
    });

    try {
      // Seed an invalidated resident runtime too, so aborting the replacement load must evict it.
      manager.adopt(
        row,
        fakeSession(row.sessionId, {
          dispose() {
            oldDisposed++;
          },
        }),
      );
      manager.invalidateProjectRuntimes(row.projectId);

      const taskPromise = manager.startTask(row.sessionId, [userText("hi")]);
      await loadEntered.promise;

      let settled = false;
      const teardown = (
        scope === "shutdown"
          ? manager.shutdown(5000)
          : Promise.all(
              scope === "project"
                ? manager.abortProject(row.projectId)
                : scope === "agent"
                  ? manager.beginAgentDeletion(row.projectId, row.agentId)
                  : manager.beginSessionDeletion(row.sessionId),
            )
      ).then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      loadRelease.resolve();
      const expectedStatus = scope === "shutdown" ? 503 : scope === "project" ? 404 : 409;
      await expect(taskPromise).rejects.toMatchObject({ status: expectedStatus });
      await disposeEntered.promise;
      expect(settled).toBe(false);

      disposeRelease.resolve();
      await teardown;
      expect(settled).toBe(true);
      expect(newDisposed).toBe(1);
      expect(oldDisposed).toBe(1);
    } finally {
      loadRelease.resolve();
      disposeRelease.resolve();
      await manager.shutdown();
      channels.dispose();
      db.close();
    }
  },
);

it("preload resolves quietly when shutdown races an in-flight load", async () => {
  const db = openDatabase(":memory:");
  const sessions = wire(SessionsRepo, { db });
  const channels = new ChannelHub();
  const row = sessionRow("session-preload-shutdown");
  sessions.insert(row);
  const loadEntered = gate();
  const loadRelease = gate();
  let disposed = 0;

  const manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: {
      load: async () => {
        loadEntered.resolve();
        await loadRelease.promise;
        return fakeSession(row.sessionId, {
          dispose() {
            disposed++;
          },
        });
      },
    },
    recorder: { record: async () => {} },
    log: () => {},
  });

  try {
    const preloadPromise = manager.preload(row.sessionId);
    await loadEntered.promise;
    const shutdownPromise = manager.shutdown(5000);
    loadRelease.resolve();
    await expect(preloadPromise).resolves.toBeUndefined();
    await shutdownPromise;
    expect(disposed).toBe(1);
  } finally {
    loadRelease.resolve();
    await manager.shutdown();
    channels.dispose();
    db.close();
  }
});

it("reloading a session while an evicted runtime is still disposing preserves the new runtime's hosted child state", async () => {
  const db = openDatabase(":memory:");
  const sessions = wire(SessionsRepo, { db });
  const channels = new ChannelHub();
  const row = sessionRow("session-reload-while-evicting");
  sessions.insert(row);
  const childId = "child-across-eviction";
  const oldDisposing = gate();
  const oldRelease = gate();
  let forwardOld: ((msg: AmspRecord) => void) | null = null;
  let forwardNew: ((msg: AmspRecord) => void) | null = null;
  let childRunningOnNew = false;

  const manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: {
      load: async () =>
        fakeSession(row.sessionId, {
          onBackgroundMessage: (cb) => {
            forwardNew = cb;
          },
          listBackgroundSubagents: () =>
            childRunningOnNew ? [{ sessionId: childId, subagentId: childId, running: true }] : [],
        }),
    },
    recorder: { record: async () => {} },
    log: () => {},
  });

  try {
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        onBackgroundMessage: (cb) => {
          forwardOld = cb;
        },
        async dispose() {
          oldDisposing.resolve();
          await oldRelease.promise;
        },
      }),
    );

    forwardOld!(
      withOrigin(
        sessionMeta({
          session_id: childId,
          model_id: "m-child",
          provider: "custom",
          model_context_window: 1000,
          system_prompt: "sys",
          agent_state: "/root/p1/child_agent/agent_state",
          workspace: "/tmp/w-child",
          source: "subagent",
        }),
        childId,
      ),
    );
    forwardOld!(
      withOrigin(
        {
          id: "evt-end",
          timestamp: new Date().toISOString(),
          type: "event_msg",
          payload: { type: "task_end" },
        } as unknown as AmspRecord,
        childId,
      ),
    );

    manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
    await oldDisposing.promise;

    await manager.preload(row.sessionId);
    childRunningOnNew = true;
    forwardNew!(
      withOrigin(
        {
          id: "evt-begin",
          timestamp: new Date().toISOString(),
          type: "event_msg",
          payload: { type: "task_begin" },
        } as unknown as AmspRecord,
        childId,
      ),
    );
    forwardNew!(withOrigin(assistantText("fresh child output"), childId));
    expect(manager.statusOf(childId)).toBe("running");
    expect(manager.liveRun(childId)).not.toBeNull();

    // Even if the evicted runtime emits a late callback before its dispose settles, the new
    // runtime's hosted-child status and exact live-run records remain uncorrupted.
    forwardOld!(withOrigin(assistantText("stale child output"), childId));
    oldRelease.resolve();
    await Promise.resolve();
    expect(manager.statusOf(childId)).toBe("running");
    expect(
      manager
        .liveRun(childId)
        ?.records.map((r) => (r.payload as { text?: string }).text)
        .filter(Boolean),
    ).toEqual(["fresh child output"]);
  } finally {
    oldRelease.resolve();
    childRunningOnNew = false;
    await manager.shutdown();
    channels.dispose();
    db.close();
  }
});

it("invalidating an idle session without background work or replacing via adopt disposes the superseded runtime and logs cleanup errors", async () => {
  const db = openDatabase(":memory:");
  const sessions = wire(SessionsRepo, { db });
  const channels = new ChannelHub();
  const row = sessionRow("session-invalidate-dispose");
  sessions.insert(row);
  const logs: string[] = [];
  let firstDisposed = 0;
  let secondDisposed = 0;

  const manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: {
      load: async () =>
        fakeSession(row.sessionId, {
          dispose() {
            secondDisposed++;
          },
        }),
    },
    recorder: { record: async () => {} },
    log: (msg) => logs.push(msg),
  });

  try {
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        dispose() {
          firstDisposed++;
          return Promise.reject(new Error("mcp close boom"));
        },
      }),
    );

    manager.invalidateAgentRuntimes(row.projectId, row.agentId);
    await manager.preload(row.sessionId);
    await Promise.resolve();
    await Promise.resolve();
    expect(firstDisposed).toBe(1);
    expect(logs.some((line) => line.includes("mcp close boom"))).toBe(true);

    manager.adopt(row, fakeSession(row.sessionId));
    await Promise.resolve();
    expect(secondDisposed).toBe(1);
  } finally {
    await manager.shutdown();
    channels.dispose();
    db.close();
  }
});

it("dropping an unmoved stranded model switch disposes the temporary runtime unless background work or retired runtimes remain", async () => {
  const db = openDatabase(":memory:");
  const sessions = wire(SessionsRepo, { db });
  const channels = new ChannelHub();
  const rowThrow = sessionRow("session-stranded-throw");
  const rowEmpty = sessionRow("session-stranded-empty");
  const rowPinned = sessionRow("session-stranded-pinned");
  const rowRetired = sessionRow("session-stranded-retired");
  for (const r of [rowThrow, rowEmpty, rowPinned, rowRetired]) sessions.insert(r);

  const counts = { thrown: 0, empty: 0, pinned: 0, retiredOld: 0, retiredStranded: 0 };
  const emptyDisposed = gate();
  const retiredDisposeRelease = gate();
  const retiredStrandedDisposed = gate();
  let pinnedNotices = true;
  let allowOrdinaryRetired = false;

  const manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: {
      load: async (row, opts) => {
        if (!opts?.switchTo) {
          if (row.sessionId === rowRetired.sessionId && allowOrdinaryRetired) {
            return fakeSession(row.sessionId);
          }
          throw new HttpError(409, "model_unavailable", "missing original model");
        }
        if (row.sessionId === rowThrow.sessionId) {
          return fakeSession(row.sessionId, {
            // oxlint-disable-next-line require-yield
            async *switchModel() {
              throw new Error("switch refused");
            },
            dispose() {
              counts.thrown++;
            },
          });
        }
        if (row.sessionId === rowEmpty.sessionId) {
          return fakeSession(row.sessionId, {
            async *switchModel() {
              yield assistantText("not moved");
              return "completed" as const;
            },
            dispose() {
              counts.empty++;
              emptyDisposed.resolve();
            },
          });
        }
        if (row.sessionId === rowRetired.sessionId) {
          return fakeSession(row.sessionId, {
            // oxlint-disable-next-line require-yield
            async *switchModel() {
              throw new Error("switch refused while retired disposer pending");
            },
            dispose() {
              counts.retiredStranded++;
              retiredStrandedDisposed.resolve();
            },
          });
        }
        return fakeSession(row.sessionId, {
          hasPendingBackgroundNotices: () => pinnedNotices,
          // oxlint-disable-next-line require-yield
          async *switchModel() {
            throw new Error("switch refused while notices pending");
          },
          dispose() {
            counts.pinned++;
          },
        });
      },
    },
    recorder: { record: async () => {} },
    log: () => {},
  });

  try {
    // 1. switchModel throws before first yield -> dropUnmoved disposes immediately.
    await expect(
      manager.startSwitch(rowThrow.sessionId, { provider: "custom", modelId: "target-model" }),
    ).rejects.toThrow();
    await Promise.resolve();
    expect(counts.thrown).toBe(1);

    // 2. switchModel yields without moving to target model -> drive's .then(dropUnmoved) disposes.
    const started = await manager.startSwitch(rowEmpty.sessionId, {
      provider: "custom",
      modelId: "target-model",
    });
    expect(started.switched).toBe(false);
    await emptyDisposed.promise;
    expect(counts.empty).toBe(1);

    // 3. Pending background notices pin the stranded entry so dropUnmoved does not discard them.
    await expect(
      manager.startSwitch(rowPinned.sessionId, { provider: "custom", modelId: "target-model" }),
    ).rejects.toThrow();
    await Promise.resolve();
    expect(counts.pinned).toBe(0);

    // 4. Stranded switch pinned by an in-flight retired disposer drops once that disposer settles
    //    and lets a subsequent ordinary startTask succeed once the model recovers.
    manager.adopt(
      rowRetired,
      fakeSession(rowRetired.sessionId, {
        async dispose() {
          counts.retiredOld++;
          await retiredDisposeRelease.promise;
        },
      }),
    );
    manager.invalidateAgentRuntimes(rowRetired.projectId, rowRetired.agentId);
    await expect(
      manager.startSwitch(rowRetired.sessionId, { provider: "custom", modelId: "target-model" }),
    ).rejects.toThrow();
    expect(counts.retiredStranded).toBe(0);
    retiredDisposeRelease.resolve();
    await retiredStrandedDisposed.promise;
    expect(counts.retiredOld).toBe(1);
    expect(counts.retiredStranded).toBe(1);
    allowOrdinaryRetired = true;
    const recovered = await manager.startTask(rowRetired.sessionId, [userText("recovered")]);
    expect(recovered.queued).toBe(false);
  } finally {
    pinnedNotices = false;
    retiredDisposeRelease.resolve();
    await manager.shutdown();
    channels.dispose();
    db.close();
  }
});

it("concurrent loads, invalidations, switches, and mid-load displacements never orphan a RuntimeSession", async () => {
  const db = openDatabase(":memory:");
  const sessions = wire(SessionsRepo, { db });
  const channels = new ChannelHub();
  const rowShared = sessionRow("session-concurrent-shared");
  const rowInvalidated = {
    ...sessionRow("session-concurrent-invalidated"),
    projectId: "p-inv",
    agentId: "a-inv",
  };
  const rowDisplaced = sessionRow("session-concurrent-displaced");
  const rowHealedTarget = sessionRow("session-concurrent-healed-target");
  const rowSwitch = sessionRow("session-concurrent-switch");
  const rowDeletedMidReload = sessionRow("session-deleted-mid-reload");
  for (const r of [rowShared, rowInvalidated, rowDisplaced, rowSwitch, rowDeletedMidReload]) {
    sessions.insert(r);
  }

  let sharedLoads = 0;
  let sharedDisposed = 0;
  const sharedLoadEntered = gate();
  const sharedLoadRelease = gate();

  let invLoads = 0;
  const invDisposed: [number, number, number] = [0, 0, 0];
  const invFirstLoadEntered = gate();
  const invFirstLoadRelease = gate();
  const invFirstDisposeEntered = gate();
  const invFirstDisposeRelease = gate();

  const displacedLoadEntered = gate();
  const displacedLoadRelease = gate();
  let displacedLoadedDisposed = 0;
  let adoptedTargetDisposed = 0;
  let adoptedCurrentDisposed = 0;

  let switchLoads = 0;
  let switchDisposed = 0;

  const deletedReloadEntered = gate();
  const deletedReloadRelease = gate();
  let deletedResidentDisposed = 0;
  let deletedReplacementDisposed = 0;

  const manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: {
      load: async (row, opts) => {
        if (row.sessionId === rowShared.sessionId) {
          sharedLoads++;
          sharedLoadEntered.resolve();
          await sharedLoadRelease.promise;
          return fakeSession("session-concurrent-shared-healed", {
            dispose() {
              sharedDisposed++;
            },
          });
        }
        if (row.sessionId === rowInvalidated.sessionId) {
          const idx = invLoads++;
          if (idx === 0) {
            invFirstLoadEntered.resolve();
            await invFirstLoadRelease.promise;
            return fakeSession(row.sessionId, {
              async dispose() {
                invDisposed[0]++;
                invFirstDisposeEntered.resolve();
                await invFirstDisposeRelease.promise;
              },
            });
          }
          return fakeSession(row.sessionId, {
            dispose() {
              invDisposed[idx]!++;
            },
          });
        }
        if (row.sessionId === rowDisplaced.sessionId) {
          displacedLoadEntered.resolve();
          await displacedLoadRelease.promise;
          return fakeSession(rowHealedTarget.sessionId, {
            dispose() {
              displacedLoadedDisposed++;
            },
          });
        }
        if (row.sessionId === rowSwitch.sessionId) {
          if (!opts?.switchTo) {
            throw new HttpError(409, "model_unavailable", "original model missing");
          }
          switchLoads++;
          return {
            ...fakeSession(row.sessionId, {
              dispose() {
                switchDisposed++;
              },
            }),
            provider: opts.switchTo.provider,
            modelId: opts.switchTo.modelId,
          };
        }
        deletedReloadEntered.resolve();
        await deletedReloadRelease.promise;
        return fakeSession(row.sessionId, {
          dispose() {
            deletedReplacementDisposed++;
          },
        });
      },
    },
    recorder: { record: async () => {} },
    log: () => {},
  });

  try {
    // 1. Concurrent preload + startTask on an unloaded (and self-healing) Session share one load.
    const preloadShared = manager.preload(rowShared.sessionId);
    const taskShared = manager.startTask(rowShared.sessionId, [userText("hello")]);
    await sharedLoadEntered.promise;
    sharedLoadRelease.resolve();
    const [, startedShared] = await Promise.all([preloadShared, taskShared]);
    expect(startedShared.sessionId).toBe("session-concurrent-shared-healed");
    expect(sharedLoads).toBe(1);
    expect(sharedDisposed).toBe(0);

    // 2. Project invalidation mid-load on an unloaded Session causes queued startTask to reload
    //    and dispose the stale preload runtime; a further reload while cleanup settles retains it.
    const preloadInv = manager.preload(rowInvalidated.sessionId);
    const taskInv = manager.startTask(rowInvalidated.sessionId, [userText("with fresh creds")]);
    await invFirstLoadEntered.promise;
    manager.invalidateProjectRuntimes(rowInvalidated.projectId);
    invFirstLoadRelease.resolve();
    await Promise.all([preloadInv, taskInv]);
    await invFirstDisposeEntered.promise;
    expect(invLoads).toBe(2);
    expect(invDisposed[0]).toBe(1);
    expect(invDisposed[1]).toBe(0);

    // Wait for the task on runtime #2 to settle back to idle, then reload while runtime #1 is still disposing.
    await waitFor(() => manager.statusOf(rowInvalidated.sessionId) === "idle");
    // While runtime #1's disposer is still open, scoped deletion of an unrelated session settles immediately.
    await Promise.all(manager.beginSessionDeletion("unrelated-session"));
    manager.endSessionDeletion("unrelated-session");
    manager.invalidateAgentRuntimes(rowInvalidated.projectId, rowInvalidated.agentId);
    await manager.preload(rowInvalidated.sessionId);
    expect(invLoads).toBe(3);
    expect(invDisposed[1]).toBe(1);
    invFirstDisposeRelease.resolve();

    // 3. Entries inserted mid-load at either targetId or healed currentId are disposed, never overwritten silently.
    const preloadDisplaced = manager.preload(rowDisplaced.sessionId);
    await displacedLoadEntered.promise;
    manager.adopt(
      rowDisplaced,
      fakeSession(rowDisplaced.sessionId, {
        dispose() {
          adoptedTargetDisposed++;
        },
      }),
    );
    manager.adopt(
      rowHealedTarget,
      fakeSession(rowHealedTarget.sessionId, {
        dispose() {
          adoptedCurrentDisposed++;
        },
      }),
    );
    displacedLoadRelease.resolve();
    await preloadDisplaced;
    await Promise.resolve();
    expect(adoptedTargetDisposed).toBe(1);
    expect(adoptedCurrentDisposed).toBe(1);
    expect(displacedLoadedDisposed).toBe(0);

    // 4. Concurrent startSwitch (using switchTo) + startTask reuse the switched runtime cleanly.
    const [switched, switchedTask] = await Promise.all([
      manager.startSwitch(rowSwitch.sessionId, { provider: "custom", modelId: "target-model" }),
      manager.startTask(rowSwitch.sessionId, [userText("after switch")]),
    ]);
    expect(switched.switched).toBe(true);
    expect(switchedTask.queued).toBe(false);
    expect(switchLoads).toBe(1);

    // 5. Row deleted directly mid-reload evicts and disposes both replacement and resident runtimes,
    //    while scoped deletion of another Session ignores unrelated evicting/in-flight cleanups.
    manager.adopt(
      rowDeletedMidReload,
      fakeSession(rowDeletedMidReload.sessionId, {
        dispose() {
          deletedResidentDisposed++;
        },
      }),
    );
    manager.invalidateAgentRuntimes(rowDeletedMidReload.projectId, rowDeletedMidReload.agentId);
    const preloadDeleted = manager.preload(rowDeletedMidReload.sessionId);
    await deletedReloadEntered.promise;
    expect(manager.beginSessionDeletion("unrelated-session")).toEqual([]);
    manager.endSessionDeletion("unrelated-session");
    sessions.deleteById(rowDeletedMidReload.sessionId);
    deletedReloadRelease.resolve();
    await preloadDeleted;
    expect(manager.beginSessionDeletion("unrelated-session")).toEqual([]);
    manager.endSessionDeletion("unrelated-session");
    await Promise.resolve();
    expect(deletedReplacementDisposed).toBe(1);
    expect(deletedResidentDisposed).toBe(1);

    // Shutting down disposes every remaining live runtime without any orphan left behind.
    await manager.shutdown();
    expect(sharedDisposed).toBe(1);
    expect(invDisposed[2]).toBe(1);
    expect(displacedLoadedDisposed).toBe(1);
    expect(switchDisposed).toBe(1);
  } finally {
    sharedLoadRelease.resolve();
    invFirstLoadRelease.resolve();
    invFirstDisposeRelease.resolve();
    displacedLoadRelease.resolve();
    deletedReloadRelease.resolve();
    await manager.shutdown();
    channels.dispose();
    db.close();
  }
});

it("pins an active entry across prompt hooks so sweepIdle never disposes a runtime mid-launch", async () => {
  const db = openDatabase(":memory:");
  const sessions = wire(SessionsRepo, { db });
  const channels = new ChannelHub();
  const state = new AgentStateStore();
  const row = sessionRow("session-pinned-hook");
  sessions.insert(row);

  const hookEntered = gate();
  const hookRelease = gate();
  const runEntered = gate();
  const runRelease = gate();
  let disposed = 0;

  const manager = new SessionManager({
    state,
    sessions,
    channels,
    sources: new SessionSources(),
    loader: { load: async () => fakeSession(row.sessionId) },
    recorder: { record: async () => {} },
    log: () => {},
  });

  try {
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        async runUserPromptHook() {
          hookEntered.resolve();
          await hookRelease.promise;
          return { context: "hook context" };
        },
        async *run() {
          runEntered.resolve();
          await runRelease.promise;
          yield assistantText("done");
        },
        dispose() {
          disposed++;
        },
      }),
    );

    const taskWithHook = manager.startTask(row.sessionId, [userText("hi")], {
      promptHooks: ["custom-hook"],
    });
    await hookEntered.promise;
    manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
    expect(disposed).toBe(0);

    hookRelease.resolve();
    const launched = await taskWithHook;
    expect(launched.queued).toBe(false);
    await runEntered.promise;
    expect(manager.statusOf(row.sessionId)).toBe("running");
    expect(disposed).toBe(0);

    runRelease.resolve();
    await waitFor(() => manager.statusOf(row.sessionId) === "idle");
    expect(disposed).toBe(0);
  } finally {
    hookRelease.resolve();
    runRelease.resolve();
    await manager.shutdown();
    expect(disposed).toBe(1);
    channels.dispose();
    db.close();
  }
});

it("blocks queued and new tasks across beginProjectDeletion..endProjectDeletion and abortProject", async () => {
  const db = openDatabase(":memory:");
  const sessions = wire(SessionsRepo, { db });
  const channels = new ChannelHub();
  const rowAbort = { ...sessionRow("session-project-abort"), projectId: "p-abort" };
  const rowDestroy = { ...sessionRow("session-project-destroy"), projectId: "p-destroy" };
  sessions.insert(rowAbort);
  sessions.insert(rowDestroy);

  const projLoadEntered = gate();
  const projLoadRelease = gate();
  const projDisposeEntered = gate();
  const projDisposeRelease = gate();
  let projLoads = 0;

  const destroyLoadEntered = gate();
  const destroyLoadRelease = gate();
  const destroyDisposeEntered = gate();
  const destroyDisposeRelease = gate();
  let destroyLoads = 0;

  const manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: {
      load: async (row) => {
        if (row.sessionId === rowAbort.sessionId) {
          projLoads++;
          projLoadEntered.resolve();
          await projLoadRelease.promise;
          return fakeSession(row.sessionId, {
            async dispose() {
              projDisposeEntered.resolve();
              await projDisposeRelease.promise;
            },
          });
        }
        destroyLoads++;
        destroyLoadEntered.resolve();
        await destroyLoadRelease.promise;
        return fakeSession(row.sessionId, {
          async dispose() {
            destroyDisposeEntered.resolve();
            await destroyDisposeRelease.promise;
          },
        });
      },
    },
    recorder: { record: async () => {} },
    log: () => {},
  });

  try {
    // 1. Direct abortProject blocks a queued waiter while the first runtime's disposer settles.
    const firstAbortTask = manager.startTask(rowAbort.sessionId, [userText("one")]);
    const secondAbortTask = manager.startTask(rowAbort.sessionId, [userText("two")]);
    await projLoadEntered.promise;
    const projTeardown = Promise.all(manager.abortProject(rowAbort.projectId));
    projLoadRelease.resolve();
    await expect(firstAbortTask).rejects.toMatchObject({ status: 404 });
    await projDisposeEntered.promise;
    await expect(secondAbortTask).rejects.toMatchObject({ status: 404 });
    expect(projLoads).toBe(1);
    projDisposeRelease.resolve();
    await projTeardown;

    // 2. beginProjectDeletion..endProjectDeletion blocks both queued waiters and late admissions
    //    even after drain settles and before SQLite rows finish deleting.
    const firstDestroyTask = manager.startTask(rowDestroy.sessionId, [userText("one")]);
    const secondDestroyTask = manager.startTask(rowDestroy.sessionId, [userText("two")]);
    await destroyLoadEntered.promise;
    const destroyRunnings = manager.beginProjectDeletion(rowDestroy.projectId);
    destroyLoadRelease.resolve();
    await expect(firstDestroyTask).rejects.toMatchObject({ status: 404 });
    await destroyDisposeEntered.promise;
    await expect(secondDestroyTask).rejects.toMatchObject({ status: 404 });
    expect(destroyLoads).toBe(1);
    destroyDisposeRelease.resolve();
    await Promise.allSettled(destroyRunnings);
    expect(() => manager.assertCanAcceptTask(rowDestroy.sessionId)).toThrowError(
      expect.objectContaining({ status: 404 }),
    );
    await expect(
      manager.startTask(rowDestroy.sessionId, [userText("three")]),
    ).rejects.toMatchObject({ status: 404 });
    sessions.deleteByProject(rowDestroy.projectId);
    manager.endProjectDeletion(rowDestroy.projectId);
    expect(manager.statusOf(rowDestroy.sessionId)).toBe("idle");
  } finally {
    projLoadRelease.resolve();
    projDisposeRelease.resolve();
    destroyLoadRelease.resolve();
    destroyDisposeRelease.resolve();
    manager.endProjectDeletion(rowDestroy.projectId);
    await manager.shutdown();
    channels.dispose();
    db.close();
  }
});

it("preserves resident runtimes on validation errors, joins self-healed ID locks, and joins overlapping teardowns without cross-scope stalls", async () => {
  const db = openDatabase(":memory:");
  const baseSessions = wire(SessionsRepo, { db });
  let failPostLoadOnce = false;
  const sessions = new Proxy(baseSessions, {
    get(target, prop, receiver) {
      if (prop === "findById") {
        return (id: string) => {
          if (failPostLoadOnce && id === "session-val-resident") {
            failPostLoadOnce = false;
            throw new Error("transient sqlite read failure");
          }
          return target.findById(id);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const channels = new ChannelHub();
  const rowVal = { ...sessionRow("session-val-resident"), projectId: "p-val", agentId: "a-val" };
  const rowHealOld = sessionRow("session-heal-old");
  const healedNewId = "session-heal-new";
  const rowOverlap = { ...sessionRow("session-overlap"), projectId: "p-overlap", agentId: "a-ov" };
  const rowUnrelated = {
    ...sessionRow("session-unrelated"),
    projectId: "p-other",
    agentId: "a-other",
  };
  for (const r of [rowVal, rowHealOld, rowOverlap, rowUnrelated]) baseSessions.insert(r);

  let residentDisposed = 0;
  let candidateDisposed = 0;
  const healLoadEntered = gate();
  const healLoadRelease = gate();
  const healHookEntered = gate();
  const healHookRelease = gate();
  const healRunRelease = gate();
  const overlapDisposeEntered = gate();
  const overlapDisposeRelease = gate();
  const unrelatedDisposeEntered = gate();
  const unrelatedDisposeRelease = gate();

  const manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    loader: {
      load: async (row) => {
        if (row.sessionId === rowVal.sessionId) {
          failPostLoadOnce = true;
          return fakeSession(row.sessionId, {
            dispose() {
              candidateDisposed++;
            },
          });
        }
        if (row.sessionId === rowHealOld.sessionId) {
          healLoadEntered.resolve();
          await healLoadRelease.promise;
          return fakeSession(healedNewId, {
            async runUserPromptHook() {
              healHookEntered.resolve();
              await healHookRelease.promise;
              return { context: "healed hook" };
            },
            async *run() {
              await healRunRelease.promise;
              yield assistantText("done");
            },
          });
        }
        return fakeSession(row.sessionId);
      },
    },
    recorder: { record: async () => {} },
    log: () => {},
  });

  try {
    // 1. Validation error after loader.load disposes only the candidate and keeps the live resident.
    manager.adopt(
      rowVal,
      fakeSession(rowVal.sessionId, {
        dispose() {
          residentDisposed++;
        },
      }),
    );
    manager.invalidateProjectRuntimes(rowVal.projectId);
    await expect(manager.preload(rowVal.sessionId)).rejects.toThrow(
      "transient sqlite read failure",
    );
    await waitFor(() => candidateDisposed === 1);
    expect(residentDisposed).toBe(0);

    // 2. Queued startTask under oldId and concurrent startTask under healedNewId serialize cleanly.
    const preloadHeal = manager.preload(rowHealOld.sessionId);
    await healLoadEntered.promise;
    const oldIdTask = manager.startTask(rowHealOld.sessionId, [userText("from old id")], {
      promptHooks: ["custom"],
    });
    healLoadRelease.resolve();
    await preloadHeal;
    await healHookEntered.promise;

    let secondTaskSettled = false;
    const newIdTask = manager.startTask(healedNewId, [userText("from new id")]).finally(() => {
      secondTaskSettled = true;
    });
    await Promise.resolve();
    expect(secondTaskSettled).toBe(false);

    healHookRelease.resolve();
    const firstLaunched = await oldIdTask;
    expect(firstLaunched).toEqual({ sessionId: healedNewId, queued: false });
    await expect(newIdTask).rejects.toMatchObject({ status: 409, code: "task_in_progress" });
    healRunRelease.resolve();
    await waitFor(() => manager.statusOf(healedNewId) === "idle");

    // 3. Overlapping session + agent teardowns join the same disposer without waiting on unrelated scopes.
    manager.adopt(
      rowUnrelated,
      fakeSession(rowUnrelated.sessionId, {
        async dispose() {
          unrelatedDisposeEntered.resolve();
          await unrelatedDisposeRelease.promise;
        },
      }),
    );
    manager.adopt(
      rowOverlap,
      fakeSession(rowOverlap.sessionId, {
        async dispose() {
          overlapDisposeEntered.resolve();
          await overlapDisposeRelease.promise;
        },
      }),
    );
    const unrelatedTeardown = Promise.all(manager.beginSessionDeletion(rowUnrelated.sessionId));
    await unrelatedDisposeEntered.promise;

    const sessionTeardown = Promise.all(manager.beginSessionDeletion(rowOverlap.sessionId));
    await overlapDisposeEntered.promise;
    let agentTeardownDone = false;
    const agentTeardown = Promise.all(
      manager.beginAgentDeletion(rowOverlap.projectId, rowOverlap.agentId),
    ).then(() => {
      agentTeardownDone = true;
    });
    await Promise.resolve();
    expect(agentTeardownDone).toBe(false);

    overlapDisposeRelease.resolve();
    await Promise.all([sessionTeardown, agentTeardown]);
    expect(agentTeardownDone).toBe(true);
    manager.endSessionDeletion(rowOverlap.sessionId);
    manager.endAgentDeletion(rowOverlap.projectId, rowOverlap.agentId);

    unrelatedDisposeRelease.resolve();
    await unrelatedTeardown;
    manager.endSessionDeletion(rowUnrelated.sessionId);
  } finally {
    healLoadRelease.resolve();
    healHookRelease.resolve();
    healRunRelease.resolve();
    overlapDisposeRelease.resolve();
    unrelatedDisposeRelease.resolve();
    await manager.shutdown();
    expect(residentDisposed).toBe(1);
    channels.dispose();
    db.close();
  }
});

it("guards synchronous and async child-stop failures, identical-runtime reloads, and shutdown during config refresh", async () => {
  const db = openDatabase(":memory:");
  const sessions = wire(SessionsRepo, { db });
  const channels = new ChannelHub();
  const rowSameObj = { ...sessionRow("session-same-obj"), projectId: "p-same", agentId: "a-same" };
  const rowSyncThrow = sessionRow("session-sync-child-throw");
  const rowFallbackAbort = sessionRow("session-fallback-child-abort");
  const rowShutdownRefresh = { ...sessionRow("session-shutdown-refresh"), projectId: "p-refresh" };
  for (const r of [rowSameObj, rowSyncThrow, rowFallbackAbort, rowShutdownRefresh]) {
    sessions.insert(r);
  }

  let sameDisposed = 0;
  const sameRuntime = fakeSession(rowSameObj.sessionId, {
    dispose() {
      sameDisposed++;
    },
  });

  let syncThrowMainDisposed = 0;
  let fallbackMainDisposed = 0;
  const abortedChildren: string[] = [];

  const configReadEntered = gate();
  const configReadRelease = gate();
  let shutdownRefreshLoads = 0;

  const manager = new SessionManager({
    sessions,
    channels,
    sources: new SessionSources(),
    projectConfig: {
      readRaw: async (projectId: string) => {
        if (projectId === rowShutdownRefresh.projectId) {
          configReadEntered.resolve();
          await configReadRelease.promise;
        }
        return {};
      },
    } as never,
    loader: {
      load: async (row) => {
        if (row.sessionId === rowShutdownRefresh.sessionId) {
          shutdownRefreshLoads++;
        }
        return sameRuntime;
      },
    },
    recorder: { record: async () => {} },
    log: () => {},
  });

  try {
    // 1. Reload returning the identical RuntimeSession object keeps it undisposed until shutdown.
    manager.adopt(rowSameObj, sameRuntime);
    manager.invalidateProjectRuntimes(rowSameObj.projectId);
    await manager.preload(rowSameObj.sessionId);
    expect(sameDisposed).toBe(0);

    // 2. Synchronous throw from disposeSubagents() and fallback abort errors do not escape sweepIdle.
    manager.adopt(
      rowSyncThrow,
      fakeSession(rowSyncThrow.sessionId, {
        disposeSubagents() {
          throw new Error("sync child stop boom");
        },
        dispose() {
          syncThrowMainDisposed++;
        },
      }),
    );
    const fallbackRuntime = fakeSession(rowFallbackAbort.sessionId, {
      listBackgroundSubagents: () => [
        { sessionId: "c1", subagentId: "c1", running: false },
        { sessionId: "c2", subagentId: "c2", running: false },
      ],
      abortBackgroundSubagentRun: (childId) => {
        abortedChildren.push(childId);
        if (childId === "c1") throw new Error("sync child abort boom");
        return true;
      },
      dispose() {
        fallbackMainDisposed++;
      },
    });
    delete (fallbackRuntime as { hasRunningBackgroundSubagents?: unknown })
      .hasRunningBackgroundSubagents;
    delete (fallbackRuntime as { disposeSubagents?: unknown }).disposeSubagents;
    manager.adopt(rowFallbackAbort, fallbackRuntime);

    expect(() => manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1)).not.toThrow();
    await waitFor(() => syncThrowMainDisposed === 1 && fallbackMainDisposed === 1);
    expect(abortedChildren).toEqual(["c1", "c2"]);

    // 3. Holding projectConfig.readRaw across shutdown() prevents loader.load from starting afterward.
    const lateStart = manager.startTask(rowShutdownRefresh.sessionId, [userText("after shutdown")]);
    await configReadEntered.promise;
    const shuttingDown = manager.shutdown(50);
    configReadRelease.resolve();
    await shuttingDown;
    await expect(lateStart).rejects.toMatchObject({ status: 503, code: "shutting_down" });
    expect(shutdownRefreshLoads).toBe(0);
  } finally {
    configReadRelease.resolve();
    await manager.shutdown();
    expect(sameDisposed).toBe(1);
    channels.dispose();
    db.close();
  }
});
