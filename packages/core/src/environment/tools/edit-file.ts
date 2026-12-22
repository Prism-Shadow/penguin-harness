/**
 * edit_file — exact-string file editing tool, a builtin tool implementation (BuiltinTool).
 *
 * Replaces `old_string` with `new_string` in an existing file. `old_string` must match the
 * file content exactly (including whitespace/indentation) and, unless `replace_all` is set,
 * occur exactly once — zero or multiple occurrences fail with an explanation telling the
 * model to fix the match or widen the context. On success the output confirms the
 * replacement count and shows a git-style unified diff of the changed regions (one hunk
 * per replacement site, nearby sites merged; capped for replace_all storms), so both the
 * model and the user can verify exactly what changed without re-reading the file. The
 * write is atomic (temp file + rename, preserving the original permission bits), so a
 * crash mid-write cannot leave the file half-edited; a symlinked path is followed to the
 * file it names, the same way the read that produced the diff was. Relative paths resolve
 * against the Workspace; absolute paths are allowed (tools run with the user's full
 * permissions, same as the shell tool). Read-modify-write on one file is serialized against
 * write_file and against other edit_file calls in this process (see internal/file-lock.ts),
 * so two concurrent edits of one file are applied one after the other.
 *
 * Division of responsibility with Environment (see environment.ts): non-streaming — yields
 * one final text delta; failures are explanatory text finalized as `failed`; anything
 * unexpected that still throws is caught by Environment and likewise finalized as failed.
 * If interrupted, only reports `aborted` — the interruption note is appended by
 * Environment.
 * Docs: /docs/tools § "File tools".
 */
import path from "node:path";
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { ToolDefinitionConfig } from "../../interfaces/index.js";
import { pathAccess } from "../execution/call-order.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import { fileLockKey, withFileLock } from "../../internal/file-lock.js";
import { onFileThread } from "./file-threads.js";
import { describeFsError, errorCode, localFsPort } from "./fs-port.js";
import type { FsPort } from "./fs-port.js";
import { buildReplacementHunks, renderHunk } from "./diff.js";
import { missingPathHint } from "./path-hint.js";
import { describeArgumentError } from "./tool-arguments.js";

/** Tool name constant (used only within this tool module, never exposed to Environment). */
export const EDIT_FILE_NAME = "edit_file";

/** Max diff hunks shown in the result (replace_all over a large file stays readable). */
const MAX_DIFF_HUNKS = 5;

/** Output-budget headroom reserved for the trailing "…and N more replacements" note. */
const NOTE_RESERVE = 120;

/** How often an edit starts over because the file was saved while it was being edited. */
const MAX_ATTEMPTS = 5;

/** Fallback output budget when the definition carries no maxOutputLength (mirrors the default config entry). */
const DEFAULT_OUTPUT_BUDGET = 16000;

/** Counts non-overlapping occurrences of `needle` in `haystack` (needle is non-empty here). */
function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

/** What the locked section leaves for the generator to report once the file's lock is released. */
type EditOutcome =
  | { kind: "fatal"; text: string }
  | { kind: "aborted" }
  | { kind: "ok"; content: string; replaced: number };

/**
 * The locked half of one edit: stat, read, match `old_string`, write the result back
 * atomically. It returns an outcome instead of yielding because it runs while the file's
 * mutex is held — the deltas go out afterwards, rendered from `content`, the bytes as this
 * call found them (which, queued behind another edit of the same file, already include it).
 * `changed`: somebody else saved the file after it was read, and nothing was written.
 */
async function applyEdit(params: {
  resolved: string;
  filePath: string;
  oldString: string;
  newString: string;
  replaceAll: boolean;
  /** The file system to work through (see fs-port.ts), and whether it is the sandboxed helper. */
  fs: FsPort;
  sandboxed: boolean;
  /** Write only over the version that was read. */
  onlyUnchanged: boolean;
  signal?: AbortSignal;
}): Promise<EditOutcome | { kind: "changed" }> {
  const { resolved, filePath, oldString, newString, replaceAll, fs, sandboxed, signal } = params;
  let content: string;
  let fileMode: number | undefined;
  let version: string;
  try {
    const st = await fs.stat(resolved);
    if (st.isDirectory) {
      return { kind: "fatal", text: `Cannot edit "${filePath}": it is a directory.` };
    }
    fileMode = st.mode & 0o777;
    version = st.version;
    content = (await fs.readFile(resolved)).toString("utf8");
  } catch (err) {
    if (signal?.aborted) return { kind: "aborted" };
    const code = errorCode(err);
    // ENOTDIR is the same mistake seen one segment later (a file used as a directory),
    // so it gets the same diagnosis instead of a raw errno message.
    if (code === "ENOENT" || code === "ENOTDIR") {
      const hint = await missingPathHint(resolved, fs);
      return {
        kind: "fatal",
        text: `File not found: "${filePath}". edit_file only edits existing files — check the path (absolute paths are supported), or use write_file to create it.${hint}`,
      };
    }
    return {
      kind: "fatal",
      text: `Failed to read "${filePath}": ${describeFsError(err, sandboxed)}`,
    };
  }
  if (signal?.aborted) return { kind: "aborted" };

  const occurrences = countOccurrences(content, oldString);
  if (occurrences === 0) {
    // A CRLF file is the classic silent mismatch: text copied from read_file's display
    // has bare \n while the file has \r\n — say so explicitly.
    const crlfHint = content.includes("\r\n")
      ? " Note: the file uses CRLF (\\r\\n) line endings — a multi-line old_string must include the \\r characters."
      : "";
    return {
      kind: "fatal",
      text: `old_string not found in "${filePath}". Make sure it matches the file content exactly, including whitespace and indentation.${crlfHint}`,
    };
  }
  if (occurrences > 1 && !replaceAll) {
    return {
      kind: "fatal",
      text: `old_string occurs ${occurrences} times in "${filePath}". Add surrounding context to make it unique, or set replace_all to true to replace every occurrence.`,
    };
  }

  const replaceStart = content.indexOf(oldString);
  const newContent = replaceAll
    ? content.split(oldString).join(newString)
    : content.slice(0, replaceStart) + newString + content.slice(replaceStart + oldString.length);
  try {
    await fs.writeFileAtomic(resolved, Buffer.from(newContent, "utf8"), {
      ...(fileMode !== undefined ? { mode: fileMode } : {}),
      followSymlinks: true,
      ...(params.onlyUnchanged ? { ifVersion: version } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (signal?.aborted) return { kind: "aborted" };
    if (errorCode(err) === "ECHANGED") return { kind: "changed" };
    return {
      kind: "fatal",
      text: `Failed to write "${filePath}": ${describeFsError(err, sandboxed)}`,
    };
  }

  return { kind: "ok", content, replaced: replaceAll ? occurrences : 1 };
}

/**
 * edit_file builtin tool: reads the file, validates the uniqueness of `old_string`,
 * writes the replaced content back atomically, and reports a unified diff of the change.
 * `definition` is overridden by Environment at construction time with the same-named entry
 * from ToolConfig (description/arguments/permissions/limits).
 */
export function createEditFileTool(definition: ToolDefinitionConfig): BuiltinTool {
  return {
    name: definition.name,
    definition,
    fileAccess: (args, workspaceDir) => pathAccess("writes", args, workspaceDir),
    async *execute(
      args: Record<string, unknown>,
      ctx: ToolExecutionContext,
    ): AsyncGenerator<AmspRecord, ToolResult | void> {
      const { toolCallId, signal } = ctx;
      const delta = (output: string): AmspRecord =>
        partialToolCallOutput({ eventType: "delta", output, toolCallId });

      const filePath = args["file_path"];
      if (typeof filePath !== "string" || filePath.length === 0) {
        yield delta(
          describeArgumentError(definition, args, { argument: "file_path", kind: "missing" }),
        );
        return { status: "fatal" };
      }
      const oldString = args["old_string"];
      if (typeof oldString !== "string") {
        yield delta(
          describeArgumentError(definition, args, { argument: "old_string", kind: "missing" }),
        );
        return { status: "fatal" };
      }
      if (oldString.length === 0) {
        yield delta(
          describeArgumentError(
            definition,
            args,
            { argument: "old_string", kind: "missing" },
            {
              hint: `${definition.name} replaces existing text; to create a file or rewrite it wholesale, use write_file.`,
            },
          ),
        );
        return { status: "fatal" };
      }
      const newString = args["new_string"];
      if (typeof newString !== "string") {
        yield delta(
          describeArgumentError(definition, args, { argument: "new_string", kind: "missing" }),
        );
        return { status: "fatal" };
      }
      if (oldString === newString) {
        yield delta(
          "old_string and new_string are identical — nothing to change. Make new_string the desired replacement text.",
        );
        return { status: "fatal" };
      }
      const replaceAll = args["replace_all"] === true;

      const resolved = path.resolve(ctx.workspaceDir, filePath);
      // Every file-system effect goes through the Session's port: its sandboxed helper
      // when the Session is confined, this process otherwise (see fs-port.ts).
      const fs = ctx.fs ?? localFsPort;
      const { sandboxed } = fs;
      // One file, one writer at a time: the read and the write that follows it are a single
      // critical section, so a concurrent edit lands entirely before or entirely after this
      // one instead of being overwritten by it.
      const key = await onFileThread(() => fileLockKey(resolved));
      const outcome = await withFileLock(
        key,
        async () => {
          // The lock holds back the file tools only. A running program or an editor can still
          // save the file between this edit's read and its write; the edit then starts over
          // from what was saved. For a file saved without a pause, the last attempt no longer asks.
          for (let attempt = 1; ; attempt += 1) {
            const outcome = await applyEdit({
              resolved,
              filePath,
              oldString,
              newString,
              replaceAll,
              fs,
              sandboxed,
              onlyUnchanged: attempt < MAX_ATTEMPTS,
              signal,
            });
            if (outcome.kind !== "changed") return outcome;
          }
        },
        signal,
      ).catch((err: unknown): EditOutcome => {
        // Interrupted while queued behind another writer on the same file — the same
        // `aborted` the read and the write report, reached one step earlier.
        if (signal?.aborted || (err as { name?: string } | null)?.name === "AbortError") {
          return { kind: "aborted" };
        }
        throw err;
      });
      if (outcome.kind === "aborted") return { status: "aborted" };
      if (outcome.kind === "fatal") {
        yield delta(outcome.text);
        return { status: "fatal" };
      }
      const { content, replaced } = outcome;

      // Git-style unified diff of the changed regions, self-budgeted below the tool's
      // output cap so the leading summary line (and the elision note) always survive
      // Environment's front-keep truncation.
      const { hunks } = buildReplacementHunks(
        content,
        oldString,
        newString,
        replaceAll,
        MAX_DIFF_HUNKS,
      );
      const budget =
        definition.maxOutputLength !== undefined && definition.maxOutputLength > 0
          ? definition.maxOutputLength
          : DEFAULT_OUTPUT_BUDGET;
      const out: string[] = [
        `Replaced ${replaced} occurrence${replaced === 1 ? "" : "s"} in "${filePath}".`,
      ];
      let used = out[0]!.length;
      let shownSites = 0;
      for (const { hunk, sites } of hunks) {
        const rendered = renderHunk(hunk);
        if (used + 1 + rendered.length > budget - NOTE_RESERVE) break;
        out.push(rendered);
        used += 1 + rendered.length;
        shownSites += sites;
      }
      const omitted = replaced - shownSites;
      if (omitted > 0) {
        out.push(`…and ${omitted} more replacement${omitted === 1 ? "" : "s"}`);
      }
      yield delta(out.join("\n"));
      return;
    },
  };
}
