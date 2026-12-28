/**
 * Waiting for the server the shell started (src/start-watch.ts): no fixed deadline while the
 * server keeps reporting progress, a failure only on a real stall or an exit, and a failed start
 * never leaves its process behind to hold the data root (#2194).
 * - An exit during a port read or HTTP probe beats a late successful result.
 * - An unfinished output line stays bounded. Once ready, output is logged but no longer
 *   interpreted as startup progress.
 *
 * Most cases drive a fake child on a virtual clock, so a start of minutes takes no time; the last
 * two run a real Node process, so the kill and the exit are the operating system's.
 */
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startProgressLine } from "@prismshadow/penguin-server/start-progress";
import type { StartStep } from "@prismshadow/penguin-server/start-progress";
import { ServerStartFailure } from "../src/start-failure.js";
import { START_STALL_MS, superviseStart } from "../src/start-watch.js";
import type { StartingChild } from "../src/start-watch.js";

/** The limit the shell used to give the whole start (#2194). */
const OLD_LIMIT_MS = 30_000;

/** A clock that moves only when the code under test sleeps, running what is due on the way. */
function virtualClock() {
  let now = 0;
  let due: { at: number; run: () => void }[] = [];
  return {
    now: () => now,
    at(ms: number, run: () => void) {
      due.push({ at: ms, run });
    },
    async sleep(ms: number) {
      const until = now + ms;
      for (;;) {
        const next = due.filter((e) => e.at <= until).sort((a, b) => a.at - b.at)[0];
        if (next === undefined) break;
        due = due.filter((e) => e !== next);
        now = Math.max(now, next.at);
        next.run();
      }
      now = until;
    },
  };
}

class FakeChild extends EventEmitter implements StartingChild {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  kills = 0;
  exited = false;
  /** False: a process that ignores the kill. */
  diesOnKill = true;
  say(stream: "stdout" | "stderr", text: string): void {
    this[stream].emit("data", Buffer.from(text));
  }
  progress(step: StartStep, elapsedMs?: number): void {
    this.say("stdout", `${startProgressLine(step, elapsedMs)}\n`);
  }
  exit(code: number): void {
    this.exited = true;
    this.emit("exit", code);
  }
  kill(): boolean {
    this.kills += 1;
    if (this.diesOnKill) this.exit(1);
    return true;
  }
}

function harness(opts: { answers?: boolean } = {}) {
  const clock = virtualClock();
  const child = new FakeChild();
  let portFile: string | null = null;
  const steps: StartStep[] = [];
  const logged: string[] = [];
  const start = () =>
    superviseStart(child, {
      readPortFile: () => portFile,
      probeHttp: async () => opts.answers ?? true,
      log: (chunk) => logged.push(chunk),
      onStep: (step) => steps.push(step),
      now: clock.now,
      sleep: clock.sleep,
    });
  return {
    clock,
    child,
    steps,
    logged,
    start,
    announce: (port: number) => {
      portFile = `${port}\n`;
    },
  };
}

/** A server that reports `step` and then its heartbeat every 5 s until `untilMs`. */
function heartbeat(
  h: ReturnType<typeof harness>,
  step: StartStep,
  fromMs: number,
  untilMs: number,
) {
  h.clock.at(fromMs, () => h.child.progress(step));
  for (let t = fromMs + 5_000; t < untilMs; t += 5_000) {
    h.clock.at(t, () => h.child.progress(step, t - fromMs));
  }
}

async function failureOf(promise: Promise<unknown>): Promise<ServerStartFailure> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof ServerStartFailure) return err;
    throw err;
  }
  throw new Error("the start did not fail");
}

describe("waiting for the embedded server to start", () => {
  it("keeps forwarding output after startup without interpreting it as progress", async () => {
    const h = harness();
    h.announce(41873);
    await expect(h.start()).resolves.toBe(41873);
    h.child.progress("seed-admin");
    expect(h.steps).toEqual([]);
    expect(h.logged.join("")).toContain("[server] starting: seed-admin");
  });

  it("keeps the failure tail bounded when a child never sends a newline", async () => {
    const h = harness();
    h.clock.at(0, () => {
      h.child.say("stdout", "prefix");
      for (let i = 0; i < 10; i++) h.child.say("stdout", "x".repeat(1024));
      h.child.exit(1);
    });
    const failure = await failureOf(h.start());
    expect(failure.detail.tail).toHaveLength(1);
    expect(failure.detail.tail[0]).toMatch(/^prefixx+…$/);
    expect(failure.detail.tail[0]!.length).toBeLessThan(1024);
  });

  it.each(["read", "probe"])(
    "rejects a late port when the child exits during %s",
    async (stage) => {
      const child = new FakeChild();
      const clock = virtualClock();
      const failure = await failureOf(
        superviseStart(child, {
          readPortFile: async () => {
            if (stage === "read") child.exit(1);
            return "41873\n";
          },
          probeHttp: async () => {
            if (stage !== "probe") throw new Error("probed a stale port");
            child.exit(1);
            return true;
          },
          log: () => {},
          sleep: clock.sleep,
          now: clock.now,
        }),
      );
      expect(failure.kind).toBe("exited");
      expect(child.kills).toBe(0);
    },
  );

  it("keeps waiting past the old 30 s limit for a server that is making progress", async () => {
    const h = harness();
    heartbeat(h, "check-lock", 0, 200);
    heartbeat(h, "build-platform", 200, 41_000);
    heartbeat(h, "seed-admin", 41_000, 45_000);
    h.clock.at(45_000, () => h.announce(41873));

    await expect(h.start()).resolves.toBe(41873);
    expect(h.clock.now()).toBeGreaterThan(OLD_LIMIT_MS);
    expect(h.steps).toEqual(["check-lock", "build-platform", "seed-admin"]);
    expect(h.child.kills).toBe(0);
  });

  it("waits through a long silence that is shorter than the stall limit", async () => {
    const h = harness();
    // Loading the bundle, before the first line: an antivirus scanning new files is slowest here.
    h.clock.at(START_STALL_MS - 1_000, () => h.child.progress("check-lock"));
    h.clock.at(START_STALL_MS + 5_000, () => h.announce(41873));

    await expect(h.start()).resolves.toBe(41873);
  });

  it("gives up on a server that falls silent, saying where it stopped, and stops it", async () => {
    const h = harness();
    h.clock.at(0, () => h.child.progress("migrate-data-root"));
    h.clock.at(100, () =>
      h.child.say("stdout", "[layout] moved the Project p1 to /root/projects/p1\n"),
    );
    h.clock.at(200, () => h.child.progress("build-platform"));
    h.clock.at(5_200, () => h.child.progress("build-platform", 5_000));

    const failure = await failureOf(h.start());

    expect(failure.kind).toBe("stalled");
    expect(failure.detail.step).toBe("build-platform");
    // Failed at the stall limit, counted from the last heartbeat, not from the start.
    expect(failure.detail.silentMs).toBeGreaterThanOrEqual(START_STALL_MS);
    expect(failure.detail.silentMs).toBeLessThan(START_STALL_MS + 1_000);
    // The tail is what it said, not the progress lines the step already stands for.
    expect(failure.detail.tail).toEqual(["[layout] moved the Project p1 to /root/projects/p1"]);
    // Everything it said still reached the log.
    expect(h.logged.join("")).toContain("[server] starting: build-platform (5 s)");
    expect(h.child.kills).toBe(1);
    expect(h.child.exited).toBe(true);
  });

  it("reports the reason a server gave for stopping, and leaves an exited process alone", async () => {
    const h = harness();
    h.clock.at(0, () => h.child.progress("migrate-data-root"));
    h.clock.at(300, () => {
      h.child.say(
        "stderr",
        'LayoutMigrationError: The data root holds a Project named "projects". Nothing was moved.\n',
      );
      h.child.exit(4);
    });

    const failure = await failureOf(h.start());

    expect(failure.kind).toBe("exited");
    expect(failure.detail.reason).toBe(
      'LayoutMigrationError: The data root holds a Project named "projects". Nothing was moved.',
    );
    expect(failure.detail.step).toBe("migrate-data-root");
    expect(h.child.kills).toBe(0);
  });

  it("stops a server that announced its port but does not answer there", async () => {
    const h = harness({ answers: false });
    h.clock.at(0, () => h.child.progress("build-app"));
    h.clock.at(500, () => h.announce(41873));

    const failure = await failureOf(h.start());

    expect(failure.kind).toBe("unanswered");
    expect(h.child.kills).toBe(1);
  });

  it("does not hang on a process that ignores the kill", async () => {
    const h = harness();
    h.child.diesOnKill = false;
    h.clock.at(0, () => h.child.progress("seed-admin"));

    const failure = await failureOf(h.start());

    expect(failure.kind).toBe("stalled");
    expect(h.child.kills).toBe(1);
    expect(h.child.exited).toBe(false);
  });

  it("keeps the last lines of output, a line still missing its end included", async () => {
    const h = harness();
    h.clock.at(0, () => {
      for (let i = 1; i <= 20; i += 1) h.child.say("stdout", `line ${i}\n`);
      h.child.say("stderr", "Error: half a li");
    });

    const failure = await failureOf(h.start());

    expect(failure.detail.tail.at(-1)).toBe("Error: half a li");
    expect(failure.detail.tail.at(-2)).toBe("line 20");
    expect(failure.detail.tail.length).toBeLessThan(20);
  });
});

describe("a real process starting", () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir !== null) fs.rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  function run(script: string, stallMs: number) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-start-watch-"));
    const portFile = path.join(dir, "server-port");
    const child = spawn(process.execPath, ["-e", script], {
      env: { ...process.env, PORT_FILE: portFile },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const started = superviseStart(child as unknown as StartingChild, {
      readPortFile: () => {
        try {
          return fs.readFileSync(portFile, "utf8");
        } catch {
          return null;
        }
      },
      probeHttp: async () => true,
      log: () => {},
      now: Date.now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      stallMs,
      orphanExitMs: 3_000,
    });
    return { child, started };
  }

  it("is waited for while its heartbeat goes on, longer than the stall limit in all", async () => {
    const { child, started } = run(
      `const step = (s) => console.log("[server] starting: " + s);
       step("build-platform");
       const beat = setInterval(() => step("build-platform (1 s)"), 200);
       setTimeout(() => {
         clearInterval(beat);
         require("node:fs").writeFileSync(process.env.PORT_FILE, "41873\\n");
         setTimeout(() => {}, 5000);
       }, 1500);`,
      800,
    );
    await expect(started).resolves.toBe(41873);
    child.kill();
  }, 15_000);

  it("is stopped when it stalls, so nothing is left holding the data root", async () => {
    const { child, started } = run(
      `console.log("[server] starting: seed-admin"); setInterval(() => {}, 1000);`,
      600,
    );
    const failure = await failureOf(started);
    expect(failure.kind).toBe("stalled");
    expect(failure.detail.step).toBe("seed-admin");
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
  }, 15_000);
});
