import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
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
  it("registers build, size, docs and test subcommands with documented options", () => {
    const program = createPenguinKitProgram(dummyHost);
    const names = program.commands.map((c) => c.name());
    expect(names).toEqual(["build", "size", "docs", "test"]);
    expect(program.commands[0]!.helpInformation()).toContain("--components-out");
    expect(program.commands[1]!.helpInformation()).toContain("--why");
    expect(program.commands[2]!.helpInformation()).toContain("--out");
    expect(program.commands[3]!.helpInformation()).toContain("library/<name>");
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

/**
 * A plugin's `docs/guide.md` is written by hand for the Agent that uses it; `penguin-kit docs`
 * generates the pages around it.
 *
 * - Given a package with a guide, the generated index sends the reader to it, and the guide's own
 *   text is left as written.
 * - Given a package without one, the docs are still generated, the index names no guide, and the
 *   author is told which package lacks it.
 */
describe("penguin-kit docs and the plugin's guide", () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

  function generate(guide?: string) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-guide-"));
    dirs.push(dir);
    const docs = path.join(dir, "docs");
    fs.mkdirSync(docs);
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "@example/with-guide", version: "1.0.0" }),
    );
    fs.writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { noLib: true, types: [] }, files: ["index.ts"] }),
    );
    fs.writeFileSync(path.join(dir, "index.ts"), "export {};\n");
    if (guide !== undefined) fs.writeFileSync(path.join(docs, "guide.md"), guide);
    const { io, stderr } = createMemoryIo();
    const code = runPenguinKit(
      ["docs", "--project", path.join(dir, "tsconfig.json"), "--out", docs],
      dummyHost,
      io,
    );
    return { code, stderr: stderr(), docs };
  }

  it("sends the reader of the index to the guide and leaves its text alone", () => {
    const { code, stderr, docs } = generate("# Mine\n");
    expect(code).toBe(0);
    expect(stderr).toBe("");
    expect(fs.readFileSync(path.join(docs, "index.md"), "utf8")).toContain("(./guide.md)");
    expect(fs.readFileSync(path.join(docs, "guide.md"), "utf8")).toBe("# Mine\n");
  });

  it("generates the docs of a package without a guide and says that it is missing", () => {
    const { code, stderr, docs } = generate();
    expect(code).toBe(0);
    expect(stderr).toContain("@example/with-guide");
    expect(fs.readFileSync(path.join(docs, "index.md"), "utf8")).not.toContain("guide.md");
    expect(fs.existsSync(path.join(docs, "guide.md"))).toBe(false);
  });
});
