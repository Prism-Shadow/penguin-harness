import {
  generateHelpTextForAllCommands,
  type Application,
  type CommandContext,
  type StricliProcess,
} from "@stricli/core";
import { describe, expect, it } from "vitest";
import { penguinKitApp, runPenguinKit, type GenIfacesHost } from "../src/penguin-kit.js";

function createMemoryProcess(): {
  proc: StricliProcess;
  stdout: () => string;
  stderr: () => string;
} {
  let out = "";
  let err = "";
  const proc: StricliProcess = {
    stdout: { write: (s) => void (out += s) },
    stderr: { write: (s) => void (err += s) },
    env: { STRICLI_NO_COLOR: "1" },
  };
  return { proc, stdout: () => out, stderr: () => err };
}

const dummyHost = {} as GenIfacesHost;

describe("penguinKitApp (@stricli/core stateless & modular)", () => {
  it("supports static help reflection across all routes without executing commands", () => {
    const docs = generateHelpTextForAllCommands(
      penguinKitApp as unknown as Application<CommandContext>,
    );
    const routes = docs.map(([route]) => route);
    expect(routes).toContain("penguin-kit build");
    expect(routes).toContain("penguin-kit docs");
    expect(docs.find(([r]) => r === "penguin-kit build")?.[1]).toContain("--components-out");
  });

  it("runs isolated concurrent invocations with zero shared state", async () => {
    const a = createMemoryProcess();
    const b = createMemoryProcess();
    const c = createMemoryProcess();

    await Promise.all([
      runPenguinKit(["--help"], dummyHost, a.proc),
      runPenguinKit(["docs", "--chck"], dummyHost, b.proc),
      runPenguinKit(["bld"], dummyHost, c.proc),
    ]);

    expect(a.proc.exitCode).toBe(0);
    expect(a.stdout()).toContain("penguin-kit build");
    expect(b.proc.exitCode).toBe(2);
    expect(b.stderr()).toContain("did you mean --check");
    expect(c.proc.exitCode).toBe(2);
    expect(c.stderr()).toContain("did you mean `build`");
  });
});
