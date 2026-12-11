/**
 * This host's own sampler against a real process: a child that spins for a while is read, and
 * its CPU and memory come back as numbers. It runs on whichever platform runs the suite — Linux
 * on every pull request, macOS and Windows on CI's scheduled matrix — so each platform's reading
 * is exercised for real somewhere.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { measureProcesses, samplerFor } from "../src/server/proc.js";

let child: ChildProcess | null = null;

afterEach(() => {
  child?.kill();
  child = null;
});

const sampler = samplerFor();

describe.skipIf(sampler === null)("this platform's sampler", () => {
  it("reads a busy child's CPU and memory without elevation", async () => {
    child = spawn(
      process.execPath,
      ["-e", "const end = Date.now() + 20000; while (Date.now() < end) {}"],
      { stdio: "ignore" },
    );
    const pid = child.pid!;
    // Let it start spinning before the first reading.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const usage = (await measureProcesses([pid], { sampler, intervalMs: 500 })).get(pid);
    expect(usage?.memory).toBeGreaterThan(1024 * 1024);
    // A spinning loop is close to one core; on a loaded runner, comfortably above zero.
    expect(usage?.cpu).toBeGreaterThan(10);
    expect(usage?.cpu).toBeLessThanOrEqual(100);
  }, 30_000);
});
