/**
 * The CLI's prompts, answered from a real terminal. Runs the built CLI under a pseudo-terminal
 * (node-pty; ConPTY on Windows) against the fake server, served over HTTP.
 *
 * - Given `penguin chat`, when a local command is typed, the chat answers it, and `/exit` then
 *   ends it with status 0.
 * - Given `penguin run --approve always-ask` and a tool call waiting for approval, when `y` is
 *   typed at the prompt before anybody can have read it, nothing is allowed and it comes again; the
 *   next `y` tells the server `allow`, and the run ends with status 0.
 * - Given a run that asks three times, when a yes is typed before each question is there, then it
 *   answers nothing; a paste with a blank line and a `y` in it is asked for again, and `n` denies.
 * - Given `--json`, which renders nothing, when a call waits, then it stands whole before the
 *   question, for `run` and for `session input`; and so it does in the terminal when the output,
 *   the errors or both go to a file or through `tee`. Without any screen the call is denied.
 * - Given `penguin auth login`, when Enter takes the suggested account and the password is
 *   typed, the password reaches the server and never shows on the screen, and the sign-in ends
 *   with status 0.
 *
 * Each starts the CLI the way a person does there: Node itself on Linux and macOS. On Windows,
 * cmd launchers shaped like the shipped ones run it: the installed `penguin.cmd` (Node) for the
 * chat, and the desktop app's `penguin.cmd` (the app's GUI-subsystem executable run as Node) for
 * all three. That runtime is given no stdin, and every prompt reads the console instead (#1629).
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { IPty } from "node-pty";
import { approvalDecision, toolCall } from "@prismshadow/penguin-core";
import { getMessages, SETTLE_MS } from "@prismshadow/penguin-server/cli";
import { FakeServer } from "./fake-server.js";

const resolveHere = createRequire(import.meta.url);
const pty = resolveHere("node-pty") as typeof import("node-pty");

const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(cliDir, "dist", "penguin.js");
const t = getMessages("en");
const windows = process.platform === "win32";

/**
 * node-pty's macOS prebuild ships its `spawn-helper` without the exec bit, and every spawn then
 * fails with "posix_spawnp failed.". The server restores the bit before its first terminal
 * (server terminal/spawn-helper.ts); this test spawns before any server has.
 */
function repairSpawnHelper(): void {
  if (process.platform !== "darwin") return;
  const dir = path.dirname(resolveHere.resolve("node-pty/package.json"));
  for (const rel of ["build/Release", "build/Debug", `prebuilds/darwin-${process.arch}`]) {
    const helper = path.join(dir, ...rel.split("/"), "spawn-helper");
    try {
      const { mode } = fs.statSync(helper);
      if ((mode & 0o111) === 0) fs.chmodSync(helper, mode | 0o111);
    } catch {
      // This copy of node-pty neither ships nor built that variant.
    }
  }
}

/** CSI, OSC and two-character escapes: what a terminal draws with, not what it shows. */
const ESCAPES = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

/** A program running in a pseudo-terminal: what it has shown so far, and how it ended. */
interface Terminal {
  type(text: string): void;
  /**
   * Resolves once `text` has been on the screen (its trailing blanks aside: a terminal draws none),
   * `times` times where that is given; rejects if the program exits first.
   */
  shows(text: string, times?: number): Promise<void>;
  /** Everything shown so far, as text. */
  screen(): string;
  exited: Promise<number>;
  pid: number;
  running(): boolean;
}

function startInTerminal(file: string, args: string[], cwd: string, home: string): Terminal {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  // Nothing inherited may point the CLI at another server, Session, account or runtime mode.
  for (const key of [
    "PENGUIN_API_URL",
    "PENGUIN_API_TOKEN",
    "PENGUIN_SESSION_ID",
    "PENGUIN_PROJECT_ID",
    "PENGUIN_AGENT_ID",
    "PENGUIN_ORG_ID",
    "PENGUIN_PASSWORD",
    "ELECTRON_RUN_AS_NODE",
  ]) {
    delete env[key];
  }
  Object.assign(env, { PENGUIN_HOME: home, PENGUIN_LANG: "en", TERM: "xterm-256color" });
  const term: IPty = pty.spawn(file, args, {
    name: "xterm-256color",
    cols: 200,
    rows: 50,
    cwd,
    env,
  });
  let raw = "";
  let code: number | null = null;
  const wake = new Set<() => void>();
  const screen = (): string => raw.replace(ESCAPES, "");
  term.onData((data) => {
    raw += data;
    for (const check of [...wake]) check();
  });
  const exited = new Promise<number>((resolve) => {
    term.onExit(({ exitCode }) => {
      code = exitCode;
      resolve(exitCode);
      for (const check of [...wake]) check();
    });
  });
  return {
    pid: term.pid,
    exited,
    running: () => code === null,
    screen,
    type: (text) => term.write(text),
    shows: (text, times = 1) =>
      new Promise<void>((resolve, reject) => {
        const wanted = text.trimEnd();
        const check = (): void => {
          if (screen().split(wanted).length > times) {
            wake.delete(check);
            resolve();
          } else if (code !== null) {
            wake.delete(check);
            reject(
              new Error(
                `exited with status ${code} before showing ${JSON.stringify(wanted)}; it showed:\n` +
                  screen(),
              ),
            );
          }
        };
        wake.add(check);
        check();
      }),
  };
}

/** A cmd script of the shape the shipped launchers have: `exe` runs `entry` with the arguments. */
function cmdLauncher(dir: string, exe: string, asNode: boolean): string {
  const file = path.join(dir, "penguin.cmd");
  fs.writeFileSync(
    file,
    [
      "@echo off",
      "setlocal",
      ...(asNode ? ['set "ELECTRON_RUN_AS_NODE=1"'] : []),
      `"${exe}" "${entry}" %*`,
      "exit /b %errorlevel%",
      "",
    ].join("\r\n"),
  );
  return file;
}

interface Launch {
  name: string;
  /** The program the pseudo-terminal runs, and its arguments, given a scratch directory. */
  start(dir: string, cliArgs: string[]): [string, string[]];
}

const comspec = process.env.ComSpec ?? "cmd.exe";
const NODE: Launch = {
  name: "Node",
  start: (_dir, cliArgs) => [process.execPath, [entry, ...cliArgs]],
};
const INSTALLED: Launch = {
  name: "the installed penguin.cmd (Node)",
  start: (dir, cliArgs) => [
    comspec,
    ["/d", "/c", cmdLauncher(dir, process.execPath, false), ...cliArgs],
  ],
};
const DESKTOP: Launch = {
  name: "the desktop app's penguin.cmd (Electron run as Node)",
  start: (dir, cliArgs) => [
    comspec,
    ["/d", "/c", cmdLauncher(dir, resolveHere("electron") as string, true), ...cliArgs],
  ],
};
/** Where the chat is checked, and where every other prompt is. */
const chatLaunches = windows ? [INSTALLED, DESKTOP] : [NODE];
const promptLaunches = windows ? [DESKTOP] : [NODE];

// A runtime started cold in a terminal answers in a few seconds; on Windows the first Electron
// case also fetches the Electron binary the lockfile pins (its package does that on first use).
const PROCESS_TIMEOUT = 30_000;

describe("the CLI's prompts in a terminal", () => {
  let server: FakeServer;
  let url = "";
  let closeServer: () => Promise<void> = async () => {};
  let dir = "";
  let home = "";
  let running: Terminal | null = null;

  beforeAll(() => {
    if (!fs.existsSync(entry)) {
      throw new Error(
        `${entry} is missing: build the CLI first (pnpm --filter @prismshadow/penguin-cli build)`,
      );
    }
    repairSpawnHelper();
  });
  beforeEach(async () => {
    server = new FakeServer();
    ({ url, close: closeServer } = await server.listen());
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-terminal-prompts-"));
    home = path.join(dir, "home");
    fs.mkdirSync(home);
  });
  afterEach(async () => {
    if (running?.running()) {
      if (windows) spawnSync("taskkill", ["/pid", String(running.pid), "/T", "/F"]);
      else process.kill(running.pid, "SIGKILL");
      await running.exited;
    }
    running = null;
    await closeServer();
    server.uninstall();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  /** The CLI with `cliArgs`, started through `launch` in a fresh terminal. */
  const start = (launch: Launch, cliArgs: string[]): Terminal => {
    const [file, args] = launch.start(dir, cliArgs);
    running = startInTerminal(file, args, dir, home);
    return running;
  };

  /** The arguments of a run whose Task waits on the approval of each call, and ends with the last. */
  const asking = (
    beforeAsking: () => Promise<void> = async () => {},
    calls = 1,
    command = ["run", "--approve", "always-ask", "-m", "list it"],
  ): string[] => {
    server.hangTasks = true;
    let asked = 0;
    const ask = async (sessionId: string): Promise<void> => {
      await beforeAsking();
      asked += 1;
      server.emitServerEvent(sessionId, {
        type: "approval_request",
        id: `question-${asked}`,
        toolCall: toolCall({
          name: "exec_command",
          arguments: '{"cmd":"ls"}',
          toolCallId: `c${asked}`,
        }),
      });
    };
    server.onTask = (session) => {
      void ask(session.sessionId);
      return [];
    };
    server.onApproval = (session) => {
      if (asked < calls) {
        void ask(session.sessionId);
        return;
      }
      session.status = "idle";
      server.emitServerEvent(session.sessionId, { type: "task_state", state: "idle" });
    };
    return [...command, "--server", url];
  };
  const answers = (): unknown[] =>
    server.requests
      .filter((r) => r.method === "POST" && r.path.includes("/approvals/"))
      .map((r) => r.body);

  it.each(chatLaunches)(
    "chat, started through $name, answers what is typed and /exit ends it",
    async (launch) => {
      const chat = start(launch, ["chat", "--server", url]);
      // Typed once the banner is up, as a person would; the chat reads it from the terminal.
      await chat.shows(t.chatNewConversation());
      chat.type("/verbose\r");
      await chat.shows(t.verboseOn());
      chat.type("/exit\r");
      expect(await chat.exited).toBe(0);
    },
    PROCESS_TIMEOUT,
  );

  it.each(promptLaunches)(
    "run --approve always-ask, started through $name, sends the approval typed at its prompt",
    async (launch) => {
      const run = start(launch, asking());
      await run.shows(t.approvePrompt());
      run.type("y\r");
      await run.shows(t.approveTooSoon());
      await run.shows(t.approvePrompt("ask"));
      expect(answers()).toEqual([]);
      await delay(SETTLE_MS);
      run.type("y\r");
      expect(await run.exited).toBe(0);
      expect(answers()).toEqual([{ decision: "allow", id: "question-1" }]);
    },
    PROCESS_TIMEOUT,
  );

  it.each(promptLaunches)(
    "run, started through $name, hands no key of a question that is gone to the next one",
    async (launch) => {
      // Two subagents ask under one id; the first is stopped with a no typed and not yet entered.
      server.hangTasks = true;
      let say = (_event: Record<string, unknown>): void => {};
      server.onTask = (session) => {
        say = (event) => server.emitServerEvent(session.sessionId, event);
        for (const origin of [["first"], ["second"]])
          say({
            type: "approval_request",
            id: `of ${origin[0]}`,
            toolCall: toolCall({
              name: "exec_command",
              arguments: '{"cmd":"ls"}',
              toolCallId: "c1",
            }),
            origin,
          });
        return [];
      };
      server.onApproval = (session) => server.finishRun(session.sessionId);
      const run = start(launch, ["run", "--approve", "always-ask", "-m", "go", "--server", url]);
      await run.shows(t.approvePrompt());
      run.type("n");
      await run.shows(`${t.approvePrompt()}n`);
      say({ type: "approval_closed", toolCallId: "c1", origin: ["first"] });
      await run.shows(t.approveStopped());
      run.type("\r");
      await run.shows(t.approvePrompt("ask"));
      run.type("\r");
      await run.shows(t.approveUnclear());
      await run.shows(t.approvePrompt("ask"), 2);
      expect(answers()).toEqual([]);
      run.type("n\r");
      expect(await run.exited).toBe(0);
      expect(answers()).toEqual([{ decision: "deny", id: "of second" }]);
    },
    PROCESS_TIMEOUT,
  );

  it.each(promptLaunches)(
    "run, started through $name, ends when its server is gone, though a question is open",
    async (launch) => {
      server.hangTasks = true;
      server.onTask = (session) => {
        server.emitServerEvent(session.sessionId, {
          type: "approval_request",
          toolCall: toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }),
        });
        return [];
      };
      const run = start(launch, ["run", "--approve", "always-ask", "-m", "go", "--server", url]);
      await run.shows(t.approvePrompt());
      await closeServer();
      closeServer = async () => {};
      expect(await run.exited).toBe(1);
      expect(run.screen()).toContain(t.client.streamLost("").trimEnd());
    },
    PROCESS_TIMEOUT,
  );

  it.each([
    ["run", ["run", "--approve", "always-ask"]],
    ["session input", ["session", "input", "a70a0009"]],
  ])(
    "%s --json shows the whole call before it asks about it",
    async (_name, command) => {
      server.addSession({ sessionId: "session-2026-08-25-10-00-00-a70a0009" });
      const args = [...command, "-m", "list it", "--json"];
      const run = start(promptLaunches[0]!, asking(undefined, 1, args));
      await run.shows(t.approvePrompt());
      const [shown] = run.screen().split(t.approvePrompt().trimEnd());
      expect(shown).toContain("exec_command");
      expect(shown).toMatch(/cmd: ls\r?$/m);
      run.type("n\r");
      await run.exited;
      expect(answers()).toMatchObject([{ decision: "deny" }]);
    },
    PROCESS_TIMEOUT,
  );

  it.skipIf(windows).each([
    [["run", "--approve", "always-ask"], ">log"],
    [["session", "input", "a70a0009"], ">log"],
    [["session", "input", "a70a0009"], ">log 2>&1"],
    [["session", "input", "a70a0009"], "2>&1 | tee log"],
    [["run", "--approve", "always-ask", "--json"], "2>log"],
    [["session", "input", "a70a0009", "--json"], "2>log"],
  ] as const)(
    "penguin %j %s: the call and the question are on the screen, and Enter answers there",
    async (command, redirected) => {
      server.addSession({ sessionId: "session-2026-08-25-10-00-00-a70a0009" });
      const args = [entry, ...asking(undefined, 1, [...command, "-m", "list it"])];
      const line = [process.execPath, ...args].map((arg) => `'${arg}'`).join(" ");
      const run = (running = startInTerminal(
        "/bin/sh",
        ["-c", `${line} ${redirected}`],
        dir,
        home,
      ));
      await run.shows(t.approvePrompt());
      expect(run.screen().split(t.approvePrompt().trimEnd())[0]).toMatch(/cmd: ls\r?$/m);
      await delay(1000);
      run.type("\r");
      await run.exited;
      expect(answers()).toMatchObject([{ decision: "allow" }]);
    },
    PROCESS_TIMEOUT,
  );

  it.skipIf(windows)(
    "run >log takes a question back on the screen, where it asked, and shows each decision there",
    async () => {
      // A subagent is stopped at its question; the next one's call is asked about twice.
      server.hangTasks = true;
      let say = (_event: Record<string, unknown>): void => {};
      const ask = (id: string, origin: string[]): void =>
        say({
          type: "approval_request",
          id,
          toolCall: toolCall({
            name: "exec_command",
            arguments: '{"cmd":"ls"}',
            toolCallId: "c1",
          }),
          origin,
        });
      server.onTask = (session) => {
        say = (event) => server.emitServerEvent(session.sessionId, event);
        ask("of first", ["first"]);
        ask("of second", ["second"]);
        return [];
      };
      server.onApproval = (session, _callId, body) => {
        server.emit(session.sessionId, {
          ...approvalDecision(body!.decision as "allow" | "deny", "c1"),
          origin: ["second"],
        });
        if (body!.id === "of second") ask("again", ["second"]);
        else server.finishRun(session.sessionId);
      };
      const args = ["run", "--approve", "always-ask", "-m", "go", "--server", url];
      const line = [process.execPath, entry, ...args].map((arg) => `'${arg}'`).join(" ");
      const run = (running = startInTerminal("/bin/sh", ["-c", `${line} >log`], dir, home));
      await run.shows(t.approvePrompt());
      say({ type: "approval_closed", toolCallId: "c1", origin: ["first"] });
      await run.shows(t.approveStopped());
      await run.shows(t.approvePrompt("ask"));
      await delay(SETTLE_MS + 300);
      run.type("y\r");
      await run.shows(t.approvalDecision("allow"));
      await run.shows(t.approvePrompt(), 2);
      run.type("n\r");
      expect(await run.exited).toBe(0);
      expect(run.screen()).toContain(t.approvalDecision("deny"));
      expect(answers()).toEqual([
        { decision: "allow", id: "of second" },
        { decision: "deny", id: "again" },
      ]);
      const log = fs.readFileSync(path.join(dir, "log"), "utf8");
      expect(log).not.toContain(t.approveStopped());
      expect(log).not.toContain(t.approvePrompt());
    },
    PROCESS_TIMEOUT,
  );

  it.skipIf(windows)(
    "run denies the call, unasked, when it reads a terminal that it cannot write to",
    async () => {
      // In a session of its own: `/dev/tty` leads nowhere, while the input still is the terminal.
      const apart = `
        const log = require("node:fs").openSync("log", "w");
        require("node:child_process")
          .spawn(process.execPath, process.argv.slice(1), { detached: true, stdio: [0, log, log] })
          .on("exit", (code) => process.exit(code));`;
      const run = start(
        { ...NODE, start: (_dir, args) => [process.execPath, ["-e", apart, "--", entry, ...args]] },
        asking(),
      );
      await run.exited;
      expect(answers()).toEqual([{ decision: "deny", id: "question-1" }]);
      expect(fs.readFileSync(path.join(dir, "log"), "utf8")).not.toContain(t.approvePrompt());
    },
    PROCESS_TIMEOUT,
  );

  // A Windows console shows no key until something reads it, so there is no moment to ask at.
  it.skipIf(windows)(
    "run --approve always-ask answers nothing with what was typed before a prompt, nor with a paste",
    async () => {
      let run: Terminal | null = null;
      // The terminal echoes the keys itself: once they show, it holds them for the next reader.
      const early = ["yes", "是", "批准"];
      const typeAhead = async (): Promise<void> => {
        const keys = early.shift()!;
        run!.type(`${keys}\r`);
        await run!.shows(keys);
      };
      run = start(NODE, asking(typeAhead, 3));
      const denied: unknown[] = [];
      for (const question of [1, 2, 3]) {
        await run.shows(t.approvePrompt(), question);
        run.type("nein\r\ry");
        await run.shows(t.approvePrompt("ask"), question);
        expect(answers()).toEqual(denied);
        run.type("n\r");
        denied.push({ decision: "deny", id: `question-${question}` });
        await vi.waitFor(() => expect(answers()).toEqual(denied));
      }
      await run.exited;
    },
    PROCESS_TIMEOUT,
  );

  it.each(promptLaunches)(
    "auth login, started through $name, sends the password typed at its prompt and never shows it",
    async (launch) => {
      const login = start(launch, ["auth", "login", "--server", url]);
      await login.shows(t.auth.accountPrompt("admin"));
      login.type("\r");
      await login.shows(t.auth.prompt("admin"));
      login.type(`${server.password}\r`);
      expect(await login.exited).toBe(0);
      const signIn = server.requests.find((r) => r.path === "/api/auth/login");
      expect(signIn?.body).toEqual({ userId: "admin", password: server.password });
      expect(login.screen()).not.toContain(server.password);
    },
    PROCESS_TIMEOUT,
  );
});
