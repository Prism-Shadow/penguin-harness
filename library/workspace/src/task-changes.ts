/**
 * The files each Task of a Session changed, read from the Trace: what its editing tools reported,
 * its subagents' included, so every change here is also a step in the conversation. A file that a
 * command changed is not among them.
 */
import path from "node:path";
import { buildLineDiffHunks } from "@prismshadow/penguin-core";
import type { AmspRecord, DiffHunk } from "@prismshadow/penguin-core";
import { FileEdits, parseHunks } from "./file-edits.js";
import type { TaskChanges, WorkspaceChange } from "./types.js";

interface Payload {
  type?: string;
  role?: string;
  sender?: string;
  text?: string;
  name?: string;
  arguments?: string;
  output?: string;
  status?: string;
  tool_call_id?: string;
}

interface Edit {
  path: string;
  created: boolean;
  hunks: DiffHunk[];
  /** Changed lines the tool counted but did not show: there were too many. */
  hidden: { additions: number; deletions: number } | null;
}

interface EditedTask {
  startedAt: string;
  endedAt: string;
  turn: number;
  prompt: string;
  edits: Edit[];
}

/** Enough to read what was asked on hover; a pasted document stays out of the answer. */
const PROMPT_LENGTH = 500;

function hiddenLines(output: string, before: unknown, after: unknown): Edit["hidden"] {
  const summary = /^\+(\d+)\/−(\d+) lines/.exec(output.slice(output.indexOf("\n") + 1));
  if (summary !== null) return { additions: Number(summary[1]), deletions: Number(summary[2]) };
  const more = /^…and (\d+) more replacement/m.exec(output);
  if (more === null) return null;
  const each = buildLineDiffHunks(String(before), String(after));
  const { plus, minus } = each.kind === "identical" ? { plus: 0, minus: 0 } : each;
  return { additions: plus * Number(more[1]), deletions: minus * Number(more[1]) };
}

/** What a finished editing call did; null when it changed no file of the Workspace. */
function readEdit(call: Payload, output: string, workspace: string): Edit | null {
  let args: Partial<Record<"file_path" | "content" | "old_string" | "new_string", unknown>>;
  try {
    args = JSON.parse(call.arguments ?? "") as typeof args;
  } catch {
    return null;
  }
  if (typeof args.file_path !== "string") return null;
  const file = path.relative(workspace, path.resolve(workspace, args.file_path));
  if (file === "" || file.startsWith("..") || path.isAbsolute(file)) return null;
  const shown = file.split(path.sep).join("/");
  if (output.startsWith("Created ")) {
    const diff = buildLineDiffHunks("", typeof args.content === "string" ? args.content : "");
    const hunks = diff.kind === "hunks" ? diff.hunks : [];
    return { path: shown, created: true, hunks, hidden: null };
  }
  const at = output.search(/^@@ /m);
  const hunks = at < 0 ? [] : parseHunks(output.slice(at));
  const hidden = hiddenLines(at < 0 ? output : output.slice(at), args.old_string, args.new_string);
  if (hunks.length === 0 && hidden === null) return null;
  return {
    path: shown,
    created: false,
    hunks,
    hidden,
  };
}

function editedTasks(records: readonly AmspRecord[], workspace: string): EditedTask[] {
  const tasks: EditedTask[] = [];
  let open: EditedTask | null = null;
  let turn = 0;
  let opened = false;
  const calls = new Map<string, Payload>();
  // A subagent's records are there once for every call that talked to it.
  const read = new Set<string>();
  for (const { timestamp, payload, origin } of records) {
    const p = payload as Payload;
    const own = origin === undefined || origin.length === 0;
    if (own && p.type === "task_begin") {
      open = { startedAt: timestamp, endedAt: timestamp, turn, prompt: "", edits: [] };
      opened = false;
    } else if (open === null) {
      continue;
    } else if (own && p.type === "task_end") {
      tasks.push({ ...open, endedAt: timestamp });
      open = null;
    } else if (own && (p.type === "image_url" || (p.type === "text" && p.role === "user"))) {
      if (p.sender === "harness") continue;
      if (!opened) {
        opened = true;
        open.turn = ++turn;
      }
      if (open.prompt !== "") continue;
      const text = (p.text ?? "").trim();
      open.prompt = text.length > PROMPT_LENGTH ? `${text.slice(0, PROMPT_LENGTH)}…` : text;
    } else if (p.type === "tool_call" && (p.name === "edit_file" || p.name === "write_file")) {
      calls.set([...(origin ?? []), p.tool_call_id].join("/"), p);
    } else if (p.type === "tool_call_output" && p.status === "completed") {
      const id = [...(origin ?? []), p.tool_call_id].join("/");
      const call = calls.get(id);
      if (call === undefined || read.has(`${timestamp} ${id}`)) continue;
      read.add(`${timestamp} ${id}`);
      const edit = readEdit(call, p.output ?? "", workspace);
      if (edit !== null) open.edits.push(edit);
    }
  }
  return tasks;
}

/** What `edits` come to, one entry per file, in the order the files were first edited. */
function combine(edits: readonly Edit[]): WorkspaceChange[] {
  const files = new Map<
    string,
    { added: boolean; parts: FileEdits[]; hidden: Edit["hidden"]; lost: boolean }
  >();
  for (const { path: file, created, hunks, hidden } of edits) {
    let entry = files.get(file);
    if (entry === undefined) {
      entry = { added: created, parts: [new FileEdits(created)], hidden: null, lost: false };
      files.set(file, entry);
    } else if (created) {
      // It was gone in between: what was done to it before went with it.
      entry.parts = [new FileEdits(true)];
      entry.hidden = null;
      entry.lost = false;
    }
    // Something else changed the file since, or an edit was not shown whole: from here on anew.
    if (entry.lost || !entry.parts.at(-1)!.apply(hunks)) {
      const part = new FileEdits(false);
      part.apply(hunks);
      entry.parts.push(part);
      entry.lost = false;
    }
    if (hidden !== null) {
      entry.lost = true;
      entry.hidden = {
        additions: (entry.hidden?.additions ?? 0) + hidden.additions,
        deletions: (entry.hidden?.deletions ?? 0) + hidden.deletions,
      };
    }
  }
  return [...files].flatMap(([file, { added, parts, hidden }]) => {
    const patch = parts.map((part) => part.patch()).join("");
    if (patch === "" && hidden === null && !added) return [];
    const count = (sign: string) =>
      patch.split("\n").filter((line) => line.startsWith(sign)).length;
    return [
      {
        path: file,
        status: added ? "added" : "modified",
        additions: count("+") + (hidden?.additions ?? 0),
        deletions: count("-") + (hidden?.deletions ?? 0),
        patch,
      },
    ];
  });
}

/** The Tasks that changed files, oldest first. */
export function listTaskChanges(records: readonly AmspRecord[], workspace: string): TaskChanges[] {
  return editedTasks(records, workspace)
    .map(({ startedAt, endedAt, turn, prompt, edits }) => ({
      id: startedAt,
      endedAt,
      turn,
      prompt,
      files: combine(edits).map(({ patch: _patch, ...file }) => file),
    }))
    .filter((task) => task.files.length > 0);
}

/** The changes with their hunks: one Task's, or without an id what all of them come to. */
export function readChanges(
  records: readonly AmspRecord[],
  workspace: string,
  id?: string,
): WorkspaceChange[] {
  return combine(
    editedTasks(records, workspace)
      .filter((task) => id === undefined || task.startedAt === id)
      .flatMap((task) => task.edits),
  );
}
