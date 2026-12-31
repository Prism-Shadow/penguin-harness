/**
 * Which paths of a waiting call lead outside the workspace (src/runtime/outside-workspace.ts), on
 * a real folder.
 *
 * - Given a path inside the workspace, existing or not, relative or absolute, then nothing is said.
 * - Given a path that climbs out, an absolute one elsewhere, or one through a link that leads out,
 *   then the argument is named with the place it leads to; so is a link to a file not there yet.
 * - Given a workspace that is itself reached through a link, then its own files are inside.
 * - Given a command, then only its working directory is looked at; a URL read_file fetches is no
 *   path, and a tool this module does not know is left alone.
 * - Given a path that only begins like a URL, for a tool that fetches none, then it is read as the
 *   tool reads it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { outsideWorkspace } from "../src/runtime/outside-workspace.js";

let root: string;
let workspace: string;
let elsewhere: string;

beforeAll(() => {
  // The temp folder may itself sit behind a link (macOS): compared by where it really is.
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "outside-workspace-")));
  workspace = path.join(root, "ws");
  elsewhere = path.join(root, "elsewhere");
  fs.mkdirSync(path.join(workspace, "src"), { recursive: true });
  fs.mkdirSync(elsewhere);
  fs.writeFileSync(path.join(elsewhere, "there.txt"), "");
  const kind = process.platform === "win32" ? "junction" : "dir";
  fs.symlinkSync(elsewhere, path.join(workspace, "linked"), kind);
  fs.symlinkSync(workspace, path.join(root, "alias"), kind);
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const write = (file_path: string, from = workspace) =>
  outsideWorkspace("write_file", JSON.stringify({ file_path, content: "x" }), from);

describe("outsideWorkspace", () => {
  it("says nothing about a path inside", () => {
    for (const file of ["src/a.ts", "new/deep/b.ts", "src/../c.ts", "..c.ts", "."]) {
      expect(write(file), file).toEqual([]);
    }
    expect(write(path.join(workspace, "src", "a.ts"))).toEqual([]);
    expect(write("src/a.ts", path.join(root, "alias"))).toEqual([]);
    expect(write(path.join(workspace, "src", "a.ts"), path.join(root, "alias"))).toEqual([]);
  });

  it("names the place a path outside leads to, through links too", () => {
    const at = (file: string) => [{ argument: "file_path", path: file }];
    expect(write("../notes.md")).toEqual(at(path.join(root, "notes.md")));
    expect(write("../ws-2/a.md")).toEqual(at(path.join(root, "ws-2", "a.md")));
    expect(write(path.join(elsewhere, "there.txt"))).toEqual(at(path.join(elsewhere, "there.txt")));
    expect(write("linked/there.txt")).toEqual(at(path.join(elsewhere, "there.txt")));
    expect(write("linked/new/a.md")).toEqual(at(path.join(elsewhere, "new", "a.md")));
  });

  it.skipIf(process.platform === "win32")("follows a link to a file that is not there yet", () => {
    fs.symlinkSync("../elsewhere/later.txt", path.join(workspace, "later"));
    fs.symlinkSync("loop", path.join(workspace, "loop"));
    expect(write("later")).toEqual([
      { argument: "file_path", path: path.join(elsewhere, "later.txt") },
    ]);
    // A link to itself leads nowhere: it stays where it is.
    expect(write("loop")).toEqual([]);
  });

  it("reads what begins like a URL as a path where the tool fetches none", () => {
    const out = "https://../../out/x.txt";
    expect(write(out)).toEqual([{ argument: "file_path", path: path.join(root, "out", "x.txt") }]);
    expect(write("https://a/x.txt")).toEqual([]);
    const command = JSON.stringify({ cmd: "ls", workdir: "http://../.." });
    expect(outsideWorkspace("exec_command", command, workspace)).toEqual([
      { argument: "workdir", path: root },
    ]);
  });

  it("looks at a command's working directory, and at no URL or unknown tool", () => {
    const run = (args: unknown) =>
      outsideWorkspace("exec_command", JSON.stringify(args), workspace);
    expect(run({ cmd: "cat ../notes.md" })).toEqual([]);
    expect(run({ cmd: "ls", workdir: "src" })).toEqual([]);
    expect(run({ cmd: "ls", workdir: ".." })).toEqual([{ argument: "workdir", path: root }]);
    const read = '{"file_path":"https://example.com/a.png"}';
    expect(outsideWorkspace("read_file", read, workspace)).toEqual([]);
    expect(outsideWorkspace("mcp__files__write", '{"file_path":"/etc/x"}', workspace)).toEqual([]);
    expect(outsideWorkspace("write_file", '{"file_path":', workspace)).toEqual([]);
  });
});
