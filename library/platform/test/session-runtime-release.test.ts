/**
 * A runtime the active table lets go of without a deletion still owns an environment: MCP
 * server processes, the sandbox helper. Whatever path drops it — idle eviction, a reload that
 * replaces it, a switch that did not move it, a load a deletion overtook — disposes it, and a
 * deletion that begins while that disposal runs waits for it. One that a reload replaced while
 * background work of its own still ran stays until what that work reports has been handed over,
 * and is the Session's own again when it was replaced for a model switch that is then refused.
 * One with Trace records the disk refuses is not dropped: they are in its memory alone.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userText, type AmspRecord } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { SessionManager, type SessionLoader } from "../src/session-manager.js";
import { fakeSession, sessionRow, uniqueSessionId } from "./fixtures/session.js";
import { waitFor } from "./helpers.js";

const gate = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

/** Lets the disposal a release starts in the background run to its end. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("a runtime dropped from the active table", () => {
  let db: ReturnType<typeof openDatabase>;
  let sessions: SessionsRepo;
  let channels: ChannelHub;
  let manager: SessionManager;
  let loader: SessionLoader;
  /** Runtime ids in the order they were disposed. */
  let disposed: string[];
  let loads: number;

  /** A runtime that records its disposal under `name`. */
  const runtime = (sessionId: string, name: string) =>
    fakeSession(sessionId, {
      dispose: () => {
        disposed.push(name);
      },
    });

  beforeEach(() => {
    db = openDatabase(":memory:", [SESSION_SCHEMA]);
    sessions = wire(SessionsRepo, { db });
    channels = new ChannelHub();
    disposed = [];
    loads = 0;
    loader = {
      load: async (row) => runtime(row.sessionId, `loaded-${++loads}`),
    };
    manager = new SessionManager({
      sessions,
      channels,
      sources: new SessionSources(),
      loader: { load: (row, opts) => loader.load(row, opts) },
      recorder: { record: async () => {} },
      log: () => {},
    });
  });

  afterEach(async () => {
    await manager.shutdown();
    channels.dispose();
    db.close();
  });

  const adopted = (name = "adopted") => {
    const row = sessionRow(uniqueSessionId());
    sessions.insert(row);
    manager.adopt(row, runtime(row.sessionId, name));
    return row;
  };

  it("is disposed when idle eviction drops it", async () => {
    adopted();

    manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
    await settle();

    expect(disposed).toEqual(["adopted"]);
  });

  it("is disposed when a reload after a config change replaces it", async () => {
    const row = adopted();

    manager.invalidateProjectRuntimes(row.projectId);
    await manager.preload(row.sessionId);
    manager.invalidateProjectRuntimes(row.projectId);
    await manager.preload(row.sessionId);
    await settle();

    expect(disposed).toEqual(["adopted", "loaded-1"]);
  });

  it("is kept while a background process it started still runs, when a reload replaces it", async () => {
    const row = sessionRow(uniqueSessionId());
    sessions.insert(row);
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        listBackgroundCommands: () => [
          { processId: "p1", pid: 1, cmd: "serve", cwd: "/tmp/w", startedAt: 0, running: true },
        ],
        dispose: () => {
          disposed.push("serving");
        },
      }),
    );

    manager.invalidateProjectRuntimes(row.projectId);
    await manager.preload(row.sessionId);
    await settle();

    expect(disposed).toEqual([]);
  });

  it("stays loaded while the disk refuses its Trace, and is let go once that is saved", async () => {
    let saved = false;
    const row = sessionRow(uniqueSessionId());
    sessions.insert(row);
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        unsavedTrace: () =>
          saved ? null : { reason: "disk_full", since: "2026-12-23T00:00:00Z", records: 2 },
        dispose: () => {
          disposed.push("unsaved");
        },
      }),
    );

    manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
    manager.invalidateProjectRuntimes(row.projectId);
    await manager.preload(row.sessionId);
    await settle();
    expect(disposed).toEqual([]);
    expect(loads).toBe(0);

    saved = true;
    await manager.preload(row.sessionId);
    await settle();
    expect(disposed).toEqual(["unsaved"]);
    expect(loads).toBe(1);
  });

  it("still hands over what its background work reports after a reload replaced it", async () => {
    const row = sessionRow(uniqueSessionId());
    sessions.insert(row);
    const report = userText("[background_task_done] the build is through", "harness");
    let running = true;
    let queue: AmspRecord[] = [];
    let tell = (): void => {};
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        hasRunningBackgroundSubagents: () => running,
        onBackgroundNotice: (listener) => (tell = listener),
        hasPendingBackgroundNotices: () => queue.length > 0,
        takeBackgroundNotices: () => queue.splice(0),
        dispose: () => {
          disposed.push("working");
        },
      }),
    );
    const heard: AmspRecord[][] = [];
    const busy = gate();
    loader = {
      load: async (loaded) =>
        fakeSession(loaded.sessionId, {
          async *run(input) {
            heard.push(input);
            await busy.promise;
          },
        }),
    };
    manager.invalidateProjectRuntimes(row.projectId);
    await manager.startTask(row.sessionId, [userText("go on")]);

    // It ends while the Session is at work, and nobody looks at the old runtime's queue then.
    queue = [report];
    running = false;
    tell();
    manager.sweepIdle();
    await settle();
    expect(disposed).toEqual([]);
    busy.resolve();
    await waitFor(() => heard.length === 2);

    expect(heard[1]).toEqual([report]);
    await waitFor(() => manager.statusOf(row.sessionId) === "idle");
    manager.sweepIdle();
    await settle();
    expect(disposed).toEqual(["working"]);
  });

  it("hands over a report that comes while the runtime replacing it is loading", async () => {
    const row = sessionRow(uniqueSessionId());
    sessions.insert(row);
    const report = userText("[background_task_done] the build is through", "harness");
    let running = true;
    let queue: AmspRecord[] = [];
    let tell = (): void => {};
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        hasRunningBackgroundSubagents: () => running,
        onBackgroundNotice: (listener) => (tell = listener),
        hasPendingBackgroundNotices: () => queue.length > 0,
        takeBackgroundNotices: () => queue.splice(0),
      }),
    );
    const heard: AmspRecord[][] = [];
    const loading = gate();
    const proceed = gate();
    loader = {
      load: async (loaded) => {
        loading.resolve();
        await proceed.promise;
        return fakeSession(loaded.sessionId, {
          async *run(input) {
            heard.push(input);
          },
        });
      },
    };
    manager.invalidateProjectRuntimes(row.projectId);
    const go = userText("go on");
    const started = manager.startTask(row.sessionId, [go]);
    await loading.promise;
    queue = [report];
    running = false;
    tell();
    proceed.resolve();
    await started;
    await waitFor(() => heard.length === 2);

    expect(heard).toEqual([[go], [report]]);
  });

  it("is disposed when a deletion overtakes the load that produced it", async () => {
    const row = sessionRow(uniqueSessionId());
    sessions.insert(row);
    const loading = gate();
    const proceed = gate();
    loader = {
      load: async (loaded) => {
        loading.resolve();
        await proceed.promise;
        return runtime(loaded.sessionId, "overtaken");
      },
    };

    const preload = manager.preload(row.sessionId);
    await loading.promise;
    const removal = manager.beginSessionDeletion(row.sessionId);
    proceed.resolve();
    await preload;
    await Promise.all(removal);
    await settle();
    manager.endSessionDeletion(row.sessionId);

    expect(disposed).toEqual(["overtaken"]);
  });

  it("is disposed when a model switch that did not move it drops it", async () => {
    const row = sessionRow(uniqueSessionId());
    sessions.insert(row);
    loader = {
      load: async (loaded, opts) => {
        if (!opts?.switchTo) {
          throw new HttpError(409, "session_unrecoverable", "The Session's model is gone.");
        }
        return fakeSession(loaded.sessionId, {
          async *switchModel() {
            throw new Error("the target refused");
          },
          dispose: () => {
            disposed.push("stranded");
          },
        });
      },
    };

    await expect(
      manager.startSwitch(row.sessionId, { provider: "custom", modelId: "m2" }),
    ).rejects.toThrow("the target refused");
    await settle();

    expect(disposed).toEqual(["stranded"]);
  });

  it.each([
    ["at once", "afterwards"],
    ["later", "afterwards"],
    ["later", "meanwhile"],
  ])(
    "is the Session's own again when a switch off a deleted model is refused %s and its work ends %s",
    async (refused, ends) => {
      const row = sessionRow(uniqueSessionId());
      sessions.insert(row);
      const report = userText("[background_task_done] the build is through", "harness");
      let running = true;
      let queue: AmspRecord[] = [];
      let tell = (): void => {};
      const heard: AmspRecord[][] = [];
      manager.adopt(
        row,
        fakeSession(row.sessionId, {
          hasRunningBackgroundSubagents: () => running,
          onBackgroundNotice: (listener) => (tell = listener),
          hasPendingBackgroundNotices: () => queue.length > 0,
          takeBackgroundNotices: () => queue.splice(0),
          async *run(input) {
            heard.push(input);
          },
          dispose: () => {
            disposed.push("working");
          },
        }),
      );
      const switching = gate();
      loader = {
        load: async (loaded, opts) => {
          if (!opts?.switchTo) {
            throw new HttpError(409, "session_unrecoverable", "The Session's model is gone.");
          }
          return fakeSession(loaded.sessionId, {
            async *switchModel() {
              if (refused === "later") {
                yield userText("Summarize.", "harness");
                await switching.promise;
              }
              throw new Error("the target refused");
            },
            dispose: () => {
              disposed.push("stranded");
            },
          });
        },
      };
      const end = async () => {
        queue = [report];
        running = false;
        tell();
        await settle();
      };
      manager.invalidateProjectRuntimes(row.projectId);
      const target = { provider: "custom", modelId: "m2" };
      const started = manager.startSwitch(row.sessionId, target);
      if (refused === "later") await started;
      else await expect(started).rejects.toThrow("the target refused");
      if (ends === "meanwhile") await end();
      expect(heard).toEqual([]);
      switching.resolve();
      await waitFor(() => disposed.length > 0);
      if (ends === "afterwards") {
        const next = manager.startTask(row.sessionId, [userText("go on")]);
        await expect(next).rejects.toThrow("The Session's model is gone.");
        await end();
      }

      await waitFor(() => heard.length > 0);
      expect(heard).toEqual([[report]]);
      expect(disposed).toEqual(["stranded"]);
      await manager.shutdown();
      expect(disposed).toEqual(["stranded", "working"]);
    },
  );

  it("holds back a deletion that begins while its disposal still runs", async () => {
    const row = sessionRow(uniqueSessionId());
    sessions.insert(row);
    const disposing = gate();
    const finish = gate();
    manager.adopt(
      row,
      fakeSession(row.sessionId, {
        async dispose() {
          disposing.resolve();
          await finish.promise;
          disposed.push("slow");
        },
      }),
    );

    manager.sweepIdle(Date.now() + 60 * 60 * 1000, 1);
    await disposing.promise;
    let removed = false;
    const removal = Promise.all(manager.beginSessionDeletion(row.sessionId)).then(() => {
      removed = true;
    });
    await settle();

    expect(removed).toBe(false);
    expect(manager.sessionInUse(row.sessionId)).toBe(true);
    finish.resolve();
    await removal;
    manager.endSessionDeletion(row.sessionId);
    expect(disposed).toEqual(["slow"]);
    expect(manager.sessionInUse(row.sessionId)).toBe(false);
  });
});
