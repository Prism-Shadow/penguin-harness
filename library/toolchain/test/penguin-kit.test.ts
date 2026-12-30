import { describe, expect, it } from "vitest";
import {
  createPenguinKitProgram,
  runPenguinKit,
  type GenIfacesHost,
  type PenguinKitIo,
} from "../src/penguin-kit.js";

function createMemoryIo(): { io: PenguinKitIo; stdout: () => string; stderr: () => string } {
  let out = "";
  let err = "";
  return {
    io: {
      stdout: (s) => void (out += s),
      stderr: (s) => void (err += s),
    },
    stdout: () => out,
    stderr: () => err,
  };
}

const dummyHost = {} as GenIfacesHost;

describe("penguin-kit CLI (commander)", () => {
  it("registers build, size and docs subcommands with documented options", () => {
    const program = createPenguinKitProgram(dummyHost);
    const names = program.commands.map((c) => c.name());
    expect(names).toEqual(["build", "size", "docs"]);
    expect(program.commands[0]!.helpInformation()).toContain("--components-out");
    expect(program.commands[1]!.helpInformation()).toContain("--why");
    expect(program.commands[2]!.helpInformation()).toContain("--out");
  });

  it("isolates repeated invocations and returns POSIX exit codes", () => {
    const a = createMemoryIo();
    const b = createMemoryIo();
    const c = createMemoryIo();

    expect(runPenguinKit(["--help"], dummyHost, a.io)).toBe(0);
    expect(a.stdout()).toContain("build");
    expect(a.stdout()).toContain("docs");

    expect(runPenguinKit(["docs", "--chck"], dummyHost, b.io)).toBe(2);
    expect(b.stderr()).toContain("unknown option '--chck'");
    expect(b.stderr()).toContain("--check");

    expect(runPenguinKit(["bld"], dummyHost, c.io)).toBe(2);
    expect(c.stderr()).toContain("unknown command 'bld'");
    expect(c.stderr()).toContain("build");

    const d = createMemoryIo();
    expect(runPenguinKit(["--"], dummyHost, d.io)).toBe(2);
  });
});
