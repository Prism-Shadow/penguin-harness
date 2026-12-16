/**
 * The files a Session's Tasks changed, read from the Trace. The Trace here holds what the real
 * editing tools report for real files in a temporary Workspace.
 *
 * - Given a file that two Tasks edited, each Task lists its own change, and the Session has one
 *   entry: the diff of the file before the first edit and after the last.
 * - Given a line edited twice, the change is one removed and one added line.
 * - Given an edit that is undone, no file is listed.
 * - Given a file created and then edited, it is all added lines, in their last wording.
 * - Given an empty file created, it is listed as added, with no lines.
 * - Given something else changed the file between two edits, both edits are there.
 * - Given an overwrite too large for the tool to show, its line counts stand for it, and a later
 *   edit is still shown.
 * - Given a replacement in more places than the tool shows, every place counts.
 * - Given a subagent's edit, the Task that ran it lists it, once however often the Trace has it.
 * - A failed edit, one outside the Workspace, and one of a Task still running are not listed.
 * - A Task is named by what the user wrote, cut off when very long, and numbered by the turns of the
 *   conversation: one that edited nothing counts, one the harness started by itself does not.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildLineDiffHunks,
  createEditFileTool,
  createWriteFileTool,
  renderHunk,
  taskBegin,
  taskEnd,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { listTaskChanges, readChanges } from "../src/task-changes.js";

let workspace: string;
let records: AmspRecord[];

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), "penguin-task-changes-"));
  records = [];
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const at = (file: string) => path.join(workspace, file);
const numbered = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}\n`);

/** Puts a record in the Trace, a second after the one before it. */
function record(entry: AmspRecord, origin?: AmspRecord["origin"]): AmspRecord {
  const timestamp = new Date(Date.UTC(2026, 0, 1) + records.length * 1000).toISOString();
  const placed = { ...entry, timestamp, ...(origin === undefined ? {} : { origin }) };
  records.push(placed);
  return placed;
}

async function use(
  name: "edit_file" | "write_file",
  args: Record<string, unknown>,
  origin?: AmspRecord["origin"],
) {
  const definition = { name, description: "", permission: "rw" as const };
  const tool =
    name === "edit_file" ? createEditFileTool(definition) : createWriteFileTool(definition);
  const toolCallId = `call-${records.length}`;
  const run = tool.execute(args, { workspaceDir: workspace, toolCallId });
  let output = "";
  let step = await run.next();
  for (; !step.done; step = await run.next()) {
    output += (step.value.payload as { output?: string }).output ?? "";
  }
  const status = step.value?.status ?? "completed";
  return [
    record(toolCall({ name, arguments: JSON.stringify(args), toolCallId }), origin),
    record(toolCallOutput({ output, toolCallId, status }), origin),
  ];
}

const edit = (
  file_path: string,
  old_string: string,
  new_string: string,
  origin?: AmspRecord["origin"],
) => use("edit_file", { file_path, old_string, new_string }, origin);
const write = (file_path: string, content: string) => use("write_file", { file_path, content });

async function task(work: () => Promise<unknown>, prompt = "Do it") {
  const id = record(taskBegin()).timestamp;
  record(userText(prompt));
  await work();
  record(taskEnd());
  return id;
}

const list = () => listTaskChanges(records, workspace);
const read = (id?: string) => readChanges(records, workspace, id);

function diff(before: string, after: string): string {
  const result = buildLineDiffHunks(before, after);
  if (result.kind !== "hunks") throw new Error(result.kind);
  return result.hunks.map((hunk) => `${renderHunk(hunk)}\n`).join("");
}

describe("what the Tasks of a Session changed", () => {
  it("lists each Task's own change, and the Session's as one", async () => {
    const before = numbered(30).join("");
    await writeFile(at("a.txt"), before);
    const first = await task(() => edit("a.txt", "line 20\n", "line twenty\n"));
    const between = await readFile(at("a.txt"), "utf8");
    const second = await task(async () => {
      await edit("a.txt", "line 5\n", "line 5\nline 5a\nline 5b\n");
      await edit("a.txt", "line 21\n", "");
    });
    const after = await readFile(at("a.txt"), "utf8");

    expect(list()).toMatchObject([
      { id: first, files: [{ path: "a.txt", status: "modified", additions: 1, deletions: 1 }] },
      { id: second, files: [{ path: "a.txt", status: "modified", additions: 2, deletions: 1 }] },
    ]);
    expect(read(first)).toMatchObject([{ patch: diff(before, between) }]);
    expect(read(second)).toMatchObject([{ patch: diff(between, after) }]);
    expect(read()).toMatchObject([
      { path: "a.txt", additions: 3, deletions: 2, patch: diff(before, after) },
    ]);
  });

  it("counts a line edited twice once", async () => {
    await writeFile(at("a.txt"), "one\ntwo\nthree\n");
    await task(async () => {
      await edit("a.txt", "two", "2");
      await edit("a.txt", "2", "II");
    });
    expect(read()).toMatchObject([
      { additions: 1, deletions: 1, patch: "@@ -1,3 +1,3 @@\n one\n-two\n+II\n three\n" },
    ]);
  });

  it("leaves out a file that was put back", async () => {
    await writeFile(at("a.txt"), "one\ntwo\nthree\n");
    await task(async () => {
      await edit("a.txt", "two\n", "");
      await edit("a.txt", "one\n", "one\ntwo\n");
    });
    expect(list()).toEqual([]);
    expect(read()).toEqual([]);
  });

  it("shows a created file as it was left", async () => {
    await task(async () => {
      await write("new.txt", "one\ntwo\n");
      await edit("new.txt", "two", "2");
      await write("new.txt", "one\n2\n3\n");
    });
    expect(read()).toMatchObject([
      { status: "added", additions: 3, deletions: 0, patch: diff("", "one\n2\n3\n") },
    ]);
  });

  it("lists an empty file that was created", async () => {
    await task(() => write("empty.txt", ""));
    expect(read()).toEqual([
      { path: "empty.txt", status: "added", additions: 0, deletions: 0, patch: "" },
    ]);
  });

  it("keeps both edits when something else changed the file between them", async () => {
    await writeFile(at("a.txt"), "one\ntwo\nthree\n");
    await task(async () => {
      await edit("a.txt", "two", "2");
      await writeFile(at("a.txt"), "ONE\n2\nTHREE\n");
      await edit("a.txt", "2", "II");
    });
    expect(read()).toMatchObject([
      {
        patch:
          diff("one\ntwo\nthree\n", "one\n2\nthree\n") +
          diff("ONE\n2\n", "ONE\nII\n").replace("-1,2 +1,2", "-1,3 +1,3") +
          " THREE\n",
      },
    ]);
  });

  it("counts an overwrite that is too large to show", async () => {
    const lines = numbered(400);
    await writeFile(at("a.txt"), lines.join(""));
    await task(async () => {
      await write("a.txt", lines.map((line) => line.toUpperCase()).join(""));
      await edit("a.txt", "LINE 200\n", "line two hundred\n");
    });
    const [file] = read();
    expect(file).toMatchObject({ path: "a.txt", additions: 401, deletions: 401 });
    expect(file!.patch).toContain("+line two hundred\n");
  });

  it("counts every place of a replacement, the ones the tool does not show too", async () => {
    const block = (text: string) => `${text}\n${numbered(10).join("")}`;
    await writeFile(at("a.txt"), block("old").repeat(40));
    await task(() =>
      use("edit_file", {
        file_path: "a.txt",
        old_string: "old",
        new_string: "new\nnewer",
        replace_all: true,
      }),
    );
    expect(read()).toMatchObject([{ path: "a.txt", additions: 80, deletions: 40 }]);
  });

  it("lists a subagent's edit under the Task that ran it, once", async () => {
    await writeFile(at("a.txt"), "one\n");
    const child: AmspRecord["origin"] = ["child"];
    await task(async () => {
      record(taskBegin(), child);
      record(userText("Asked by the parent"), child);
      const edited = await edit("a.txt", "one", "1", child);
      record(taskEnd(), child);
      // The Trace repeats a subagent's records at every call that talked to it.
      records.push(...edited);
    }, "Ask a subagent");
    expect(list()).toMatchObject([
      { prompt: "Ask a subagent", files: [{ path: "a.txt", additions: 1, deletions: 1 }] },
    ]);
  });

  it("leaves out what changed no file of the Workspace, and the Task still running", async () => {
    await writeFile(at("a.txt"), "one\n");
    const outside = `${workspace}-outside.txt`;
    try {
      await task(async () => {
        await edit("a.txt", "missing", "1");
        await write(outside, "text\n");
      });
    } finally {
      await rm(outside, { force: true });
    }
    record(taskBegin());
    await edit("a.txt", "one", "1");
    expect(list()).toEqual([]);
    expect(read()).toEqual([]);
  });

  it("numbers a Task by its turn in the conversation", async () => {
    await writeFile(at("a.txt"), "1\n");
    await task(async () => {}, "Only a question");
    await task(() => edit("a.txt", "1", "2"));
    record(taskBegin());
    record(userText("A command finished", "harness"));
    await edit("a.txt", "2", "3");
    record(taskEnd());
    await task(() => edit("a.txt", "3", "4"));
    expect(list().map((t) => t.turn)).toEqual([2, 2, 3]);
  });

  it("names a Task by its prompt, cut off when very long", async () => {
    await task(() => write("a.txt", "a\n"), "  Fix the parser\nwith details");
    await task(() => write("b.txt", "b\n"), "x".repeat(600));
    expect(list().map((t) => t.prompt)).toEqual([
      "Fix the parser\nwith details",
      `${"x".repeat(500)}…`,
    ]);
  });
});
