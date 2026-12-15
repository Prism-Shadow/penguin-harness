/**
 * The shell-step bridge's main-process end (src/shell-steps.ts), with one fake per boundary: the
 * IPC registry, the main window, the system's dialogs, the shell's own CLI (which declares one
 * step, `vault open`, as a shipped command would), the files, and the server's lifecycle.
 *
 * - A command the CLI did not declare is refused before anything is stopped or run — a declared
 *   command's sibling, a CLI command, and a command line with options in it alike.
 * - A file reaches the command only as a token the shell's own open dialog answered: a path the
 *   page sends is refused and runs nothing, a token runs its dialog's path as the first argument,
 *   and a reset forgets every token.
 * - A step beside the running server runs as a shell step that names the shell's server, its
 *   events and result reach the page, and the server and the window are left alone; the shell's
 *   data root is the command's last option whatever the page sent.
 * - A step with the server stopped stops the shell's own server first and holds off every
 *   restart while it runs, pipes the page's input in, then starts the server again and loads the
 *   app afresh; a failure starts the server again too, ends with the command's error, and leaves
 *   the page as it is.
 * - With a server the app did not start on the root, a step that would stop it is refused and
 *   nothing runs.
 * - A second run while one is under way is ignored, and a message from another window is not
 *   heard.
 */
import { describe, expect, it } from "vitest";
import { SHELL_STEP_CHANNEL, installShellSteps } from "../src/shell-steps.js";
import type {
  ShellStepCliRun,
  ShellStepIpcEvent,
  ShellStepsDeps,
  ShellStepWindow,
} from "../src/shell-steps.js";
import type { ShellStepState } from "../src/shell-step-channel.js";

const ROOT = "/home/ana/.penguin/data";
const OWN_PID = 4242;

type Handler = (event: ShellStepIpcEvent, ...args: unknown[]) => unknown;

/** What the fake CLI answers a run with: its stdout lines and exit code. */
type CliAnswer = { lines: object[]; code?: number; stderr?: string };

function harness(
  opts: { ownPid?: number | null; answer?: (run: ShellStepCliRun) => CliAnswer } = {},
) {
  const handlers = new Map<string, Handler>();
  const sent: ShellStepState[] = [];
  const loaded: string[] = [];
  const events: string[] = [];
  const page = {
    send: (_channel: string, state: ShellStepState) => {
      sent.push(state);
    },
  };
  const window: ShellStepWindow = {
    webContents: page,
    isDestroyed: () => false,
    loadURL: async (url) => {
      loaded.push(url);
    },
  };
  const runs: ShellStepCliRun[] = [];
  let ownPid = opts.ownPid === undefined ? OWN_PID : opts.ownPid;
  let held = false;
  let tokens = 0;
  const deps: ShellStepsDeps = {
    ipc: {
      on: (channel, listener) => handlers.set(channel, listener),
      handle: (channel, listener) => handlers.set(channel, listener),
    },
    currentWindow: () => window,
    dialogs: {
      showOpenDialog: async (options) => ({
        canceled: false,
        filePaths: [
          options.properties.includes("openFile") ? "/home/ana/b.tar.gz" : "/home/ana/code",
        ],
      }),
    },
    cli: {
      run: async (run) => {
        runs.push(run);
        // The CLI's own gate: asked with no words, it answers the declared steps.
        if (run.argv.length === 0) {
          run.onLine(JSON.stringify({ result: { steps: ["vault open"] } }));
          return { code: 0, stderr: "" };
        }
        events.push(`cli ran while server ${ownPid === null ? "stopped" : "running"}`);
        events.push(`restarts ${held ? "held" : "free"}`);
        const answer = opts.answer?.(run) ?? { lines: [{ result: { opened: true } }] };
        for (const line of answer.lines) run.onLine(JSON.stringify(line));
        run.onLine("a line that is not JSON");
        return { code: answer.code ?? 0, stderr: answer.stderr ?? "" };
      },
    },
    files: { size: async () => 1234, exists: () => true, home: () => "/home/ana" },
    server: {
      ownServerPid: () => ownPid,
      holdServer: (on) => {
        held = on;
        events.push(on ? "hold" : "release");
      },
      stopOwnServer: async () => {
        events.push("stop");
        ownPid = null;
      },
      startServer: async () => {
        events.push("start");
        ownPid = OWN_PID + 1;
        return "http://localhost:4000";
      },
    },
    root: () => ROOT,
    locale: () => "en",
    log: () => undefined,
    newToken: () => `token-${++tokens}`,
  };
  installShellSteps(deps);
  const fromPage: ShellStepIpcEvent = { sender: page };
  const call = (channel: string, ...args: unknown[]) =>
    handlers.get(channel)!(fromPage, ...args) as Promise<unknown>;
  /** Sends `run` and waits for the step to end. */
  const run = async (req: object): Promise<ShellStepState> => {
    const before = sent.length;
    handlers.get(SHELL_STEP_CHANNEL.run)!(fromPage, req);
    for (let i = 0; i < 100; i++) {
      const ended = sent.slice(before).find((s) => s.phase === "done" || s.phase === "failed");
      if (ended !== undefined) return ended;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    throw new Error("the step did not end");
  };
  return {
    handlers,
    sent,
    loaded,
    events,
    runs,
    call,
    run,
    page,
    steps: () => runs.filter((r) => r.argv.length > 0),
  };
}

describe("the shell-step bridge", () => {
  it.each([
    ["a declared command's sibling", { command: "vault seal", stopServer: true }],
    ["one of the CLI's own commands", { command: "server stop", stopServer: true }],
    [
      "a command line with an option in it",
      { command: "vault open --root /tmp", stopServer: true },
    ],
  ])("refuses %s before anything is stopped or run", async (_what, req) => {
    const h = harness();
    const ended = await h.run(req);
    expect(ended).toEqual({
      phase: "failed",
      error: expect.objectContaining({ code: "not_a_shell_step" }),
    });
    expect(h.steps()).toEqual([]);
    expect(h.events).toEqual([]);
  });

  it("gives a command only a file the shell's own dialog answered, by its token", async () => {
    const h = harness();
    const refused = await h.run({ command: "vault open", file: "/etc/shadow" });
    expect(refused).toEqual({
      phase: "failed",
      error: expect.objectContaining({ code: "unknown_file" }),
    });
    expect(h.steps()).toEqual([]);

    const picked = await h.call(SHELL_STEP_CHANNEL.chooseFile, {
      filters: [{ name: "Backups", extensions: ["gz"] }],
    });
    expect(picked).toEqual({ token: "token-1", name: "b.tar.gz", bytes: 1234 });
    await h.run({ command: "vault open", file: "token-1", args: ["--dry-run"] });
    expect(h.steps()[0]!.argv).toEqual([
      "vault",
      "open",
      "/home/ana/b.tar.gz",
      "--dry-run",
      "--root",
      ROOT,
    ]);

    h.handlers.get(SHELL_STEP_CHANNEL.reset)!({ sender: h.page });
    const forgotten = await h.run({ command: "vault open", file: "token-1" });
    expect(forgotten).toEqual({
      phase: "failed",
      error: expect.objectContaining({ code: "unknown_file" }),
    });
    expect(h.steps()).toHaveLength(1);
  });

  it("runs a step beside the server as a shell step that names it, and passes its answers on", async () => {
    const h = harness({
      answer: () => ({ lines: [{ event: { step: "read" } }, { result: { plan: "the plan" } }] }),
    });
    const ended = await h.run({ command: "vault open", args: ["--root", "/elsewhere"] });
    const step = h.steps()[0]!;
    expect(step.env).toEqual({
      PENGUIN_SHELL_STEP: "1",
      PENGUIN_SHELL_SERVER_PID: String(OWN_PID),
    });
    expect(step.argv.slice(-2)).toEqual(["--root", ROOT]);
    expect(h.sent).toEqual([
      { phase: "running" },
      { phase: "running", event: { step: "read" } },
      { phase: "done", result: { plan: "the plan" } },
    ]);
    expect(ended).toEqual({ phase: "done", result: { plan: "the plan" } });
    expect(h.events).toEqual(["cli ran while server running", "restarts free"]);
    expect(h.loaded).toEqual([]);
    expect(await h.call(SHELL_STEP_CHANNEL.state)).toEqual(ended);
  });

  it("stops the server around a step that asks, pipes the input in, and loads the app afresh", async () => {
    const h = harness();
    const ended = await h.run({ command: "vault open", input: "correct horse", stopServer: true });
    expect(h.events).toEqual([
      "hold",
      "stop",
      "cli ran while server stopped",
      "restarts held",
      "release",
      "start",
    ]);
    const step = h.steps()[0]!;
    expect(step.input).toBe("correct horse");
    expect(step.argv).not.toContain("correct horse");
    expect(step.env).toEqual({ PENGUIN_SHELL_STEP: "1" });
    expect(h.sent.map((s) => s.phase)).toEqual(["stopping", "running", "starting", "done"]);
    expect(ended).toEqual({ phase: "done", result: { opened: true } });
    expect(h.loaded).toEqual(["http://localhost:4000/"]);
  });

  it("starts the server again after a failed step, with the command's error, and keeps the page", async () => {
    const h = harness({
      answer: () => ({
        lines: [{ error: { code: "wrong_passphrase", message: "Wrong." } }],
        code: 1,
      }),
    });
    const ended = await h.run({ command: "vault open", stopServer: true });
    expect(ended).toEqual({
      phase: "failed",
      error: { code: "wrong_passphrase", message: "Wrong." },
    });
    expect(h.events.at(-1)).toBe("start");
    expect(h.loaded).toEqual([]);
  });

  it("says what a command that ends without an answer wrote last", async () => {
    const h = harness({ answer: () => ({ lines: [], code: 3, stderr: "first\nthe last word\n" }) });
    expect(await h.run({ command: "vault open" })).toEqual({
      phase: "failed",
      error: { code: "failed", message: "the last word" },
    });
  });

  it("refuses to stop a server the app did not start, and runs nothing", async () => {
    const h = harness({ ownPid: null });
    const ended = await h.run({ command: "vault open", stopServer: true });
    expect(ended).toEqual({
      phase: "failed",
      error: expect.objectContaining({ code: "server_not_own" }),
    });
    expect(h.steps()).toEqual([]);
    expect(h.events).toEqual([]);
  });

  it("ignores a second run while one is under way, and messages from another window", async () => {
    const h = harness();
    h.handlers.get(SHELL_STEP_CHANNEL.run)!(
      { sender: h.page },
      { command: "vault open", stopServer: true },
    );
    h.handlers.get(SHELL_STEP_CHANNEL.run)!({ sender: h.page }, { command: "vault open" });
    h.handlers.get(SHELL_STEP_CHANNEL.run)!({ sender: {} }, { command: "vault open" });
    expect(await h.handlers.get(SHELL_STEP_CHANNEL.chooseFile)!({ sender: {} }, {})).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.steps()).toHaveLength(1);
    expect(h.sent.filter((s) => s.phase === "failed")).toEqual([]);
  });
});
