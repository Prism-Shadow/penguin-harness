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
 * - Given Windows' path rules, then a network share or a device, in any spelling, is named without
 *   a question to the disk, also behind a link, whose target is read and not followed; a workspace
 *   on a share, or behind a link to one, is looked at like any other.
 * - Given a disk that does not answer, then the path is told as one that could not be checked, the
 *   disk is asked nothing more for it, and only two such places are ever waited for.
 * - Given eight looks at once, then two run at a time: on a silent disk the others end unchecked
 *   without reaching it, and a late answer frees its place; on a healthy one all are checked.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { outsideWorkspace } from "../src/runtime/outside-workspace.js";
import type { Disk } from "../src/runtime/outside-workspace.js";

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
  it("says nothing about a path inside", async () => {
    for (const file of ["src/a.ts", "new/deep/b.ts", "src/../c.ts", "..c.ts", "."]) {
      expect(await write(file), file).toEqual([]);
    }
    expect(await write(path.join(workspace, "src", "a.ts"))).toEqual([]);
    expect(await write("src/a.ts", path.join(root, "alias"))).toEqual([]);
    expect(await write(path.join(workspace, "src", "a.ts"), path.join(root, "alias"))).toEqual([]);
  });

  it("names the place a path outside leads to, through links too", async () => {
    const at = (file: string) => [{ argument: "file_path", path: file }];
    expect(await write("../notes.md")).toEqual(at(path.join(root, "notes.md")));
    expect(await write("../ws-2/a.md")).toEqual(at(path.join(root, "ws-2", "a.md")));
    expect(await write(path.join(elsewhere, "there.txt"))).toEqual(
      at(path.join(elsewhere, "there.txt")),
    );
    expect(await write("linked/there.txt")).toEqual(at(path.join(elsewhere, "there.txt")));
    expect(await write("linked/new/a.md")).toEqual(at(path.join(elsewhere, "new", "a.md")));
  });

  it.skipIf(process.platform === "win32")(
    "follows a link to a file that is not there yet",
    async () => {
      fs.symlinkSync("../elsewhere/later.txt", path.join(workspace, "later"));
      fs.symlinkSync("loop", path.join(workspace, "loop"));
      expect(await write("later")).toEqual([
        { argument: "file_path", path: path.join(elsewhere, "later.txt") },
      ]);
      // A link to itself leads nowhere: it stays where it is.
      expect(await write("loop")).toEqual([]);
    },
  );

  it("reads what begins like a URL as a path where the tool fetches none", async () => {
    const out = "https://../../out/x.txt";
    expect(await write(out)).toEqual([
      { argument: "file_path", path: path.join(root, "out", "x.txt") },
    ]);
    expect(await write("https://a/x.txt")).toEqual([]);
    const command = JSON.stringify({ cmd: "ls", workdir: "http://../.." });
    expect(await outsideWorkspace("exec_command", command, workspace)).toEqual([
      { argument: "workdir", path: root },
    ]);
  });

  it("looks at a command's working directory, and at no URL or unknown tool", async () => {
    const run = (args: unknown) =>
      outsideWorkspace("exec_command", JSON.stringify(args), workspace);
    expect(await run({ cmd: "cat ../notes.md" })).toEqual([]);
    expect(await run({ cmd: "ls", workdir: "src" })).toEqual([]);
    expect(await run({ cmd: "ls", workdir: ".." })).toEqual([{ argument: "workdir", path: root }]);
    const read = '{"file_path":"https://example.com/a.png"}';
    expect(await outsideWorkspace("read_file", read, workspace)).toEqual([]);
    expect(
      await outsideWorkspace("mcp__files__write", '{"file_path":"/etc/x"}', workspace),
    ).toEqual([]);
    expect(await outsideWorkspace("write_file", '{"file_path":', workspace)).toEqual([]);
  });
});

describe("outsideWorkspace by Windows' rules", () => {
  const WS = "C:\\ws";
  const missing = () => Promise.reject(Object.assign(new Error("not there"), { code: "ENOENT" }));

  /** A Windows disk where every place exists and `links` are the links; `asked` is what was opened. */
  function windows(links: Record<string, string> = {}, real: (at: string) => string = (at) => at) {
    const asked: string[] = [];
    const disk: Disk = {
      realpath: (at) => (asked.push(at), Promise.resolve(real(at))),
      readlink: (at) => {
        if (at.startsWith("\\\\")) asked.push(at);
        const link = links[at];
        return link !== undefined
          ? Promise.resolve(link)
          : Promise.reject(Object.assign(new Error("no link"), { code: "EINVAL" }));
      },
    };
    const look = (file_path: string, workspace = WS) =>
      outsideWorkspace("write_file", JSON.stringify({ file_path, content: "x" }), workspace, {
        rules: path.win32,
        disk,
      });
    return { asked, look };
  }
  const at = (place: string) => [{ argument: "file_path", path: place }];

  it.each([
    ["\\\\host\\share\\x", "\\\\host\\share\\x"],
    ["//host/share/x", "\\\\host\\share\\x"],
    ["/\\host/share/x", "\\\\host\\share\\x"],
    ["\\\\?\\UNC\\host\\share\\x", "\\\\?\\UNC\\host\\share\\x"],
    ["\\\\?\\C:\\ws\\a", "\\\\?\\C:\\ws\\a"],
    ["\\\\.\\pipe\\x", "\\\\.\\pipe\\x"],
  ])("names %s without asking the disk", async (file, place) => {
    const { asked, look } = windows();
    expect(await look(file)).toEqual(at(place));
    expect(asked).toEqual([]);
  });

  it("names a share behind links inside the workspace without opening it", async () => {
    const { asked, look } = windows({
      "C:\\ws\\near": "..\\next",
      "C:\\next": "\\\\host\\share",
    });
    expect(await look("near\\deep\\x")).toEqual(at("\\\\host\\share\\deep\\x"));
    expect(asked).toEqual([]);
  });

  it("looks at every other path as before", async () => {
    const { look } = windows();
    expect(await look("src/a.ts")).toEqual([]);
    expect(await look("C:/WS/a.ts")).toEqual([]);
    expect(await look("..\\notes.md")).toEqual(at("C:\\notes.md"));
    expect(await look("D:\\a")).toEqual(at("D:\\a"));
  });

  it("knows a workspace on a share, or behind a link to one, for its own", async () => {
    const share = "\\\\srv\\home\\ws";
    const { look } = windows();
    expect(await look("src/a.ts", share)).toEqual([]);
    expect(await look(`${share}\\a.ts`, share)).toEqual([]);
    expect(await look("..\\b.ts", share)).toEqual(at("\\\\srv\\home\\b.ts"));
    const linked = windows({ [WS]: share }, (place) => place.replace(WS, share));
    expect(await linked.look("src/a.ts")).toEqual([]);
  });

  it("ends on a file that is not there yet", async () => {
    const disk: Disk = {
      realpath: (place) => (place.endsWith("new.ts") ? missing() : Promise.resolve(place)),
      readlink: missing,
    };
    const call = JSON.stringify({ file_path: "new.ts", content: "x" });
    const on = { rules: path.win32, disk };
    expect(await outsideWorkspace("write_file", call, WS, on)).toEqual([]);
  });
});

describe("a disk that does not answer", () => {
  it("is told as unchecked, is asked nothing more, and holds up no more than two looks", async () => {
    const asked: string[] = [];
    const answers: (() => void)[] = [];
    const disk: Disk = {
      realpath: (place) => {
        asked.push(place);
        return new Promise((_, reject) => answers.push(() => reject(new Error("gone"))));
      },
      readlink: () => Promise.reject(new Error("gone")),
    };
    const look = (name: string) =>
      outsideWorkspace("read_file", JSON.stringify({ file_path: name }), workspace, {
        disk,
        limitMs: 20,
      });
    const unchecked = (name: string) => [
      { argument: "file_path", path: path.join(workspace, name), unchecked: true },
    ];
    expect(await look("a")).toEqual(unchecked("a"));
    expect(asked).toHaveLength(1);
    expect(await look("a")).toEqual(unchecked("a"));
    expect(asked).toHaveLength(1);
    expect(await look("b")).toEqual(unchecked("b"));
    expect(await look("c")).toEqual(unchecked("c"));
    expect(asked).toHaveLength(2);

    // It answers after all: nothing more is asked for those, and new looks begin again.
    for (const answer of answers.splice(0)) answer();
    await vi.waitFor(async () => expect(await write("src/a.ts")).toEqual([]));
    expect(asked).toHaveLength(2);
  });

  /** Eight looks started together, each at a place of its own outside the workspace. */
  const eight = (disk: Disk, limitMs: number) =>
    Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        outsideWorkspace("read_file", JSON.stringify({ file_path: `/far/${i}` }), "/ws", {
          rules: path.posix,
          disk,
          limitMs,
        }),
      ),
    );
  const readlink = () => Promise.reject(new Error("no link"));

  it("is reached by two of eight looks started together, and an answer frees the place", async () => {
    const answers: (() => void)[] = [];
    const realpath = vi.fn(
      (place: string) => new Promise<string>((resolve) => answers.push(() => resolve(place))),
    );
    const found = await eight({ realpath, readlink }, 20);
    expect(found.flat().map((place) => place.unchecked)).toEqual(Array(8).fill(true));
    expect(realpath).toHaveBeenCalledTimes(2);

    // One of the two answers, late: that is room enough for a healthy place, and for all eight.
    answers[0]!();
    expect(await write("src/a.ts")).toEqual([]);
    const healthy = { realpath: (place: string) => Promise.resolve(place), readlink };
    const later = await eight(healthy, 1_000);
    expect(later.flat().filter((place) => place.unchecked)).toEqual([
      { argument: "file_path", path: "/far/1", unchecked: true },
    ]);
    answers[1]!();
  });

  it("is not what eight looks started together on a healthy disk take it for", async () => {
    let atOnce = 0;
    let most = 0;
    const realpath = async (place: string) => {
      most = Math.max(most, ++atOnce);
      await new Promise((resolve) => setTimeout(resolve, 5));
      atOnce--;
      return place;
    };
    const found = await eight({ realpath, readlink }, 1_000);
    expect(found).toEqual(
      Array.from({ length: 8 }, (_, i) => [{ argument: "file_path", path: `/far/${i}` }]),
    );
    expect(most).toBe(2);
  });
});
