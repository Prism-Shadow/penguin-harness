/**
 * The programs running in terminals (src/busy.ts), which the desktop app names before a quit, and
 * the end a quit gives them (TerminalManager.hangUpAll).
 *
 * - Given a shell at its prompt, nothing runs there; given a job in front, in the background or
 *   stopped, one does, by its first program's name, until it ends. Every user's terminals count.
 * - What goes on when the terminal closes is not counted: tmux and screen, and on Linux a job under
 *   `nohup`. Nor are a prompt's helpers, or a job that has ended.
 * - Given jobs in the background, stopped and under `nohup`, when the shells are hung up, then the
 *   first two end, as in any terminal, and the last one lives on.
 */
import os from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { jobsOf } from "../src/busy.js";
import { TerminalManager } from "../src/manager.js";

describe("the jobs of a shell", () => {
  it("are its children in groups of their own, each named by its first program", () => {
    const listing = [
      "  41     1    41 ttys001  Ss    -zsh",
      "  50    41    50 ttys001  S+    /usr/local/bin/node",
      "  51    41    50 ttys001  S+    /bin/cat",
      "  52    50    50 ttys001  S+    /usr/bin/child",
      "  60    41    60 ttys001  T     /Applications/A B/my editor",
      // A helper in the shell's group, one with its own terminal, one let go, and one that ended.
      "  61    41    41 ttys001  S     /bin/helper",
      "  62    41    62 ttys009  Ss+   /bin/zsh",
      "  63     1    63 ttys001  SN    gitstatusd",
      "  64    41    64 ttys001  Z     (sleep)",
      "  70     1    70 ttys002  Ss+   /bin/bash",
      "",
    ].join("\n");
    expect(jobsOf([41, 70, 99], listing, false)).toEqual([["node", "my editor"]]);
  });

  it("are named without the path in a title the program gave itself", () => {
    const named = (listed: string) =>
      jobsOf([41], `41 1 41 ttys001 Ss -zsh\n50 41 50 ttys001 S+ ${listed}`, false)[0]?.[0];
    expect(named("vite /Users/x/my project")).toBe("vite");
    expect(named("npm run dev")).toBe("npm run dev");
    expect(named("/usr/local/bin/node")).toBe("node");
  });

  it("leave out what goes on when the terminal closes", () => {
    const listing = [
      "41 1 41 pts/1 Ss 0000000000384004 zsh",
      "50 41 50 pts/1 S+ 0000000000000000 tmux: client",
      "51 41 51 pts/1 SN 0000000000000001 server",
      "52 41 52 pts/1 SN 0000000001001000 python3",
    ].join("\n");
    expect(jobsOf([41], listing, true)).toEqual([["python3"]]);
  });
});

describe.skipIf(process.platform === "win32")("terminals with a program running", () => {
  let manager: TerminalManager | null = null;
  const left: number[] = [];
  afterEach(async () => {
    await manager?.hangUpAll(5000);
    manager?.disposeAll();
    manager = null;
    for (const pid of left.splice(0)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Ended, as it should.
      }
    }
  });

  const open = (ownerUserId: string) => {
    manager ??= new TerminalManager({ register: () => () => {}, claim: () => undefined });
    return manager.create({ cwd: os.tmpdir(), ownerUserId, shell: "/bin/bash" });
  };
  const until = (jobs: string[][]) =>
    expect.poll(() => manager!.runningJobs(), { timeout: 20_000, interval: 50 }).toEqual(jobs);

  it("are told while it runs, over every user", { timeout: 60_000 }, async () => {
    const [first, second] = [await open("one"), await open("two")];
    await until([]);
    first.write("sleep 300\r");
    await until([["sleep"]]);
    second.write("sleep 300 | cat\r");
    await until([["sleep"], ["sleep"]]);

    // Stopped, it still runs; ended by Ctrl+C, it does not.
    first.write("\x1a");
    second.write("\x03");
    await until([["sleep"]]);
    second.write("sleep 300 &\r");
    await until([["sleep"], ["sleep"]]);
  });

  it("end with their shell, except under nohup", { timeout: 60_000 }, async () => {
    const shell = await open("one");
    const screen = () => shell.capture().lines.join("\n");
    shell.write("sleep 300 &\r");
    shell.write("nohup sleep 300 >/dev/null 2>&1 &\r");
    shell.write("echo started-$((40 + 2)); sleep 300\r");
    await expect.poll(screen, { timeout: 20_000 }).toMatch(/started-42/);
    // `ps` tells a job under nohup from the others on Linux alone (src/busy.ts).
    const jobs = process.platform === "linux" ? 2 : 3;
    await until([Array.from({ length: jobs }, () => "sleep")]);
    shell.write("\x1a");
    await expect.poll(screen, { timeout: 20_000 }).toMatch(/Stopped/);
    shell.write("echo pids: $(jobs -p) :\r");
    await expect.poll(screen, { timeout: 20_000 }).toMatch(/pids: [\d ]+:/);
    const pids = screen()
      .match(/pids: ([\d ]+) :/)![1]!
      .split(" ")
      .map(Number);
    left.push(...pids);
    const [background, kept, stopped] = pids as [number, number, number];

    await manager!.hangUpAll(20_000);
    manager!.disposeAll();
    const runs = (pid: number) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    await expect.poll(() => [background, stopped].some(runs), { timeout: 20_000 }).toBe(false);
    expect(runs(kept)).toBe(true);
  });
});
