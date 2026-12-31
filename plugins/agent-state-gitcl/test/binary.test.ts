/**
 * Finding the host's `git` for the Agent State engine.
 *
 * - On a Mac whose first `git` is Apple's stand-in and whose command line tools are missing, the
 *   probe says so and never runs that `git`: running it would open Apple's installer.
 * - With the tools installed, or with another `git` before it, `git` runs as anywhere else.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runVersion, type GitHost } from "../src/binary.js";

describe.skipIf(process.platform !== "darwin")("the git command on a Mac", () => {
  let own: string;
  beforeAll(async () => {
    own = await mkdtemp(path.join(os.tmpdir(), "penguin-git-path-"));
    await writeFile(path.join(own, "git"), "#!/bin/sh\n", { mode: 0o755 });
  });
  afterAll(() => rm(own, { recursive: true, force: true }));

  function mac(hostPath: string, tools: boolean): GitHost & { ran: string[] } {
    const ran: string[] = [];
    return {
      platform: "darwin",
      path: hostPath,
      ran,
      run: async (program, args) => {
        ran.push([program, ...args].join(" "));
        if (program.endsWith("xcode-select") && !tools) throw new Error("exit 2");
        return { stdout: program === "git" ? "git version 2.50.1 (Apple Git-155)\n" : "/tools\n" };
      },
    };
  }

  it("does not run Apple's stand-in without the command line tools", async () => {
    const host = mac("/usr/bin:/bin", false);
    await expect(runVersion(host)).rejects.toThrow("command line tools are not installed");
    expect(host.ran).toEqual(["/usr/bin/xcode-select -p"]);
  });

  it("runs Apple's git once the tools are there", async () => {
    const host = mac("/usr/bin:/bin", true);
    expect((await runVersion(host)).version).toBe("2.50.1");
    expect(host.ran).toEqual(["/usr/bin/xcode-select -p", "git version"]);
  });

  it("asks nothing of Xcode when another git comes first", async () => {
    const host = mac(`${own}:/usr/bin`, false);
    expect((await runVersion(host)).version).toBe("2.50.1");
    expect(host.ran).toEqual(["git version"]);
  });
});
