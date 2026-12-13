/**
 * Penguin TUI screen terminal-mode cleanup, OS signal semantics, stdin EOF/close,
 * uncaught fatal exit, and suspend/resume safety.
 *
 * Scenarios:
 * - Given a lifecycle guard installed on a process with no other signal listeners, when
 *   SIGINT, SIGTERM, or SIGHUP fires, it uninstalls all hooks, invokes restore once, and
 *   re-raises the signal on POSIX (or exits with 128+code on Windows / restricted kill).
 * - Given another listener already registered for SIGTERM, when SIGTERM fires, the guard
 *   restores terminal modes and uninstalls its own hooks without killing or exiting so the
 *   other listener keeps normal Node signal semantics.
 * - Given a platform that rejects registering SIGHUP, install still registers the remaining
 *   signals and uninstall cleans up only what was registered without throwing or leaking.
 * - Given stdin emitting `end` or `close`, the guard uninstalls all hooks and triggers restore
 *   exactly once without duplicating teardown when both events fire.
 * - Given an uncaught exception firing `uncaughtExceptionMonitor`, the guard uninstalls hooks
 *   and triggers restore without swallowing or intercepting the exception.
 * - Given repeated `suspend()`/`resume()` and `start()`/`stop()` cycles on a screen with
 *   `processHooks: true`, process listener counts never grow (zero duplicate hooks) and return
 *   to baseline while suspended, stopped, or disposed.
 * - Given a suspended screen, `renderNow()`, `requestRender()`, `openPicker()`, `openHelp()`,
 *   and synthetic input are safely suppressed without writing to the terminal; `stop()` while
 *   suspended cancels a later `resume()`, and `dispose()` while suspended does not drain/stop again.
 * - Given `terminal.start()` throwing inside `start()`, no hooks leak and `isRunning()` stays false.
 * - Given a real Node process running `createTuiScreen()` over `ProcessTerminal` with an active
 *   approval and busy session:
 *   - on `SIGTERM` (POSIX), terminal modes (`\x1b[?25h`, `\x1b[?2004l`, `\x1b[<u`) are restored,
 *     no intents or approval decisions are emitted, and the process terminates with signal `SIGTERM`;
 *   - on stdin EOF (`end`/`close`), terminal modes are restored promptly and exactly one
 *     `{ type: "leave", reason: "eof" }` intent is emitted without abort or approval decisions;
 *   - on an uncaught fatal error, terminal modes are restored without swallowing the crash or
 *     emitting intents or approval decisions;
 *   - on direct `process.exit()`, terminal modes are restored synchronously before exit without
 *     emitting intents or approval decisions.
 */
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTuiScreen,
  type PenguinTuiScreen,
  type ScreenIntent,
} from "../src/tui/screen/index.js";
import {
  createTerminalLifecycleGuard,
  type LifecycleRestoreContext,
  type LifecycleRestoreReason,
  type LifecycleTargetProcess,
  type LifecycleTargetStdin,
} from "../src/tui/screen/lifecycle.js";

const SCREEN_INDEX_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src/tui/screen/index.ts",
);
const TSX_LOADER = import.meta.resolve("tsx");

class FakeProcess extends EventEmitter implements LifecycleTargetProcess {
  readonly pid = 4242;
  platform: NodeJS.Platform;
  killed: Array<{ pid: number; signal?: NodeJS.Signals | number }> = [];
  exited: Array<number | undefined> = [];
  throwOnKill = false;
  unsupportedSignals = new Set<string>();

  constructor(platform: NodeJS.Platform = "linux") {
    super();
    this.platform = platform;
  }

  override on(event: string, listener: (...args: unknown[]) => void): this {
    if (this.unsupportedSignals.has(event)) {
      throw new Error(`Unsupported signal: ${event}`);
    }
    return super.on(event, listener);
  }

  kill(pid: number, signal?: NodeJS.Signals | number): boolean {
    if (this.throwOnKill) throw new Error("EACCES");
    this.killed.push({ pid, signal });
    return true;
  }

  exit(code?: number): never {
    this.exited.push(code);
    return undefined as never;
  }
}

class FakeStdin extends EventEmitter implements LifecycleTargetStdin {
  isTTY = true;
  rawMode: boolean | null = null;
  paused = false;

  setRawMode(mode: boolean): void {
    this.rawMode = mode;
  }

  pause(): void {
    this.paused = true;
  }
}

class FakeTerminal implements Terminal {
  columns = 80;
  rows = 24;
  kittyProtocolActive = false;
  started = false;
  startCount = 0;
  stopCount = 0;
  drainCount = 0;
  cursorVisible = true;
  writes: string[] = [];
  throwOnStart = false;
  private onInput?: (data: string) => void;

  start(onInput: (data: string) => void): void {
    if (this.throwOnStart) throw new Error("tty open failed");
    this.started = true;
    this.startCount += 1;
    this.onInput = onInput;
  }
  stop(): void {
    this.started = false;
    this.stopCount += 1;
    this.onInput = undefined;
  }
  async drainInput(): Promise<void> {
    this.drainCount += 1;
  }
  write(data: string): void {
    this.writes.push(data);
  }
  moveBy(): void {}
  hideCursor(): void {
    this.cursorVisible = false;
  }
  showCursor(): void {
    this.cursorVisible = true;
  }
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }
}

const activeScreens: PenguinTuiScreen[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

afterEach(async () => {
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
});

describe("TUI screen lifecycle guard (unit)", () => {
  it("restores once, uninstalls all hooks, and re-raises POSIX signals when no external listener exists", () => {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      const proc = new FakeProcess("linux");
      const stdin = new FakeStdin();
      const restores: Array<{ reason: LifecycleRestoreReason; context: LifecycleRestoreContext }> =
        [];

      const guard = createTerminalLifecycleGuard({
        enabled: true,
        attachStdin: true,
        proc,
        stdin,
        onRestore: (reason, context) => restores.push({ reason, context }),
      });
      guard.install();
      expect(guard.isInstalled()).toBe(true);

      proc.emit(signal);

      expect(restores).toEqual([{ reason: "signal", context: { signal, willTerminate: true } }]);
      expect(proc.killed).toEqual([{ pid: 4242, signal }]);
      expect(proc.exited).toEqual([]);
      expect(guard.isInstalled()).toBe(false);
      expect(proc.listenerCount("SIGINT")).toBe(0);
      expect(proc.listenerCount("SIGTERM")).toBe(0);
      expect(proc.listenerCount("SIGHUP")).toBe(0);
      expect(proc.listenerCount("exit")).toBe(0);
      expect(proc.listenerCount("uncaughtExceptionMonitor")).toBe(0);
      expect(stdin.listenerCount("end")).toBe(0);
      expect(stdin.listenerCount("close")).toBe(0);
    }
  });

  it("falls back to exit(128 + signo) on Windows or when process.kill throws", () => {
    const winProc = new FakeProcess("win32");
    const winGuard = createTerminalLifecycleGuard({
      enabled: true,
      attachStdin: false,
      proc: winProc,
      onRestore: () => {},
    });
    winGuard.install();
    winProc.emit("SIGINT");
    expect(winProc.killed).toEqual([]);
    expect(winProc.exited).toEqual([130]);

    const restrictedProc = new FakeProcess("linux");
    restrictedProc.throwOnKill = true;
    const restrictedGuard = createTerminalLifecycleGuard({
      enabled: true,
      attachStdin: false,
      proc: restrictedProc,
      onRestore: () => {},
    });
    restrictedGuard.install();
    restrictedProc.emit("SIGTERM");
    expect(restrictedProc.exited).toEqual([143]);
  });

  it("does not terminate the process when another signal listener exists", () => {
    const proc = new FakeProcess("linux");
    const hostHandler = vi.fn();
    proc.on("SIGTERM", hostHandler);

    const restores: Array<{ reason: LifecycleRestoreReason; willTerminate: boolean }> = [];
    const guard = createTerminalLifecycleGuard({
      enabled: true,
      attachStdin: false,
      proc,
      onRestore: (reason, ctx) => restores.push({ reason, willTerminate: ctx.willTerminate }),
    });
    guard.install();

    proc.emit("SIGTERM");

    expect(restores).toEqual([{ reason: "signal", willTerminate: false }]);
    expect(hostHandler).toHaveBeenCalledTimes(1);
    expect(proc.killed).toEqual([]);
    expect(proc.exited).toEqual([]);
    expect(proc.listenerCount("SIGTERM")).toBe(1);
  });

  it("skips unsupported signals gracefully without leaking other listeners", () => {
    const proc = new FakeProcess("win32");
    proc.unsupportedSignals.add("SIGHUP");

    const guard = createTerminalLifecycleGuard({
      enabled: true,
      attachStdin: false,
      proc,
      onRestore: () => {},
    });
    guard.install();
    expect(proc.listenerCount("SIGINT")).toBe(1);
    expect(proc.listenerCount("SIGTERM")).toBe(1);
    expect(proc.listenerCount("SIGHUP")).toBe(0);

    guard.uninstall();
    expect(proc.listenerCount("SIGINT")).toBe(0);
    expect(proc.listenerCount("SIGTERM")).toBe(0);
  });

  it("restores exactly once on stdin end/close and on uncaughtExceptionMonitor without swallowing", () => {
    const proc = new FakeProcess("linux");
    const stdin = new FakeStdin();
    const reasons: LifecycleRestoreReason[] = [];

    const guard = createTerminalLifecycleGuard({
      enabled: true,
      attachStdin: true,
      proc,
      stdin,
      onRestore: (reason) => reasons.push(reason),
    });
    guard.install();

    stdin.emit("end");
    stdin.emit("close");
    expect(reasons).toEqual(["eof"]);
    expect(stdin.listenerCount("end")).toBe(0);
    expect(stdin.listenerCount("close")).toBe(0);

    // Re-install and simulate uncaughtExceptionMonitor firing
    guard.install();
    proc.emit("uncaughtExceptionMonitor", new Error("boom"));
    expect(reasons).toEqual(["eof", "fatal"]);
    expect(proc.exited).toEqual([]);
    expect(proc.killed).toEqual([]);
    expect(guard.isInstalled()).toBe(false);
  });
});

describe("TUI screen suspend/resume safety and hook leak prevention", () => {
  it("never duplicates process hooks across repeated suspend/resume cycles and leaves zero hooks when stopped", async () => {
    const baseline = {
      exit: process.listenerCount("exit"),
      sigint: process.listenerCount("SIGINT"),
      sigterm: process.listenerCount("SIGTERM"),
      uncaught: process.listenerCount("uncaughtExceptionMonitor"),
    };

    const term = new FakeTerminal();
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        processHooks: true,
      }),
    );

    screen.start();
    // +2 on exit: TuiBase.exitRestoreHandler + lifecycleGuard onExit
    expect(process.listenerCount("exit")).toBe(baseline.exit + 2);
    expect(process.listenerCount("SIGINT")).toBe(baseline.sigint + 1);
    expect(process.listenerCount("SIGTERM")).toBe(baseline.sigterm + 1);
    expect(process.listenerCount("uncaughtExceptionMonitor")).toBe(baseline.uncaught + 1);

    for (let i = 0; i < 3; i += 1) {
      screen.suspend();
      expect(process.listenerCount("exit")).toBe(baseline.exit);
      expect(process.listenerCount("SIGINT")).toBe(baseline.sigint);
      expect(process.listenerCount("SIGTERM")).toBe(baseline.sigterm);
      expect(process.listenerCount("uncaughtExceptionMonitor")).toBe(baseline.uncaught);

      screen.resume();
      expect(process.listenerCount("exit")).toBe(baseline.exit + 2);
      expect(process.listenerCount("SIGINT")).toBe(baseline.sigint + 1);
      expect(process.listenerCount("SIGTERM")).toBe(baseline.sigterm + 1);
      expect(process.listenerCount("uncaughtExceptionMonitor")).toBe(baseline.uncaught + 1);
    }

    await screen.dispose();
    expect(process.listenerCount("exit")).toBe(baseline.exit);
    expect(process.listenerCount("SIGINT")).toBe(baseline.sigint);
    expect(process.listenerCount("SIGTERM")).toBe(baseline.sigterm);
    expect(process.listenerCount("uncaughtExceptionMonitor")).toBe(baseline.uncaught);
  });

  it("blocks unsafe renders, overlays, and intents while suspended, and handles stop/dispose while suspended", async () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();
    screen.suspend();
    term.writes = [];

    // While suspended, rendering and opening overlays must do nothing
    screen.renderNow(true);
    screen.requestRender(true);
    expect(term.writes).toEqual([]);
    expect(
      await screen.openPicker({ title: "Blocked", items: [{ id: "1", label: "One", value: "1" }] }),
    ).toBeNull();
    screen.openHelp();
    expect(screen.hasOverlay()).toBe(false);
    expect(intents).toEqual([]);

    // Explicit stop() while suspended cancels suspended state so resume() does not restart
    screen.stop();
    screen.resume();
    expect(screen.isRunning()).toBe(false);
    expect(term.startCount).toBe(1);

    // dispose() while suspended does not drain or stop the terminal a second time
    screen.start();
    expect(term.startCount).toBe(2);
    screen.suspend();
    const stopsAfterSuspend = term.stopCount;
    await screen.dispose();
    expect(term.drainCount).toBe(0);
    expect(term.stopCount).toBe(stopsAfterSuspend);
  });

  it("rolls back cleanly without leaking hooks if terminal.start() throws", () => {
    const baselineSigint = process.listenerCount("SIGINT");
    const baselineExit = process.listenerCount("exit");
    const term = new FakeTerminal();
    term.throwOnStart = true;

    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        processHooks: true,
      }),
    );

    expect(() => screen.start()).toThrow("tty open failed");
    expect(screen.isRunning()).toBe(false);
    expect(process.listenerCount("SIGINT")).toBe(baselineSigint);
    expect(process.listenerCount("exit")).toBe(baselineExit);
  });
});

describe("TUI screen real-process terminal cleanup (ProcessTerminal)", () => {
  function runChildScenario(
    triggerCode: string,
    options: { readonly closeStdin?: boolean } = {},
  ): Promise<{
    readonly status: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
  }> {
    const script = `
import { createTuiScreen } from ${JSON.stringify(SCREEN_INDEX_PATH)};

const intents = [];
const screen = createTuiScreen({
  color: false,
  spinnerIntervalMs: 0,
  initialState: { activity: { status: "running" } },
  onIntent: (intent) => {
    intents.push(intent);
    process.stderr.write("INTENT:" + JSON.stringify(intent) + "\\n");
  },
});
screen.start();
void screen.requestApproval({ id: "ap-1", toolName: "exec_command" }).then((res) => {
  process.stderr.write("APPROVAL_RESOLVED:" + res.decision + "\\n");
});
${triggerCode}
`;
    return new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--import", TSX_LOADER, "--input-type=module", "-e", script],
        {
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdin.on("error", () => {});
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });
      if (options.closeStdin) {
        child.stdin.end();
      }
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("child scenario timed out"));
      }, 5000);
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on("close", (status, signal) => {
        clearTimeout(timer);
        child.stdin.destroy();
        resolve({ status, signal, stdout, stderr });
      });
    });
  }

  it.skipIf(process.platform === "win32")(
    "restores cursor, bracketed paste, and keyboard protocol on SIGTERM without emitting abort or approval decisions",
    async () => {
      const res = await runChildScenario(`
setTimeout(() => {
  if (!screen.isRunning()) process.exit(99);
  process.kill(process.pid, "SIGTERM");
}, 15);
setTimeout(() => {}, 2000);
`);
      expect(res.signal).toBe("SIGTERM");
      expect(res.stdout).toContain("\x1b[?25h");
      expect(res.stdout).toContain("\x1b[?2004l");
      expect(res.stdout.split("\x1b[<u").length - 1).toBe(1);
      expect(res.stderr).not.toContain("INTENT:");
      expect(res.stderr).not.toContain("APPROVAL_RESOLVED:");
    },
  );

  it("restores terminal modes and emits one eof leave intent on stdin EOF without abort or approval decisions", async () => {
    const res = await runChildScenario(
      `
setTimeout(() => {
  if (screen.isRunning()) process.exit(2);
  process.exit(0);
}, 50);
`,
      { closeStdin: true },
    );
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("\x1b[?25h");
    expect(res.stdout).toContain("\x1b[?2004l");
    expect(res.stdout.split("\x1b[<u").length - 1).toBe(1);
    const emittedIntents = res.stderr
      .split(/\r?\n/)
      .filter((line) => line.startsWith("INTENT:"))
      .map((line) => JSON.parse(line.slice("INTENT:".length)) as ScreenIntent);
    expect(emittedIntents).toEqual([{ type: "leave", reason: "eof" }]);
    expect(res.stderr).not.toContain("APPROVAL_RESOLVED:");
  });

  it("restores terminal modes on uncaught fatal exit without swallowing the error or sending decisions", async () => {
    const res = await runChildScenario(`
setTimeout(() => {
  if (!screen.isRunning()) process.exit(99);
  throw new Error("fatal-tui-boom");
}, 15);
`);
    expect(res.status).not.toBe(0);
    expect(res.status).not.toBe(99);
    expect(res.stderr).toContain("fatal-tui-boom");
    expect(res.stdout).toContain("\x1b[?25h");
    expect(res.stdout).toContain("\x1b[?2004l");
    expect(res.stdout.split("\x1b[<u").length - 1).toBe(1);
    expect(res.stderr).not.toContain("INTENT:");
    expect(res.stderr).not.toContain("APPROVAL_RESOLVED:");
  });

  it("restores terminal modes synchronously on direct process.exit()", async () => {
    const res = await runChildScenario(`
setTimeout(() => {
  if (!screen.isRunning()) process.exit(99);
  process.exit(0);
}, 15);
`);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("\x1b[?25h");
    expect(res.stdout).toContain("\x1b[?2004l");
    expect(res.stdout.split("\x1b[<u").length - 1).toBe(1);
    expect(res.stderr).not.toContain("INTENT:");
    expect(res.stderr).not.toContain("APPROVAL_RESOLVED:");
  });
});
