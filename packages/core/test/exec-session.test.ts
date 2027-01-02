/**
 * Behavior tests for long-running command sessions (exec_command yield + input_command).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, writeFileSync } from "node:fs";
import { access, chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Environment, ManagedSession } from "../src/environment/index.js";
import { toolCall } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type {
  ProxyEnvPolicy,
  SpawnConfiner,
  ToolConfig,
  ToolDefinitionConfig,
} from "../src/interfaces/index.js";

function execTool(overrides: Partial<ToolDefinitionConfig> = {}): ToolDefinitionConfig {
  return {
    name: "exec_command",
    description: "Run a shell command.",
    parameters: {
      type: "object",
      properties: {
        cmd: { type: "string" },
        workdir: { type: "string" },
        yield_time_ms: { type: "number" },
      },
      required: ["cmd"],
    },
    permission: "rw",
    maxOutputLength: 16000,
    ...overrides,
  };
}

function inputCommandTool(overrides: Partial<ToolDefinitionConfig> = {}): ToolDefinitionConfig {
  return {
    name: "input_command",
    description: "Interact with a running command session.",
    parameters: {
      type: "object",
      properties: {
        process_id: { type: "string" },
        chars: { type: "string" },
        yield_time_ms: { type: "number" },
      },
      required: ["process_id"],
    },
    permission: "rw",
    maxOutputLength: 16000,
    ...overrides,
  };
}

function sessionConfig(): ToolConfig {
  return { customTools: [execTool(), inputCommandTool()], mcpServers: [] };
}

interface FinalOutput {
  output: string;
  status?: string;
}

/** Runs one tool call and returns the final tool_call_output's content and status. */
async function runTool(
  env: Environment,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<FinalOutput> {
  let last: AmspRecord | null = null;
  for await (const msg of env.executeTool({
    toolCall: toolCall({ name, arguments: JSON.stringify(args), toolCallId: `call_${name}` }),
    ...(signal ? { signal } : {}),
  })) {
    if ((msg.payload as { type?: string }).type === "tool_call_output") last = msg;
  }
  const p = (last?.payload ?? {}) as { output?: string; status?: string };
  return { output: p.output ?? "", status: p.status };
}

function extractProcessId(output: string): string {
  const m = output.match(/process_id (proc-[0-9a-f]+)/);
  expect(m, `expected a process_id in: ${JSON.stringify(output)}`).toBeTruthy();
  return m![1]!;
}

let tmp: string;
let env: Environment;

beforeEach(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), "penguin-exec-session-"));
  env = new Environment({ workspaceDir: tmp, toolConfig: sessionConfig() });
});

afterEach(async () => {
  env.dispose();
  // Retries: on Windows a just-killed process tree releases its cwd/file locks asynchronously,
  // so an immediate recursive rm can hit EBUSY; fs.rm retries those with a linear backoff.
  await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe("exec_command — long-running command sessions", () => {
  it("returns promptly when a command backgrounds a long-lived child", async () => {
    // node stays resident in the background and inherits the pipes; bash exits immediately
    // after the foreground echo. The old implementation waited for close (pipe EOF) -> stuck
    // for 5s; the new implementation goes by the foreground exit + a short drain, returning
    // within seconds, and reaps the leftover background process.
    const startedAt = Date.now();
    const res = await runTool(env, "exec_command", {
      cmd: 'node -e "setTimeout(()=>{},5000)" & echo hello',
    });
    const elapsed = Date.now() - startedAt;
    expect(elapsed).toBeLessThan(2000);
    expect(res.output).toContain("hello");
    expect(res.output).not.toContain("process running with process_id");
    expect(res.status).toBe("completed");
  });

  it("streams output incrementally while the command is running", async () => {
    // Two output chunks arrive 400ms apart: they should be produced as separate delta segments,
    // not returned all at once when the window ends.
    const deltas: string[] = [];
    for await (const msg of env.executeTool({
      toolCall: toolCall({
        name: "exec_command",
        arguments: JSON.stringify({ cmd: "echo first; sleep 0.4; echo second" }),
        toolCallId: "call_stream",
      }),
    })) {
      const p = msg.payload as { type?: string; event_type?: string; output?: string };
      if (p.type === "partial_tool_call_output" && p.event_type === "delta" && p.output) {
        deltas.push(p.output);
      }
    }
    const firstIdx = deltas.findIndex((d) => d.includes("first"));
    expect(firstIdx).toBeGreaterThanOrEqual(0);
    expect(deltas[firstIdx]).not.toContain("second"); // first arrives earlier, not in the same segment as second
    expect(deltas.slice(firstIdx + 1).some((d) => d.includes("second"))).toBe(true);
  });

  it("yields a process_id when the command is still running past yield_time_ms", async () => {
    const res = await runTool(env, "exec_command", {
      cmd: "sleep 30",
      yield_time_ms: 300,
    });
    expect(res.status).toBe("completed");
    expect(res.output).toContain("process running with process_id proc-");
  });

  it("input_command drives a running session: write stdin, get output and exit status", async () => {
    const start = await runTool(env, "exec_command", {
      cmd: "read line; echo got:$line",
      yield_time_ms: 300,
    });
    const pid = extractProcessId(start.output);

    const res = await runTool(env, "input_command", {
      process_id: pid,
      chars: "penguin\n",
      yield_time_ms: 2000,
    });
    expect(res.output).toContain("got:penguin");
    expect(res.status).toBe("completed");
  });

  it("input_command with an empty chars polls new output without writing", async () => {
    const start = await runTool(env, "exec_command", {
      cmd: "for i in 1 2 3; do echo line$i; sleep 0.2; done",
      yield_time_ms: 100,
    });
    const pid = extractProcessId(start.output);

    const res = await runTool(env, "input_command", {
      process_id: pid,
      chars: "",
      yield_time_ms: 2000,
    });
    // The command finishes during polling, yielding the remaining output and exit status.
    expect(res.output).toContain("line3");
    expect(res.status).toBe("completed");
  });

  it("input_command sends Ctrl-C (U+0003) to interrupt a running session", async () => {
    const start = await runTool(env, "exec_command", {
      cmd: "sleep 30",
      yield_time_ms: 300,
    });
    const pid = extractProcessId(start.output);

    const startedAt = Date.now();
    const res = await runTool(env, "input_command", {
      process_id: pid,
      chars: String.fromCharCode(3), // U+0003 = Ctrl-C
      yield_time_ms: 2000,
    });
    const elapsed = Date.now() - startedAt;
    expect(elapsed).toBeLessThan(3000); // Did not wait for the full sleep 30
    expect(res.output).not.toContain("still running");
    // The interrupted command ran: its exit status is the result's last note, not a tool failure.
    expect(res.status).toBe("completed");
    expect(res.output.trimEnd()).toMatch(/\[(terminated by signal \w+|exit code: \d+)\]$/);
  });

  it("input_command rejects chars mixing U+0003 with other content", async () => {
    const start = await runTool(env, "exec_command", {
      cmd: "sleep 30",
      yield_time_ms: 300,
    });
    const pid = extractProcessId(start.output);

    const res = await runTool(env, "input_command", {
      process_id: pid,
      chars: `q${String.fromCharCode(3)}`, // Mixed with other content: errors, neither writes nor sends the signal
      yield_time_ms: 2000,
    });
    expect(res.output).toContain('send "\\u0003" alone');
    expect(res.status).toBe("fatal");

    // The session was not mistakenly killed: still running.
    const poll = await runTool(env, "input_command", { process_id: pid, yield_time_ms: 300 });
    expect(poll.output).toContain("still running");
  });

  it("input_command reports an unknown process_id without throwing", async () => {
    const res = await runTool(env, "input_command", { process_id: "proc-deadbeef" });
    expect(res.output).toContain("unknown process_id proc-deadbeef");
    expect(res.status).toBe("fatal");
  });

  it("input_command ignores writes to a closed stdin pipe without crashing", async () => {
    const start = await runTool(env, "exec_command", {
      cmd: "exec 0<&-; sleep 30",
      yield_time_ms: 300,
    });
    const pid = extractProcessId(start.output);

    const res = await runTool(env, "input_command", {
      process_id: pid,
      chars: "ignored\n",
      yield_time_ms: 300,
    });
    expect(res.output).toContain(`process still running with process_id ${pid}`);
    expect(res.status).toBe("completed");
  });

  it("runs commands through pipes, not a TTY (isTTY=false)", async () => {
    const res = await runTool(env, "exec_command", {
      cmd: 'node -e "process.stdout.write(String(Boolean(process.stdout.isTTY)))"',
      yield_time_ms: 3000,
    });
    expect(res.output).toContain("false");
    expect(res.status).toBe("completed");
  });

  it("hardens the child env against interactive hangs (editor/credentials/pager)", async () => {
    const res = await runTool(env, "exec_command", {
      cmd: 'echo "$GIT_EDITOR|$GIT_TERMINAL_PROMPT|$PAGER|$TERM"',
      yield_time_ms: 3000,
    });
    expect(res.output).toContain("true|0|cat|dumb");
    expect(res.status).toBe("completed");
  });

  it("does not start new command sessions after the environment is disposed", async () => {
    env.dispose();
    const res = await runTool(env, "exec_command", {
      cmd: "echo should-not-run",
      yield_time_ms: 3000,
    });
    expect(res.output).toContain("command session manager disposed");
    expect(res.output).not.toContain("should-not-run");
    expect(res.status).toBe("fatal");
  });

  it("delivers output arriving while the consumer is suspended without waiting out the window", async () => {
    // Wake-race regression: when data arrives while suspended at `yield`, its wakeup happens
    // before the next wait begins (so it would be missed). collect must re-check the buffer
    // right before sleeping, otherwise this batch of data would not be produced until the
    // window ends (here, 5s).
    const session = new ManagedSession({ cmd: "echo first; cat", cwd: tmp, env: process.env });
    try {
      const gen = session.collect(5000);
      const first = await gen.next();
      expect(first.done).toBe(false);
      expect(String(first.value)).toContain("first");
      // The generator is still suspended at the yield above: writing to stdin now, with cat
      // echoing it back, means both the data event and the wakeup have already happened.
      session.write("second\n");
      await new Promise((r) => setTimeout(r, 300));
      const startedAt = Date.now();
      const next = await gen.next();
      expect(String(next.value)).toContain("second");
      expect(Date.now() - startedAt).toBeLessThan(1500);
      await gen.return(undefined);
    } finally {
      session.kill();
    }
  });
});

describe("the end of a command", () => {
  /** Freezes the harness's own waits: whatever a command still gets done, it does without them. */
  const withoutTimers = async (body: () => Promise<void>): Promise<void> => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      await body();
    } finally {
      vi.useRealTimers();
    }
  };

  it("is the end of its output: the result waits for no time to pass after it", () =>
    withoutTimers(async () => {
      const env = new Environment({ workspaceDir: tmp, toolConfig: sessionConfig() });
      const { output } = await runTool(env, "exec_command", { cmd: "echo out; echo err >&2" });
      expect(output).toMatch(/^(out\nerr|err\nout)\n$/);
      await env.dispose();
    }));

  describe.skipIf(process.platform === "win32")("what a command leaves running", () => {
    const at = (name: string): string => path.join(tmp, name);
    const alive = (pid: number): boolean => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    /** Waits on the machine, not on the clock. */
    const until = async (condition: () => boolean): Promise<void> => {
      while (!condition()) await new Promise((resolve) => setImmediate(resolve));
    };
    /** Enough for every signal a command's end is followed by. */
    const allSignals = () => vi.advanceTimersByTimeAsync(5_000);
    let env: Environment;
    let started: number[];

    beforeEach(() => {
      env = new Environment({ workspaceDir: tmp, toolConfig: sessionConfig() });
      started = [];
    });
    afterEach(async () => {
      vi.restoreAllMocks();
      for (const pid of started) if (alive(pid)) process.kill(pid, "SIGKILL");
      await env.dispose();
    });

    /** Runs a command that puts each script into the background; answers with their pids. */
    const leave = async (...scripts: string[]): Promise<number[]> => {
      const { output } = await runTool(env, "exec_command", {
        cmd: scripts.map((script) => `${script} >/dev/null 2>&1 </dev/null & echo $!`).join("\n"),
      });
      started = output!.trim().split("\n").map(Number);
      return started;
    };

    it.each(["", "nohup "])(
      "has time to detach itself (%ssetsid server &); the rest is ended",
      (prefix) =>
        withoutTimers(async () => {
          // The server comes to its setsid only when the call has long ended.
          await writeFile(
            at("server.sh"),
            `until [ -e go ]; do sleep 0.01; done
exec perl -MPOSIX -e 'POSIX::setsid(); open(my $f, ">", "detached"); sleep 60'`,
          );
          const [server, other] = await leave(`${prefix}sh server.sh`, `${prefix}sleep 60`);
          writeFileSync(at("go"), "");
          await until(() => existsSync(at("detached")));
          await allSignals();
          await until(() => !alive(other!));
          expect(alive(server!)).toBe(true);
        }),
    );

    it("is forced to end when it ignores the polite signal", () =>
      withoutTimers(async () => {
        await writeFile(
          at("stubborn.sh"),
          `trap "" TERM; touch ready; while :; do sleep 0.01; done`,
        );
        const [stubborn] = await leave("sh stubborn.sh");
        await until(() => existsSync(at("ready")));
        await allSignals();
        await until(() => !alive(stubborn!));
      }));

    it("is left alone once the group's id may be another program's", () =>
      withoutTimers(async () => {
        await leave("sleep 60");
        // From here on a process has the shell's id. The system gives it out only when nobody
        // of the old group is left; that the child is still there keeps the test to one step.
        const real = process.kill.bind(process);
        const kill = vi
          .spyOn(process, "kill")
          .mockImplementation((pid, signal) => signal === 0 || real(pid, signal));
        await allSignals();
        expect(kill.mock.calls.filter(([, signal]) => signal !== 0)).toEqual([]);
      }));

    it("is ended at once when the harness exits first", () =>
      withoutTimers(async () => {
        const before = process.listeners("exit");
        const [child] = await leave("sleep 60");
        for (const listener of process.listeners("exit"))
          if (!before.includes(listener)) (listener as () => void)();
        await until(() => !alive(child!));
        expect(process.listeners("exit")).toEqual(before);
      }));
  });

  it.skipIf(process.platform === "win32")(
    "loses no output to a harness that is busy while a child holds the pipes",
    async () => {
      const at = (name: string): string => path.join(tmp, name);
      const child = "until [ -e go ]; do sleep 0.01; done; echo late; touch written; sleep 30";
      const session = new ManagedSession({
        cmd: `(${child}) & echo early`,
        cwd: tmp,
        env: process.env,
      });
      try {
        // Right after the command's exit the event loop is held until the child has written and
        // all the time there is for its output has passed.
        session.setExitListener(() =>
          setImmediate(() => {
            const until = Date.now() + 100;
            writeFileSync(at("go"), "");
            while (Date.now() < until || !existsSync(at("written")));
          }),
        );
        let output = "";
        for await (const chunk of session.collect(20_000)) output += chunk;
        expect(output).toBe("early\nlate\n");
      } finally {
        session.kill();
      }
    },
  );
});

describe("harness environment variables never reach a spawned command", () => {
  const KEYS = [
    "PORT",
    "HOST",
    "PENGUIN_CLI_ENTRY",
    "PENGUIN_WEB_DIST",
    "PENGUIN_PORT_FILE",
    "PENGUIN_SEED_ADMIN_PASSWORD",
    "PENGUIN_HOME",
    "PENGUIN_WEB_DB",
    // A sample of the PENGUIN_* the prefix rule covers that no by-name list ever named: the
    // resolved shell, the release feed, the UI language and the install location. Whether these
    // specific ones are set at run time is beside the point — the rule is the prefix, and a new
    // variable added next release has to be covered without anyone remembering this file.
    "PENGUIN_SHELL",
    "PENGUIN_UPDATE_FEED_URL",
    "PENGUIN_LANG",
    "PENGUIN_INSTALL_DIR",
  ] as const;
  const saved: Partial<Record<(typeof KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    // `penguin web` writes PORT/HOST into its own process env as the channel to the server
    // module, so this is exactly the state a real serving process is in.
    for (const k of KEYS) saved[k] = process.env[k];
    process.env.PORT = "7364";
    process.env.HOST = "127.0.0.1";
    process.env.PENGUIN_CLI_ENTRY = "/opt/penguin/lib/dist/index.js";
    process.env.PENGUIN_WEB_DIST = "/opt/penguin/web";
    // The desktop shell's wiring.
    process.env.PENGUIN_PORT_FILE = "/tmp/port-file";
    process.env.PENGUIN_SEED_ADMIN_PASSWORD = "penguin-0000";
    // The data roots this very process is serving from. Inherited, they aim an Agent-started
    // harness at the running one's data — where the lock is already held, so it cannot start.
    process.env.PENGUIN_HOME = "/home/someone/.penguin/data";
    process.env.PENGUIN_WEB_DB = "/home/someone/.penguin/data/web.db";
    process.env.PENGUIN_SHELL = "/opt/penguin/bin/bash";
    process.env.PENGUIN_UPDATE_FEED_URL = "https://example.invalid/feed";
    process.env.PENGUIN_LANG = "zh";
    process.env.PENGUIN_INSTALL_DIR = "/opt/penguin";
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  // Read through node rather than the shell: `echo $PORT` would mean different things in
  // bash and PowerShell, and the resolver picks either depending on the machine.
  const READ_ENV = KEYS.map((k) => `${k}=[' + (process.env.${k} ?? '') + ']`).join(", ");

  it("PORT/HOST and the CLI plumbing are absent, so a dev server the Agent starts picks its own port", async () => {
    const res = await runTool(env, "exec_command", {
      cmd: `node -e "console.log('${READ_ENV}')"`,
    });
    for (const k of KEYS) {
      expect(res.output, `${k} must not reach the child`).toContain(`${k}=[]`);
    }
  });

  it("a differently-cased spelling is stripped too, for Windows' sake", async () => {
    // Windows looks environment names up without regard to case but stores the casing that was
    // written, so `set Port=3000` before `penguin web` reaches a child as PORT — invisible to a
    // strip that only removes the upper-case name. POSIX keeps `Port` and `PORT` apart, which is
    // what lets this run here at all: without the case-insensitive match it passes through.
    process.env.Port = "3000";
    try {
      const res = await runTool(env, "exec_command", {
        cmd: `node -e "console.log('Port=[' + (process.env.Port ?? '') + ']')"`,
      });
      expect(res.output).toContain("Port=[]");
    } finally {
      delete process.env.Port;
    }
  });

  it.each([undefined, "", "enabled"])(
    "preserves NO_COLOR=%s without forcing color on a pipe",
    async (preference) => {
      const saved = {
        NO_COLOR: process.env.NO_COLOR,
        FORCE_COLOR: process.env.FORCE_COLOR,
        CLICOLOR_FORCE: process.env.CLICOLOR_FORCE,
      };
      if (preference === undefined) delete process.env.NO_COLOR;
      else process.env.NO_COLOR = preference;
      process.env.FORCE_COLOR = "3";
      process.env.CLICOLOR_FORCE = "1";
      try {
        const res = await runTool(env, "exec_command", {
          cmd: `node -e "console.log('F=[' + (process.env.FORCE_COLOR ?? '') + '] C=[' + (process.env.CLICOLOR_FORCE ?? '') + '] N=[' + (process.env.NO_COLOR ?? 'missing') + ']')"`,
        });
        expect(res.output).toContain(`F=[] C=[] N=[${preference ?? "missing"}]`);
      } finally {
        for (const [k, v] of Object.entries(saved)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }
    },
  );

  it("the rest of the host environment still passes through", async () => {
    // Deliberately not a PENGUIN_* name any more. This case asserts that stripping is narrow —
    // that a variable the user's own project relies on survives — and a harness-prefixed name
    // can no longer stand for that, since the prefix is itself the rule.
    process.env.MY_PROJECT_TEST_PASSTHROUGH = "kept";
    try {
      const res = await runTool(env, "exec_command", {
        cmd: `node -e "console.log('V=[' + (process.env.MY_PROJECT_TEST_PASSTHROUGH ?? '') + ']')"`,
      });
      expect(res.output).toContain("V=[kept]");
    } finally {
      delete process.env.MY_PROJECT_TEST_PASSTHROUGH;
    }
  });

  it("the vault can put PORT back — stripping the host value is not a hard ban", async () => {
    const vaultEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      vault: { PORT: "3000" },
    });
    try {
      const res = await runTool(vaultEnv, "exec_command", {
        cmd: `node -e "console.log('PORT=[' + (process.env.PORT ?? '') + ']')"`,
      });
      expect(res.output).toContain("PORT=[3000]");
    } finally {
      vaultEnv.dispose();
    }
  });

  it("a PENGUIN_* nobody has invented yet is stripped, because the rule is the prefix", async () => {
    // The point of matching on the prefix: this variable exists in no list, and a feature that
    // adds one next release inherits the protection without anyone editing this file.
    process.env.PENGUIN_SOME_FUTURE_SETTING = "leaked";
    try {
      const res = await runTool(env, "exec_command", {
        cmd: `node -e "console.log('X=[' + (process.env.PENGUIN_SOME_FUTURE_SETTING ?? '') + ']')"`,
      });
      expect(res.output).toContain("X=[]");
    } finally {
      delete process.env.PENGUIN_SOME_FUTURE_SETTING;
    }
  });

  it("the vault can put PENGUIN_HOME back, which is how a shared data root is asked for", async () => {
    // Sharing a root with the running harness is a legitimate config decision; inheriting it from
    // whichever process happens to be serving is not. The vault is where that decision is made.
    // The value is deliberately not path-shaped. Git Bash's MSYS layer rewrites POSIX-looking
    // *values* into Windows paths when it launches a native program, so a real root would come
    // back as `C:/Program Files/Git/home/...` on ci-windows and say nothing about the vault. What
    // is under test is that a stripped name is restored at all — the sibling PORT case above uses
    // a plain "3000" for the same reason.
    const vaultEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      vault: { PENGUIN_HOME: "vault-supplied-root" },
    });
    try {
      const res = await runTool(vaultEnv, "exec_command", {
        cmd: `node -e "console.log('PENGUIN_HOME=[' + (process.env.PENGUIN_HOME ?? '') + ']')"`,
      });
      expect(res.output).toContain("PENGUIN_HOME=[vault-supplied-root]");
    } finally {
      vaultEnv.dispose();
    }
  });

  it("an explicit injection layered after the strip wins, for any PENGUIN_* name", async () => {
    // The strip governs inheritance only — it runs while the host env is copied and never
    // re-applies to entries spread in after it. That seam is what every injection layer
    // relies on (the vault stands in for all of them here): the host's copy of the name is
    // set to a different value to prove the child's value came from the injection, not
    // through inheritance.
    const savedInherited = process.env.PENGUIN_API_URL;
    process.env.PENGUIN_API_URL = "http://inherited.invalid";
    const vaultEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      vault: { PENGUIN_API_URL: "http://injected.example" },
    });
    try {
      const res = await runTool(vaultEnv, "exec_command", {
        cmd: `node -e "console.log('A=[' + (process.env.PENGUIN_API_URL ?? '') + ']')"`,
      });
      expect(res.output).toContain("A=[http://injected.example]");
    } finally {
      vaultEnv.dispose();
      if (savedInherited === undefined) delete process.env.PENGUIN_API_URL;
      else process.env.PENGUIN_API_URL = savedInherited;
    }
  });
});

describe("confineSpawn seam rewrites the exact argv a command spawns", () => {
  // The hosting server's platform layer supplies a SpawnConfiner getter through
  // Agent -> Environment -> CommandSessionManager: the confiner sees the exact argv
  // (shell included) and returns the argv to spawn instead; a throw fails the spawn
  // closed. Standalone Environments (no getter) keep the historical direct spawn.
  let confiner: SpawnConfiner | null = null;
  let confinedEnv: Environment;

  beforeEach(() => {
    confiner = null;
    confinedEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      confineSpawn: () => confiner,
    });
  });
  afterEach(() => {
    confinedEnv.dispose();
  });

  it("the confiner receives the exact argv plus cwd, and its rewrite is what runs", async () => {
    let seen: { argv: readonly string[]; cwd: string; workspaceDir: string } | null = null;
    confiner = (argv, opts) => {
      seen = { argv, cwd: opts.cwd, workspaceDir: opts.workspaceDir };
      // Stand-in runner: replaces the invocation wholesale and prints a marker, proving
      // the child that actually ran is the rewritten argv, not the original shell.
      return {
        argv: [process.execPath, "-e", "console.log('CONFINED wrapped=' + process.argv.length)"],
      };
    };
    const res = await runTool(confinedEnv, "exec_command", { cmd: "echo original" });
    expect(res.output).toContain("CONFINED wrapped=");
    expect(res.output).not.toContain("original\n");
    expect(seen).not.toBeNull();
    // The exact argv contract: last element ends with the command string (after any bundled
    // PATH fallback statement), preceded by the shell.
    expect(seen!.argv.at(-1)).toMatch(/(?:^|; )echo original$/);
    expect(seen!.argv.length).toBeGreaterThanOrEqual(2);
    expect(seen!.cwd).toBe(tmp);
    expect(seen!.workspaceDir).toBe(tmp);
  });

  it("the Session's scratchpad rides beside the Workspace in the confiner's opts; without one there is no such key", async () => {
    const scratchpadDir = path.join(tmp, "scratchpad", "session-1");
    const seen: Array<{ cwd: string; workspaceDir: string; scratchpadDir?: string }> = [];
    confiner = (_argv, opts) => {
      seen.push({ ...opts });
      return { argv: [process.execPath, "-e", "console.log('CONFINED')"] };
    };
    const withScratchpad = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      sessionScratchpadDir: scratchpadDir,
      confineSpawn: () => confiner,
    });
    try {
      const res = await runTool(withScratchpad, "exec_command", { cmd: "echo original" });
      expect(res.output).toContain("CONFINED");
    } finally {
      withScratchpad.dispose();
    }
    await runTool(confinedEnv, "exec_command", { cmd: "echo original" });
    expect(seen).toStrictEqual([
      { cwd: tmp, workspaceDir: tmp, scratchpadDir },
      { cwd: tmp, workspaceDir: tmp },
    ]);
  });

  it("a throwing confiner fails the spawn closed: reported as spawn error, nothing runs", async () => {
    confiner = () => {
      throw new Error('sandbox mode "workspace-write" requested but no backend is usable');
    };
    const res = await runTool(confinedEnv, "exec_command", {
      cmd: "echo leaked > confine-leak.txt",
    });
    expect(res.status).toBe("fatal");
    expect(res.output).toContain('[spawn error: sandbox mode "workspace-write"');
    // Fail-closed means the command never executed — not even unconfined.
    await expect(access(path.join(tmp, "confine-leak.txt"))).rejects.toThrow();
  });

  it("the getter is re-read at every spawn, so a hot-swapped confiner needs no new Environment", async () => {
    const first = await runTool(confinedEnv, "exec_command", { cmd: "echo unconfined-run" });
    expect(first.output).toContain("unconfined-run");
    confiner = () => ({ argv: [process.execPath, "-e", "console.log('CONFINED')"] });
    const second = await runTool(confinedEnv, "exec_command", { cmd: "echo unconfined-run" });
    expect(second.output).toContain("CONFINED");
    expect(second.output).not.toContain("unconfined-run");
  });

  it("the entries a confiner asks for reach the runner, on top of the assembled environment", async () => {
    // A runner that is a script must be able to tell its interpreter how to behave (the
    // desktop app's binary runs a script only under ELECTRON_RUN_AS_NODE); the argv alone
    // cannot say so. The rest of the environment is still the manager's.
    confiner = () => ({
      argv: [
        process.execPath,
        "-e",
        "console.log('RUNNER=' + process.env.PENGUIN_RUNNER_MARK + ' PATH=' + (process.env.PATH ?? '').length)",
      ],
      env: { PENGUIN_RUNNER_MARK: "set-by-confiner" },
    });
    const res = await runTool(confinedEnv, "exec_command", { cmd: "echo original" });
    expect(res.output).toContain("RUNNER=set-by-confiner");
    expect(res.output).not.toMatch(/PATH=0\b/);
  });
});

describe("proxyEnv policy governs the proxy variables commands inherit", () => {
  // The Web server's proxy settings thread a ProxyEnvPolicy getter through
  // Agent -> Environment -> CommandSessionManager: strip (switch off), inject (explicit
  // address), or null (passthrough); standalone Environments (no getter) keep the
  // historical pass-through.
  const KEYS = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"] as const;
  const saved: Partial<Record<(typeof KEYS)[number], string | undefined>> = {};
  let policy: ProxyEnvPolicy | null = null;
  let policyEnv: Environment;

  const INJECT: ProxyEnvPolicy = {
    mode: "inject",
    url: "http://explicit.example:3128",
    noProxy: "corp.example,localhost,127.0.0.1,::1",
  };

  beforeEach(() => {
    for (const k of KEYS) saved[k] = process.env[k];
    process.env.HTTP_PROXY = "http://proxy.corp.example:8080";
    process.env.HTTPS_PROXY = "http://proxy.corp.example:8443";
    process.env.ALL_PROXY = "socks5://proxy.corp.example:1080";
    process.env.NO_PROXY = "localhost,127.0.0.1,::1";
    policy = { mode: "strip" };
    policyEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      proxyEnv: () => policy,
    });
  });
  afterEach(() => {
    policyEnv.dispose();
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("strip: HTTP(S)_PROXY/ALL_PROXY are removed, NO_PROXY stays (inert without them)", async () => {
    const READ = KEYS.map((k) => `${k}=[' + (process.env.${k} ?? '') + ']`).join(" ");
    const res = await runTool(policyEnv, "exec_command", {
      cmd: `node -e "console.log('${READ}')"`,
    });
    expect(res.output).toContain(
      "HTTP_PROXY=[] HTTPS_PROXY=[] ALL_PROXY=[] NO_PROXY=[localhost,127.0.0.1,::1]",
    );
  });

  it("strip: a lowercase spelling is stripped too (the conventional POSIX form)", async () => {
    process.env.https_proxy = "http://proxy.corp.example:8443";
    try {
      const res = await runTool(policyEnv, "exec_command", {
        cmd: `node -e "console.log('s=[' + (process.env.https_proxy ?? '') + ']')"`,
      });
      expect(res.output).toContain("s=[]");
    } finally {
      delete process.env.https_proxy;
    }
  });

  it("inject: the explicit proxy overrides the inherited variables, both spellings", async () => {
    policy = INJECT;
    const READ =
      "H=[' + (process.env.HTTP_PROXY ?? '') + '] h=[' + (process.env.http_proxy ?? '') + '] " +
      "S=[' + (process.env.HTTPS_PROXY ?? '') + '] s=[' + (process.env.https_proxy ?? '') + ']";
    const res = await runTool(policyEnv, "exec_command", {
      cmd: `node -e "console.log('${READ}')"`,
    });
    expect(res.output).toContain(
      "H=[http://explicit.example:3128] h=[http://explicit.example:3128] " +
        "S=[http://explicit.example:3128] s=[http://explicit.example:3128]",
    );
  });

  it("inject: NO_PROXY is replaced with the policy's merged list and ALL_PROXY is removed", async () => {
    policy = INJECT;
    const READ =
      "N=[' + (process.env.NO_PROXY ?? '') + '] n=[' + (process.env.no_proxy ?? '') + '] " +
      "A=[' + (process.env.ALL_PROXY ?? '') + ']";
    const res = await runTool(policyEnv, "exec_command", {
      cmd: `node -e "console.log('${READ}')"`,
    });
    expect(res.output).toContain(
      "N=[corp.example,localhost,127.0.0.1,::1] n=[corp.example,localhost,127.0.0.1,::1] A=[]",
    );
  });

  it("inject: the vault still wins — a per-Agent proxy outranks the injected one", async () => {
    policy = INJECT;
    const vaultEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      vault: { HTTP_PROXY: "http://vault.example:9999" },
      proxyEnv: () => policy,
    });
    try {
      const res = await runTool(vaultEnv, "exec_command", {
        cmd: `node -e "console.log('H=[' + (process.env.HTTP_PROXY ?? '') + ']')"`,
      });
      expect(res.output).toContain("H=[http://vault.example:9999]");
    } finally {
      vaultEnv.dispose();
    }
  });

  it("the getter is re-read at every spawn, so a live settings change needs no new Environment", async () => {
    policy = null;
    const res = await runTool(policyEnv, "exec_command", {
      cmd: `node -e "console.log('H=[' + (process.env.HTTP_PROXY ?? '') + ']')"`,
    });
    expect(res.output).toContain("H=[http://proxy.corp.example:8080]");
  });

  it("without the getter (SDK/CLI standalone), proxy variables pass through", async () => {
    const res = await runTool(env, "exec_command", {
      cmd: `node -e "console.log('H=[' + (process.env.HTTP_PROXY ?? '') + ']')"`,
    });
    expect(res.output).toContain("H=[http://proxy.corp.example:8080]");
  });
});

describe("controlEnv injects the host's harness-control variables into commands", () => {
  // The hosting server threads a controlEnv getter through Environment ->
  // CommandSessionManager so commands the Agent runs can drive the harness back through
  // the CLI/API (PENGUIN_API_URL / PENGUIN_API_TOKEN / the Session coordinates).

  it("injected PENGUIN_* variables reach the child even though inherited ones are stripped", async () => {
    // The host process's own PENGUIN_API_URL must NOT leak through inheritance; the same
    // name from controlEnv must arrive — injection happens after the prefix strip.
    process.env.PENGUIN_API_URL = "http://inherited.example:1";
    const controlled = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      controlEnv: () => ({
        PENGUIN_API_URL: "http://localhost:7364",
        PENGUIN_SESSION_ID: "session-x",
      }),
    });
    try {
      const res = await runTool(controlled, "exec_command", {
        cmd: `node -e "console.log('U=[' + (process.env.PENGUIN_API_URL ?? '') + '] S=[' + (process.env.PENGUIN_SESSION_ID ?? '') + ']')"`,
      });
      expect(res.output).toContain("U=[http://localhost:7364] S=[session-x]");
    } finally {
      controlled.dispose();
      delete process.env.PENGUIN_API_URL;
    }
  });

  it("controlEnv overrides a vault entry of the same name (sanctioned host wiring wins)", async () => {
    const controlled = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      vault: { PENGUIN_API_TOKEN: "vault-token", KEEP_ME: "vault-kept" },
      controlEnv: () => ({ PENGUIN_API_TOKEN: "boot-token" }),
    });
    try {
      const res = await runTool(controlled, "exec_command", {
        cmd: `node -e "console.log('T=[' + (process.env.PENGUIN_API_TOKEN ?? '') + '] K=[' + (process.env.KEEP_ME ?? '') + ']')"`,
      });
      expect(res.output).toContain("T=[boot-token] K=[vault-kept]");
    } finally {
      controlled.dispose();
    }
  });

  it("the getter is re-read at every spawn, so a rotated token reaches running Sessions", async () => {
    let token = "first";
    const controlled = new Environment({
      workspaceDir: tmp,
      toolConfig: sessionConfig(),
      controlEnv: () => ({ PENGUIN_API_TOKEN: token }),
    });
    try {
      const read = `node -e "console.log('T=[' + (process.env.PENGUIN_API_TOKEN ?? '') + ']')"`;
      expect((await runTool(controlled, "exec_command", { cmd: read })).output).toContain(
        "T=[first]",
      );
      token = "second";
      expect((await runTool(controlled, "exec_command", { cmd: read })).output).toContain(
        "T=[second]",
      );
    } finally {
      controlled.dispose();
    }
  });
});

describe.skipIf(process.platform === "win32")(
  "pathPrepend puts the host's own directories in front of a command's PATH",
  () => {
    // The hosting server threads a pathPrepend getter through Environment ->
    // CommandSessionManager so a command an Agent runs reaches the harness's own `penguin`
    // rather than whatever the machine has installed globally.
    // A shell BUILTIN, deliberately: these cases run with PATH rewritten out from under
    // them (that is the subject), so a reader that has to be found on PATH would be
    // reporting on its own resolvability as much as on the value. `export` puts the same
    // string in the environment any child would inherit.
    const READ_PATH = 'echo "P=[$PATH]"';
    let shimDir: string;
    let prepend: string[];
    let prepared: Environment;

    beforeEach(async () => {
      shimDir = path.join(tmp, "shim");
      await mkdir(shimDir, { recursive: true });
      const script = path.join(shimDir, "penguin");
      await writeFile(script, "#!/bin/sh\necho harness-cli\n");
      await chmod(script, 0o755);
      prepend = [shimDir];
      prepared = new Environment({
        workspaceDir: tmp,
        toolConfig: sessionConfig(),
        pathPrepend: () => prepend,
      });
    });

    afterEach(() => prepared.dispose());

    it("a bare command name resolves the prepended directory's copy", async () => {
      const res = await runTool(prepared, "exec_command", { cmd: "penguin" });
      expect(res.output).toContain("harness-cli");
    });

    it("the directory is FIRST on the PATH the command sees", async () => {
      // Not merely present: commands run through a LOGIN shell, whose profile rewrites PATH
      // after the child environment was set (on a Debian-family box /etc/profile replaces it
      // outright). Being in front of whatever that left is the whole point.
      const res = await runTool(prepared, "exec_command", { cmd: READ_PATH });
      expect(res.output).toContain(`P=[${shimDir}${path.delimiter}`);
    });

    it("a vault PATH does not displace it", async () => {
      // The vault replaces the inherited PATH the harness prepared; the statement in front
      // of the command runs afterwards, so the harness's own directory leads either way.
      // (The value still has to carry the session shell, which is spawned by bare name
      // against this very PATH — a vault entry without one is an ENOENT before any of this,
      // long-standing behaviour of a vault PATH rather than anything prepending changes.
      // Nothing else has to be there: the command below is a builtin.)
      const vaultEnv = new Environment({
        workspaceDir: tmp,
        toolConfig: sessionConfig(),
        vault: { PATH: "/usr/bin:/bin" },
        pathPrepend: () => prepend,
      });
      try {
        const res = await runTool(vaultEnv, "exec_command", { cmd: READ_PATH });
        expect(res.output).toContain(`P=[${shimDir}${path.delimiter}`);
      } finally {
        vaultEnv.dispose();
      }
    });

    it("the getter is re-read at every spawn: nothing prepended, nothing added", async () => {
      prepend = [];
      const res = await runTool(prepared, "exec_command", { cmd: READ_PATH });
      expect(res.output).not.toContain(shimDir);
      prepend = [shimDir];
      expect((await runTool(prepared, "exec_command", { cmd: "penguin" })).output).toContain(
        "harness-cli",
      );
    });

    it("the command the host lists is the one the Agent wrote, without the PATH statement", async () => {
      const cmd = "sleep 5";
      await runTool(prepared, "exec_command", { cmd, yield_time_ms: 200 });
      const listed = prepared.listBackgroundCommands();
      expect(listed).toHaveLength(1);
      expect(listed[0]!.cmd).toBe(cmd);
    });
  },
);

describe("exec_command — a working directory that is not there", () => {
  // Node reports an unusable `cwd` as `spawn <shell> ENOENT`: the error names the COMMAND,
  // so a Workspace deleted under a live Session reads exactly like a missing shell. These
  // pin the honest message — the one difference between "install bash" and "your Workspace
  // is gone" for whoever reads the reply.

  it("names the missing Workspace instead of blaming the shell", async () => {
    // The Session is live and its Environment already built; the directory goes away
    // underneath it, which is all it takes — the Workspace is validated when a Session
    // loads and never again.
    await rm(tmp, { recursive: true, force: true });
    const res = await runTool(env, "exec_command", { cmd: "echo test" });
    expect(res.output).toContain("working directory does not exist");
    expect(res.output).toContain(tmp);
    expect(res.output).not.toContain("ENOENT");
    expect(res.output).not.toContain("spawn bash");
    expect(res.status).toBe("fatal");
  });

  it("names a workdir argument that does not resolve, rather than the shell", async () => {
    const res = await runTool(env, "exec_command", {
      cmd: "echo test",
      workdir: "no/such/subdir",
    });
    expect(res.output).toContain("working directory does not exist");
    expect(res.output).toContain(path.join(tmp, "no/such/subdir"));
    expect(res.output).not.toContain("spawn bash");
  });

  it("names a workdir that is a file, not a directory", async () => {
    const file = path.join(tmp, "notadir.txt");
    await writeFile(file, "x");
    const res = await runTool(env, "exec_command", { cmd: "echo test", workdir: "notadir.txt" });
    expect(res.output).toContain("is not a directory");
    expect(res.output).toContain(file);
  });

  it("still runs normally when the Workspace is there", async () => {
    const res = await runTool(env, "exec_command", { cmd: "echo test" });
    expect(res.output).toContain("test");
    expect(res.status).toBe("completed");
  });
});
