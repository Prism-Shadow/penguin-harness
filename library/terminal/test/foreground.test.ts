/**
 * Which terminals have a program in front (src/foreground.ts), which the desktop app names before a
 * quit ends it.
 *
 * - Given a shell at its prompt, nothing is running there; given a program started in it, one is,
 *   until it ends. A job sent to the background leaves the shell at its prompt.
 * - The terminals of every user count, since stopping the server ends them all.
 * - A process name with spaces and parentheses does not shift what is read from Linux's /proc.
 */
import os from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { foregroundGroupOf, foregroundGroupsOf } from "../src/foreground.js";
import { TerminalManager } from "../src/manager.js";

describe("what the system says of a shell", () => {
  it("is read behind the name in /proc, whatever that holds", () => {
    expect(foregroundGroupOf("41 (zsh) S 1 41 41 34816 57 4194304 0")).toBe(57);
    expect(foregroundGroupOf("41 (a) b (c) S 1 41 41 34816 57 4194304 0")).toBe(57);
    // No terminal, and no process.
    expect(foregroundGroupOf("41 (node) S 1 41 41 0 -1 4194304 0")).toBeNull();
    expect(foregroundGroupOf("")).toBeNull();
  });

  it("is read from the lines of ps", () => {
    expect([...foregroundGroupsOf("   41    57\n 1200  1200\n   43     0\n")]).toEqual([
      [41, 57],
      [1200, 1200],
    ]);
  });
});

describe.skipIf(process.platform === "win32")("terminals with a program in front", () => {
  let manager: TerminalManager | null = null;
  afterEach(() => {
    manager?.disposeAll();
    manager = null;
  });

  async function until(count: number): Promise<void> {
    await expect.poll(() => manager!.countBusy(), { timeout: 20_000, interval: 50 }).toBe(count);
  }

  it("are counted while it runs, over every user", { timeout: 60_000 }, async () => {
    manager = new TerminalManager({ register: () => () => {}, claim: () => undefined });
    expect(await manager.countBusy()).toBe(0);
    const open = (ownerUserId: string) =>
      manager!.create({ cwd: os.tmpdir(), ownerUserId, shell: "/bin/sh" });
    const [first, second] = [await open("one"), await open("two")];
    await until(0);

    first.write("sleep 300\r");
    await until(1);
    second.write("sleep 300\r");
    await until(2);

    // Ctrl+C ends the first; the second's is in the background once it is started again there.
    first.write("\x03");
    await until(1);
    second.write("\x03");
    await until(0);
    second.write("sleep 300 & echo started-$((40 + 2))\r");
    await expect
      .poll(() => second.capture().lines.join("\n"), { timeout: 20_000 })
      .toContain("started-42");
    await until(0);
  });
});
