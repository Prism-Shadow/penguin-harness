/**
 * Behavior tests for `/permissions` write serialization and fail-safe tightening:
 *
 * Scenarios:
 * - Given a live `InteractiveSession` in `always-ask` and a delayed `PATCH` for confirmed
 *   `allow-all`, when `/permissions always-ask` is issued before the first `PATCH` responds,
 *   then it does not short-circuit as already `always-ask`, serializes behind the first `PATCH`,
 *   re-reads `allow-all` inside the queue, sends a second `PATCH` for `always-ask`, and leaves
 *   both backend and local session in `always-ask`.
 * - Given consecutive direct `/permissions` commands issued without awaiting prior roundtrips,
 *   then writes enqueue immediately in order, duplicate targets skip redundant `PATCH`es after
 *   re-reading inside the queue, broadening to `allow-all` while a tighten is in flight still
 *   requires explicit confirmation instead of short-circuiting, and separate controller instances
 *   do not share a global lock.
 * - Given a live `runTui` session in `allow-all` with a delayed tighten `PATCH`, when the user
 *   runs `/permissions always-ask` and immediately submits an ordinary message, then the message
 *   never overtakes the restriction and only posts once the session is in `always-ask`.
 * - Given a live `runTui` session in `allow-all` whose tighten `PATCH` fails, when a message is
 *   queued behind `/permissions always-ask`, then the queued message is not executed with stale
 *   `allow-all` permissions, the draft is restored (and can be deliberately sent afterward),
 *   whereas a failed broaden from `deny-all` does not block a queued message.
 * - Given a session generation bump while a `PATCH` is in flight, then the late response is
 *   discarded without mutating local state or emitting an updated notice.
 */
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import { assistantText, taskBegin, taskEnd, userText } from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootstrapInteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/bootstrap";
import { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import type { ScreenSyncController } from "../src/chrome.js";
import { getTuiCopy } from "../src/copy.js";
import type { LaunchController } from "../src/launch.js";
import { createPermissionsController } from "../src/permissions.js";
import type { NoticeTone, PenguinTuiScreen, PickerOptions } from "../src/screen/types.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

class FakeTerminal implements Terminal {
  columns = 120;
  rows = 34;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  start(onInput: (data: string) => void): void {
    this.started = true;
    this.onInput = onInput;
  }
  stop(): void {
    this.started = false;
    this.onInput = undefined;
  }
  async drainInput(): Promise<void> {}
  write(data: string): void {
    this.writes.push(data);
  }
  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }
  pasteAndSubmit(text: string): void {
    this.send(`\x1b[200~${text}\x1b[201~`);
    this.send("\r");
  }
  mark(): number {
    return this.writes.length;
  }
  outputSince(offset: number): string {
    return stripTerminalSequences(this.writes.slice(offset).join(""));
  }
}

function createFifoLaunchStub(isBusy: () => boolean = () => false): LaunchController {
  let tail: Promise<void> = Promise.resolve();
  return {
    enqueue(task: () => Promise<void>): Promise<void> {
      const next = tail.then(task, task);
      tail = next.catch(() => undefined);
      return next;
    },
    isBusy,
  } as unknown as LaunchController;
}

function taskInputText(body: Record<string, unknown> | undefined): string {
  const input = body?.input as Array<{ text?: string }> | undefined;
  return input?.[0]?.text ?? "";
}

function launchTui(
  opts: Partial<InteractiveLaunchOptions> = {},
  runtime: Omit<TuiRuntimeOptions, "terminal" | "out"> = {},
) {
  const term = new FakeTerminal();
  const done = runTui({ approvalMode: "always-ask", verbose: false, ...opts }, getMessages("en"), {
    terminal: term,
    out: { write: () => true },
    color: false,
    spinnerIntervalMs: 0,
    processHooks: false,
    ...runtime,
  });
  return { term, done };
}

async function createLiveSessionController(
  sessionId: string,
  opts: {
    confirmAllowAll?: boolean;
    onOpenPicker?: (options: PickerOptions<unknown>) => void;
    launch?: LaunchController;
  } = {},
) {
  const t = getMessages("en");
  const boot = await bootstrapInteractiveSession(
    { resume: sessionId, approvalMode: "always-ask", verbose: false },
    t,
  );
  if (!boot.ok) throw new Error(`Failed to bootstrap ${sessionId}`);
  const transcript = new Transcript({ sessionId });
  const session = new InteractiveSession(boot.bootstrap, t, {
    renderer: () => transcript,
    approvalPrompt: async () => "deny",
  });
  let gen = 0;
  let overlayToken = 0;
  const notices: Array<{ text: string; tone?: NoticeTone }> = [];
  const flashes: Array<{ text: string; tone?: NoticeTone }> = [];
  const errors: unknown[] = [];
  let pickerCalls = 0;

  const screen = {
    openPicker: async (options: PickerOptions<unknown>) => {
      pickerCalls += 1;
      opts.onOpenPicker?.(options);
      if (options.items.some((item) => item.id === "confirm")) {
        const id = opts.confirmAllowAll === false ? "cancel" : "confirm";
        return options.items.find((item) => item.id === id) ?? null;
      }
      return null;
    },
  } as unknown as PenguinTuiScreen;

  const controller = createPermissionsController({
    locale: "en",
    t,
    copy: getTuiCopy("en"),
    launch: opts.launch ?? createFifoLaunchStub(),
    chrome: { sync: () => {} } as unknown as ScreenSyncController,
    getScreen: () => screen,
    getSession: () => session,
    getTranscript: () => transcript,
    getGeneration: () => gen,
    isLeaving: () => false,
    isApprovalActive: () => false,
    guardOverlayAllowed: () => true,
    nextOverlayToken: () => ++overlayToken,
    isOverlayCurrent: (g, tok) => g === gen && tok === overlayToken,
    addNotice: (text, tone) => notices.push({ text, tone }),
    flashNotice: (text, tone) => flashes.push({ text, tone }),
    addErrorNotice: (err) => errors.push(err),
  });

  return {
    session,
    controller,
    notices,
    flashes,
    errors,
    getPickerCalls: () => pickerCalls,
    bumpGeneration: () => {
      gen += 1;
    },
  };
}

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(() => {
  vi.useRealTimers();
  uninstall();
  vi.restoreAllMocks();
});

describe("/permissions serialization and fail-safe tightening", () => {
  it("serializes delayed allow-all followed by /permissions always-ask and re-reads inside the queue", async () => {
    const seeded = server.addSession({
      sessionId: "sess-race-p1",
      approvalMode: "always-ask",
      workspace: "/tmp/race-p1",
    });

    const realFetch = globalThis.fetch;
    let releaseFirstPatch!: () => void;
    let firstPatchStarted!: () => void;
    const firstPatchReady = new Promise<void>((res) => {
      firstPatchStarted = res;
    });
    let patchCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "PATCH" && url.includes(`/api/sessions/${seeded.sessionId}`)) {
        patchCount += 1;
        if (patchCount === 1) {
          firstPatchStarted();
          await new Promise<void>((res) => {
            releaseFirstPatch = res;
          });
        }
      }
      return realFetch(input, init);
    });

    const harness = await createLiveSessionController(seeded.sessionId, { confirmAllowAll: true });

    // Confirm allow-all: first PATCH starts and is held in flight while local state is still always-ask.
    const allowAllDone = harness.controller.handleCommand({ ok: true, mode: "allow-all" }, 0);
    await firstPatchReady;
    expect(harness.session.session?.approvalMode).toBe("always-ask");
    expect(patchCount).toBe(1);

    // Before the first PATCH finishes, revert via /permissions always-ask:
    // must NOT short-circuit as "already always-ask" and must NOT send PATCH #2 concurrently.
    const revertDone = harness.controller.handleCommand({ ok: true, mode: "always-ask" }, 0);
    await Promise.resolve();
    await Promise.resolve();
    expect(patchCount).toBe(1);
    expect(harness.notices.some((n) => n.text.includes("already always-ask"))).toBe(false);

    releaseFirstPatch();
    await Promise.all([allowAllDone, revertDone]);

    expect(patchCount).toBe(2);
    expect(seeded.patches).toEqual([{ approvalMode: "allow-all" }, { approvalMode: "always-ask" }]);
    expect(seeded.approvalMode).toBe("always-ask");
    expect(harness.session.session?.approvalMode).toBe("always-ask");
  });

  it("supports consecutive direct commands without pre-enqueue roundtrip, re-reads duplicates, requires confirm over in-flight tighten, and avoids a global lock", async () => {
    const seededA = server.addSession({
      sessionId: "sess-race-seq-a",
      approvalMode: "always-ask",
      workspace: "/tmp/race-seq-a",
    });
    const seededB = server.addSession({
      sessionId: "sess-race-seq-b",
      approvalMode: "always-ask",
      workspace: "/tmp/race-seq-b",
    });

    const realFetch = globalThis.fetch;
    let releaseAFirst!: () => void;
    let aFirstStarted!: () => void;
    const aFirstReady = new Promise<void>((res) => {
      aFirstStarted = res;
    });
    let aPatchCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "PATCH" && url.includes(`/api/sessions/${seededA.sessionId}`)) {
        aPatchCount += 1;
        if (aPatchCount === 1) {
          aFirstStarted();
          await new Promise<void>((res) => {
            releaseAFirst = res;
          });
        }
      }
      return realFetch(input, init);
    });

    const harnessA = await createLiveSessionController(seededA.sessionId);
    const harnessB = await createLiveSessionController(seededB.sessionId);

    // Fire three direct commands synchronously back-to-back without awaiting.
    const p1 = harnessA.controller.handleCommand({ ok: true, mode: "read-only" }, 0);
    const p2 = harnessA.controller.handleCommand({ ok: true, mode: "deny-all" }, 0);
    const p3 = harnessA.controller.handleCommand({ ok: true, mode: "deny-all" }, 0);
    await aFirstReady;
    expect(aPatchCount).toBe(1);

    // Independent controller B must complete immediately while controller A is held (no global lock).
    await harnessB.controller.handleCommand({ ok: true, mode: "deny-all" }, 0);
    expect(seededB.approvalMode).toBe("deny-all");
    expect(aPatchCount).toBe(1);

    releaseAFirst();
    await Promise.all([p1, p2, p3]);

    expect(seededA.patches).toEqual([{ approvalMode: "read-only" }, { approvalMode: "deny-all" }]);
    expect(seededA.approvalMode).toBe("deny-all");
    expect(harnessA.notices.some((n) => n.text.includes("already deny-all"))).toBe(true);

    // Broadening to allow-all while a tighten (allow-all -> always-ask) is in flight
    // must still prompt for confirmation instead of short-circuiting on stale allow-all.
    const seededC = server.addSession({
      sessionId: "sess-race-broaden",
      approvalMode: "allow-all",
      workspace: "/tmp/race-broaden",
    });
    let releaseCFirst!: () => void;
    let cFirstStarted!: () => void;
    const cFirstReady = new Promise<void>((res) => {
      cFirstStarted = res;
    });
    let cPatchCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "PATCH" && url.includes(`/api/sessions/${seededC.sessionId}`)) {
        cPatchCount += 1;
        if (cPatchCount === 1) {
          cFirstStarted();
          await new Promise<void>((res) => {
            releaseCFirst = res;
          });
        }
      }
      return realFetch(input, init);
    });

    const harnessC = await createLiveSessionController(seededC.sessionId, {
      confirmAllowAll: true,
    });
    const tightenDone = harnessC.controller.handleCommand({ ok: true, mode: "always-ask" }, 0);
    await cFirstReady;
    const broadenDone = harnessC.controller.handleCommand({ ok: true, mode: "allow-all" }, 0);
    await vi.waitFor(() => expect(harnessC.getPickerCalls()).toBe(1));
    expect(harnessC.notices.some((n) => n.text.includes("already allow-all"))).toBe(false);

    releaseCFirst();
    await Promise.all([tightenDone, broadenDone]);
    expect(seededC.patches).toEqual([
      { approvalMode: "always-ask" },
      { approvalMode: "allow-all" },
    ]);
    expect(seededC.approvalMode).toBe("allow-all");
  });

  it("prevents an ordinary message from overtaking a direct /permissions restriction in runTui", async () => {
    const seeded = server.addSession({
      sessionId: "sess-race-order",
      approvalMode: "allow-all",
      workspace: "/tmp/race-order",
    });
    server.onTask = () => [taskBegin(), userText("run check"), assistantText("ok"), taskEnd()];

    const realFetch = globalThis.fetch;
    let releasePatch!: () => void;
    let patchStarted!: () => void;
    const patchReady = new Promise<void>((res) => {
      patchStarted = res;
    });
    let modeWhenTaskPosted: string | undefined;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "PATCH" && url.includes(`/api/sessions/${seeded.sessionId}`)) {
        patchStarted();
        await new Promise<void>((res) => {
          releasePatch = res;
        });
      }
      if (init?.method === "POST" && url.includes(`/api/sessions/${seeded.sessionId}/tasks`)) {
        modeWhenTaskPosted = seeded.approvalMode;
      }
      return realFetch(input, init);
    });

    const tui = launchTui({ resume: seeded.sessionId });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Submit restriction and immediately submit an ordinary message back-to-back.
    tui.term.pasteAndSubmit("/permissions always-ask");
    tui.term.pasteAndSubmit("run check");
    await patchReady;
    await Promise.resolve();
    await Promise.resolve();

    // Ordinary send must wait behind the in-flight tighten PATCH.
    expect(seeded.tasks).toHaveLength(0);
    expect(modeWhenTaskPosted).toBeUndefined();

    releasePatch();
    await vi.waitFor(() => expect(seeded.tasks).toHaveLength(1));
    expect(modeWhenTaskPosted).toBe("always-ask");
    expect(seeded.approvalMode).toBe("always-ask");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("blocks a queued message and preserves its draft when a tighten fails, while allowing later deliberate sends and failed broadens", async () => {
    const seeded = server.addSession({
      sessionId: "sess-race-fail-tighten",
      approvalMode: "allow-all",
      workspace: "/tmp/race-fail-tighten",
    });
    server.onTask = (_session, body) => [
      taskBegin(),
      userText(taskInputText(body)),
      assistantText("ok"),
      taskEnd(),
    ];

    const realFetch = globalThis.fetch;
    let releasePatch!: () => void;
    let patchStarted!: () => void;
    const patchReady = new Promise<void>((res) => {
      patchStarted = res;
    });
    let failNextPatch = true;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "PATCH" && url.includes(`/api/sessions/${seeded.sessionId}`)) {
        if (failNextPatch) {
          failNextPatch = false;
          patchStarted();
          await new Promise<void>((res) => {
            releasePatch = res;
          });
          return new Response(JSON.stringify({ error: "permission update rejected" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
      }
      return realFetch(input, init);
    });

    const tui = launchTui({ resume: seeded.sessionId });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    const mark = tui.term.mark();
    tui.term.pasteAndSubmit("/permissions always-ask");
    tui.term.pasteAndSubmit("delete temp files");
    await patchReady;

    releasePatch();
    await vi.waitFor(() =>
      expect(tui.term.outputSince(mark)).toContain(
        "Your message was not sent and has been restored to the input.",
      ),
    );
    // Queued message MUST NOT execute with stale allow-all permissions.
    expect(seeded.tasks).toHaveLength(0);
    expect(seeded.approvalMode).toBe("allow-all");

    // Draft was genuinely restored to the input, and deliberate submission after seeing the failure works.
    tui.term.send("\r");
    await vi.waitFor(() =>
      expect(seeded.tasks.map((task) => taskInputText(task))).toEqual(["delete temp files"]),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // Failed broaden (deny-all -> read-only): queued message still runs safely under stricter deny-all.
    const strictSeeded = server.addSession({
      sessionId: "sess-race-fail-broaden",
      approvalMode: "deny-all",
      workspace: "/tmp/race-fail-broaden",
    });
    let releaseBroaden!: () => void;
    let broadenStarted!: () => void;
    const broadenReady = new Promise<void>((res) => {
      broadenStarted = res;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "PATCH" && url.includes(`/api/sessions/${strictSeeded.sessionId}`)) {
        broadenStarted();
        await new Promise<void>((res) => {
          releaseBroaden = res;
        });
        return new Response(JSON.stringify({ error: "broaden rejected" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }
      return realFetch(input, init);
    });

    const strictTui = launchTui({ resume: strictSeeded.sessionId });
    await vi.waitFor(() => expect(strictTui.term.started).toBe(true));

    strictTui.term.pasteAndSubmit("/permissions read-only");
    strictTui.term.pasteAndSubmit("safe check");
    await broadenReady;
    releaseBroaden();

    await vi.waitFor(() =>
      expect(strictSeeded.tasks.map((task) => taskInputText(task))).toEqual(["safe check"]),
    );
    expect(strictSeeded.approvalMode).toBe("deny-all");

    strictTui.term.pasteAndSubmit("/exit");
    await strictTui.done;
  });

  it("discards a late PATCH response if session generation changes while in flight", async () => {
    const seeded = server.addSession({
      sessionId: "sess-race-gen",
      approvalMode: "always-ask",
      workspace: "/tmp/race-gen",
    });

    const realFetch = globalThis.fetch;
    let releasePatch!: () => void;
    let patchStarted!: () => void;
    const patchReady = new Promise<void>((res) => {
      patchStarted = res;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "PATCH" && url.includes(`/api/sessions/${seeded.sessionId}`)) {
        patchStarted();
        await new Promise<void>((res) => {
          releasePatch = res;
        });
      }
      return realFetch(input, init);
    });

    const harness = await createLiveSessionController(seeded.sessionId);
    const done = harness.controller.handleCommand({ ok: true, mode: "read-only" }, 0);
    await patchReady;

    harness.bumpGeneration();
    releasePatch();
    await done;

    expect(harness.session.session?.approvalMode).toBe("always-ask");
    expect(harness.flashes).toHaveLength(0);
    expect(harness.errors).toHaveLength(0);
  });
});
