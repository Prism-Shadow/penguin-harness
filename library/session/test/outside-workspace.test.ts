/**
 * Where the path of a waiting call leads (src/runtime/outside-workspace.ts), on a real folder.
 *
 * - A path inside the workspace is not mentioned, also when the workspace is reached through a link.
 * - One that climbs out, stands elsewhere or goes through a link that leads out is told with the
 *   place it leads to, also when that does not exist yet.
 * - Of a command only the working directory is looked at; no URL that is fetched, no unknown tool.
 * - By Windows' rules a network share or a device is named and never opened, also behind a link.
 * - A disk that does not answer: the path is told as unchecked, one look at a time waits for it,
 *   and once it answers new looks are made again.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { outsideWorkspace } from "../src/runtime/outside-workspace.js";

let root: string;
let workspace: string;

beforeAll(() => {
  // The temp folder may itself sit behind a link (macOS).
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "outside-workspace-")));
  workspace = path.join(root, "ws");
  fs.mkdirSync(path.join(workspace, "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "elsewhere"));
  const kind = process.platform === "win32" ? "junction" : "dir";
  fs.symlinkSync(path.join(root, "elsewhere"), path.join(workspace, "linked"), kind);
  fs.symlinkSync(path.join(root, "not-there"), path.join(workspace, "dangling"), kind);
  fs.symlinkSync(path.join(workspace, "loop"), path.join(workspace, "loop"), kind);
  fs.symlinkSync(workspace, path.join(root, "alias"), kind);
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const write = async (file_path: string, from = workspace, on = {}) =>
  outsideWorkspace("write_file", JSON.stringify({ file_path, content: "x" }), from, on);

it("does not mention a path inside", async () => {
  const alias = path.join(root, "alias");
  const inside = ["src/a.ts", "new/deep/b.ts", "src/../c.ts", "..c.ts", ".", "loop", "https://a/x"];
  for (const file of [...inside, path.join(workspace, "a.ts")]) {
    expect(await write(file), file).toBeUndefined();
    expect(await write(file, alias), file).toBeUndefined();
  }
});

it.each([
  ["../notes.md", "notes.md"],
  ["../ws-2/a.md", "ws-2/a.md"],
  ["linked/new/a.md", "elsewhere/new/a.md"],
  ["dangling", "not-there"],
  ["https://../../out/x.txt", "out/x.txt"],
])("tells where %s leads", async (file, leads) => {
  expect(await write(file)).toEqual({ path: path.join(root, leads) });
  expect(await write(path.resolve(workspace, file))).toEqual({ path: path.join(root, leads) });
});

it("looks at a command's working directory, and at no URL or unknown tool", async () => {
  const look = (tool: string, args: object) =>
    outsideWorkspace(tool, JSON.stringify(args), workspace);
  expect(await look("exec_command", { cmd: "ls", workdir: ".." })).toEqual({ path: root });
  expect(await look("exec_command", { cmd: "cat ../notes.md", workdir: "src" })).toBeUndefined();
  expect(await look("read_file", { file_path: "https://example.com/a.png" })).toBeUndefined();
  expect(await look("mcp__files__write", { file_path: "/etc/x" })).toBeUndefined();
});

it("names a Windows share or device without opening it", async () => {
  const opened: string[] = [];
  const links: Record<string, string> = {
    "C:\\ws\\near": "..\\next",
    "C:\\next": "\\\\host\\share",
    "C:\\alias": "\\\\srv\\home\\ws",
  };
  const linkAt = async (at: string): Promise<string> => {
    if (at.startsWith("\\\\") && !at.startsWith("\\\\srv")) opened.push(at);
    if (links[at] === undefined) throw new Error("no link");
    return links[at];
  };
  const look = (file: string, from = "C:\\ws") => write(file, from, { rules: path.win32, linkAt });
  for (const [file, leads] of [
    ["\\\\host\\share\\x", "\\\\host\\share\\x"],
    ["//host/share/x", "\\\\host\\share\\x"],
    ["\\\\?\\UNC\\host\\share\\x", "\\\\?\\UNC\\host\\share\\x"],
    ["\\\\.\\pipe\\x", "\\\\.\\pipe\\x"],
    ["near\\deep\\x", "\\\\host\\share\\deep\\x"],
    ["..\\notes.md", "C:\\notes.md"],
    ["D:\\a", "D:\\a"],
  ] as const) {
    expect(await look(file), file).toEqual({ path: leads });
  }
  expect(await look("C:/WS/a.ts")).toBeUndefined();
  expect(await look("a.ts", "\\\\srv\\home\\ws")).toBeUndefined();
  expect(await look("a.ts", "C:\\alias")).toBeUndefined();
  expect(await look("..\\b.ts", "\\\\srv\\home\\ws")).toEqual({ path: "\\\\srv\\home\\b.ts" });
  expect(opened).toEqual([]);
});

it("waits a moment for a disk that does not answer, one look at a time", async () => {
  let answer = (): void => {};
  const linkAt = vi.fn(
    () => new Promise<string>((_, reject) => (answer = () => reject(new Error("gone")))),
  );
  const looks = ["a", "b", "c"].map((file) => write(file, "/ws", { linkAt, limitMs: 20 }));
  expect((await Promise.all(looks)).map((found) => found?.unchecked)).toEqual([true, true, true]);
  expect(linkAt).toHaveBeenCalledTimes(1);
  answer();
  expect(await write("src/a.ts")).toBeUndefined();
  expect(linkAt).toHaveBeenCalledTimes(1);
});
