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
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import { fileLockKey, withFileLock } from "../../internal/file-lock.js";
import { describeFsError, errorCode, localFsPort } from "./fs-port.js";
import type { FsPort } from "./fs-port.js";
import { buildReplacementHunks, renderHunk } from "./diff.js";
import { missingPathHint } from "./path-hint.js";
import { describeArgumentError } from "./tool-arguments.js";
import { EDIT_FILE_OUTPUT_SCHEMA } from "../../codemode/catalog.js";

/** Tool name constant (used only within this tool module, never exposed to Environment). */
export const EDIT_FILE_NAME = "edit_file";

/** Max diff hunks shown in the result (replace_all over a large file stays readable). */
const MAX_DIFF_HUNKS = 5;

/** Output-budget headroom reserved for the trailing "…and N more replacements" note. */
const NOTE_RESERVE = 120;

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

/** Computes an edit against a supplied snapshot. Used by direct edits and CodeMode previews. */
export function replaceFileText(
  content: string,
  filePath: string,
  oldString: string,
  newString: string,
  replaceAll: boolean,
  maxBytes = Number.POSITIVE_INFINITY,
): { kind: "fatal"; text: string } | { kind: "ok"; next: string; replaced: number } {
  const occurrences = countOccurrences(content, oldString);
  if (occurrences === 0) {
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
  const replaced = replaceAll ? occurrences : 1;
  if (
    Number.isFinite(maxBytes) &&
    Buffer.byteLength(content) +
      replaced * (Buffer.byteLength(newString) - Buffer.byteLength(oldString)) >
      maxBytes
  ) {
    return { kind: "fatal", text: `The edited file exceeds the ${maxBytes}-byte preview limit.` };
  }
  const start = content.indexOf(oldString);
  return {
    kind: "ok",
    next: replaceAll
      ? content.split(oldString).join(newString)
      : content.slice(0, start) + newString + content.slice(start + oldString.length),
    replaced,
  };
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
  signal?: AbortSignal;
}): Promise<EditOutcome> {
  const { resolved, filePath, oldString, newString, replaceAll, fs, sandboxed, signal } = params;
  let content: string;
  let fileMode: number | undefined;
  try {
    const st = await fs.stat(resolved);
    if (st.isDirectory) {
      return { kind: "fatal", text: `Cannot edit "${filePath}": it is a directory.` };
    }
    fileMode = st.mode & 0o777;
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

  const replacement = replaceFileText(content, filePath, oldString, newString, replaceAll);
  if (replacement.kind === "fatal") return replacement;
  try {
    await fs.writeFileAtomic(resolved, Buffer.from(replacement.next, "utf8"), {
      ...(fileMode !== undefined ? { mode: fileMode } : {}),
      followSymlinks: true,
    });
  } catch (err) {
    if (signal?.aborted) return { kind: "aborted" };
    return {
      kind: "fatal",
      text: `Failed to write "${filePath}": ${describeFsError(err, sandboxed)}`,
    };
  }

  return { kind: "ok", content, replaced: replacement.replaced };
}

/**
 * edit_file builtin tool: reads the file, validates the uniqueness of `old_string`,
 * writes the replaced content back atomically, and reports a unified diff of the change.
 * `definition` is overridden by Environment at construction time with the same-named entry
 * from ToolConfig (description/arguments/permissions/limits).
 */
export function createEditFileTool(definition: ToolDefinitionConfig): BuiltinTool {
  const enrichedDefinition: ToolDefinitionConfig = {
    ...definition,
    outputSchema: definition.outputSchema ?? EDIT_FILE_OUTPUT_SCHEMA,
    sequential: definition.sequential ?? true,
  };
  return {
    name: enrichedDefinition.name,
    definition: enrichedDefinition,
    async *execute(
      args: Record<string, unknown>,
      ctx: ToolExecutionContext,
    ): AsyncGenerator<AmspRecord, ToolResult | void> {
      const { toolCallId, signal } = ctx;
      const delta = (output: string): AmspRecord =>
        partialToolCallOutput({ eventType: "delta", output, toolCallId });

      const filePath = args["file_path"];
      if (typeof filePath !== "string" || filePath.length === 0) {
        const message = describeArgumentError(definition, args, {
          argument: "file_path",
          kind: "missing",
        });
        yield delta(message);
        return { status: "fatal", error: { code: "invalid_arguments", message } };
      }
      const oldString = args["old_string"];
      if (typeof oldString !== "string") {
        const message = describeArgumentError(definition, args, {
          argument: "old_string",
          kind: "missing",
        });
        yield delta(message);
        return { status: "fatal", error: { code: "invalid_arguments", message } };
      }
      if (oldString.length === 0) {
        const message = describeArgumentError(
          definition,
          args,
          { argument: "old_string", kind: "missing" },
          {
            hint: `${definition.name} replaces existing text; to create a file or rewrite it wholesale, use write_file.`,
          },
        );
        yield delta(message);
        return { status: "fatal", error: { code: "invalid_arguments", message } };
      }
      const newString = args["new_string"];
      if (typeof newString !== "string") {
        const message = describeArgumentError(definition, args, {
          argument: "new_string",
          kind: "missing",
        });
        yield delta(message);
        return { status: "fatal", error: { code: "invalid_arguments", message } };
      }
      if (oldString === newString) {
        const message =
          "old_string and new_string are identical — nothing to change. Make new_string the desired replacement text.";
        yield delta(message);
        return { status: "fatal", error: { code: "identical_strings", message } };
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
      const key = await fileLockKey(resolved);
      const outcome = await withFileLock(
        key,
        () =>
          applyEdit({
            resolved,
            filePath,
            oldString,
            newString,
            replaceAll,
            fs,
            sandboxed,
            signal,
          }),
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
        return { status: "fatal", error: { code: "edit_failed", message: outcome.text } };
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
      const diffParts: string[] = [];
      let used = out[0]!.length;
      let shownSites = 0;
      for (const { hunk, sites } of hunks) {
        const rendered = renderHunk(hunk);
        if (used + 1 + rendered.length > budget - NOTE_RESERVE) break;
        out.push(rendered);
        diffParts.push(rendered);
        used += 1 + rendered.length;
        shownSites += sites;
      }
      const omitted = replaced - shownSites;
      if (omitted > 0) {
        out.push(`…and ${omitted} more replacement${omitted === 1 ? "" : "s"}`);
      }
      const diffText = diffParts.join("\n");
      yield delta(out.join("\n"));
      return {
        structured: {
          file_path: filePath,
          replaced,
          ...(diffText.length > 0 ? { diff: diffText } : {}),
          ...(omitted > 0 ? { omitted_replacements: omitted } : {}),
        },
      };
    },
  };
}
