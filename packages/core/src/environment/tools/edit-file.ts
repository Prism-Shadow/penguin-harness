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
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { ToolDefinitionConfig } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import { fileLockKey, normalizeLockBucket, withFileLock } from "../../internal/file-lock.js";
import { describeFsError, errorCode, localFsPort } from "./fs-port.js";
import type { ToolFs } from "./fs-port.js";
import { buildReplacementHunks, renderHunk } from "./diff.js";
import { missingPathHint } from "./path-hint.js";
import {
  COMPACTION_SCRATCHPAD_REFUSAL,
  ensureVerifiedAncestorIdentity,
  errorDiagnosticTarget,
  isAbortError,
  isCheckedPathInsideRoot,
  lexicalSecretStoreHit,
  matchesAuthorizedParent,
  resolveCheckedPath,
  resolveDiagnosticPath,
  resolveInitialLockTarget,
  secretStoreRefusal,
  verifyWriteParentRealPath,
  withPinnedParentAnchor,
  type CheckedPathOutcome,
} from "./secret-store.js";
import { describeArgumentError } from "./tool-arguments.js";

/** Tool name constant (used only within this tool module, never exposed to Environment). */
export const EDIT_FILE_NAME = "edit_file";

/** Max diff hunks shown in the result (replace_all over a large file stays readable). */
const MAX_DIFF_HUNKS = 5;

/** Output-budget headroom reserved for the trailing "…and N more replacements" note. */
const NOTE_RESERVE = 120;

/** Fallback output budget when the definition carries no maxOutputLength (mirrors the default config entry). */
const DEFAULT_OUTPUT_BUDGET = 16000;

/** Max lock-key re-acquisitions if an external process retargets a symlink while queued. */
const MAX_RELOCK_ATTEMPTS = 3;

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
  | { kind: "relock"; nextKey: string }
  | { kind: "ok"; content: string; replaced: number };

type AuthorizedEditOutcome =
  | { kind: "fatal"; text: string }
  | { kind: "relock"; nextKey: string }
  | { kind: "checked"; checked: Extract<CheckedPathOutcome, { kind: "ok" }> };

interface PinnedParentAnchor {
  current: Extract<CheckedPathOutcome, { kind: "ok" }> | null;
}

async function resolveAndAuthorizeEdit(params: {
  workspaceDir: string;
  filePath: string;
  heldLockKey: string;
  pinnedParentAnchor: PinnedParentAnchor;
  writableRoot?: string;
  protectedPaths?: readonly string[];
  fs: ToolFs;
  signal?: AbortSignal;
}): Promise<AuthorizedEditOutcome> {
  const {
    workspaceDir,
    filePath,
    heldLockKey,
    pinnedParentAnchor,
    writableRoot,
    protectedPaths,
    fs,
    signal,
  } = params;
  const res = await resolveCheckedPath(workspaceDir, filePath, fs, signal, protectedPaths);
  if (res.kind === "secret") {
    return { kind: "fatal", text: secretStoreRefusal("edit", filePath, res.store) };
  }
  if (
    writableRoot !== undefined &&
    !(await isCheckedPathInsideRoot(res, writableRoot, fs, signal))
  ) {
    return { kind: "fatal", text: COMPACTION_SCRATCHPAD_REFUSAL };
  }
  if (
    pinnedParentAnchor.current !== null &&
    !(await matchesAuthorizedParent(res, pinnedParentAnchor.current, fs, signal))
  ) {
    throw Object.assign(new Error(`Too many levels of symbolic links: "${res.targetPath}"`), {
      code: "ELOOP",
    });
  }
  const liveKey = normalizeLockBucket(
    await fileLockKey(res.targetPath, (target) => fs.realpath(target, signal)),
  );
  if (liveKey !== heldLockKey) return { kind: "relock", nextKey: liveKey };
  const anchoredRes = await ensureVerifiedAncestorIdentity(res, fs, signal);
  pinnedParentAnchor.current ??= anchoredRes;
  const effectiveChecked = withPinnedParentAnchor(anchoredRes, pinnedParentAnchor.current);
  return { kind: "checked", checked: effectiveChecked };
}

async function applyEdit(params: {
  workspaceDir: string;
  diagnosticPath: string;
  filePath: string;
  oldString: string;
  newString: string;
  replaceAll: boolean;
  heldLockKey: string;
  pinnedParentAnchor: PinnedParentAnchor;
  writableRoot?: string;
  protectedPaths?: readonly string[];
  fs: ToolFs;
  sandboxed: boolean;
  signal?: AbortSignal;
}): Promise<EditOutcome> {
  const {
    workspaceDir,
    filePath,
    oldString,
    newString,
    replaceAll,
    heldLockKey,
    pinnedParentAnchor,
    writableRoot,
    protectedPaths,
    fs,
    sandboxed,
    signal,
  } = params;
  let diagnosticPath = params.diagnosticPath;
  let checked: Extract<CheckedPathOutcome, { kind: "ok" }>;
  let content: string;
  let fileMode: number | undefined;
  try {
    const auth = await resolveAndAuthorizeEdit({
      workspaceDir,
      filePath,
      heldLockKey,
      pinnedParentAnchor,
      ...(writableRoot !== undefined ? { writableRoot } : {}),
      ...(protectedPaths ? { protectedPaths } : {}),
      fs,
      ...(signal ? { signal } : {}),
    });
    if (auth.kind !== "checked") return auth;
    checked = auth.checked;
    diagnosticPath = checked.diagnosticPath;

    let st = await fs.stat(checked.targetPath, {
      noFollow: true,
      ...(checked.existingRealPath !== null ? { expectedRealPath: checked.existingRealPath } : {}),
      ...(checked.existingIdentity !== null ? { expectedIdentity: checked.existingIdentity } : {}),
      ...(checked.forbiddenIdentities.length > 0
        ? { forbiddenIdentities: checked.forbiddenIdentities }
        : {}),
      ...(signal ? { signal } : {}),
    });
    if (checked.existingRealPath === null) {
      // A file appeared between initial resolution and `stat`: require that its parent directory
      // kept both the pathname and `(dev, ino)` authorized by `pinnedParentAnchor`, surviving
      // across both this revalidation and any subsequent lock retry.
      const anchor = pinnedParentAnchor.current ?? checked;
      pinnedParentAnchor.current = anchor;
      const rechecked = await resolveCheckedPath(
        workspaceDir,
        filePath,
        fs,
        signal,
        protectedPaths,
      );
      if (rechecked.kind === "secret") {
        return { kind: "fatal", text: secretStoreRefusal("edit", filePath, rechecked.store) };
      }
      diagnosticPath = rechecked.diagnosticPath;
      if (
        writableRoot !== undefined &&
        !(await isCheckedPathInsideRoot(rechecked, writableRoot, fs, signal))
      ) {
        return { kind: "fatal", text: COMPACTION_SCRATCHPAD_REFUSAL };
      }
      const recheckedRealPath = rechecked.existingRealPath;
      if (
        recheckedRealPath === null ||
        !(await matchesAuthorizedParent(rechecked, anchor, fs, signal))
      ) {
        throw Object.assign(
          new Error(`Too many levels of symbolic links: "${rechecked.targetPath}"`),
          { code: "ELOOP" },
        );
      }
      const liveKey = normalizeLockBucket(
        await fileLockKey(rechecked.targetPath, (target) => fs.realpath(target, signal)),
      );
      if (liveKey !== heldLockKey) return { kind: "relock", nextKey: liveKey };
      checked = withPinnedParentAnchor(rechecked, anchor);
      st = await fs.stat(checked.targetPath, {
        noFollow: true,
        expectedRealPath: recheckedRealPath,
        ...(checked.existingIdentity !== null
          ? { expectedIdentity: checked.existingIdentity }
          : {}),
        ...(checked.forbiddenIdentities.length > 0
          ? { forbiddenIdentities: checked.forbiddenIdentities }
          : {}),
        ...(signal ? { signal } : {}),
      });
    }
    if (st.isDirectory) {
      return { kind: "fatal", text: `Cannot edit "${filePath}": it is a directory.` };
    }
    fileMode = st.mode & 0o777;
    content = (
      await fs.readFile(checked.targetPath, {
        noFollow: true,
        ...(checked.existingRealPath !== null
          ? { expectedRealPath: checked.existingRealPath }
          : {}),
        ...(checked.existingIdentity !== null
          ? { expectedIdentity: checked.existingIdentity }
          : {}),
        ...(checked.forbiddenIdentities.length > 0
          ? { forbiddenIdentities: checked.forbiddenIdentities }
          : {}),
        ...(signal ? { signal } : {}),
      })
    ).toString("utf8");
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) return { kind: "aborted" };
    const code = errorCode(err);
    if (code === "ENOENT" || code === "ENOTDIR") {
      const hint = await missingPathHint(errorDiagnosticTarget(err) ?? diagnosticPath, fs);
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
    if (checked.verifiedAncestorRealPath === null) {
      throw Object.assign(new Error(`Too many levels of symbolic links: "${checked.targetPath}"`), {
        code: "ELOOP",
      });
    }
    const verifiedParent = await verifyWriteParentRealPath(checked, fs, signal);
    await fs.writeFileAtomic(checked.targetPath, Buffer.from(newContent, "utf8"), {
      ...(fileMode !== undefined ? { mode: fileMode } : {}),
      followSymlinks: false,
      expectedParentRealPath: verifiedParent.expectedParentRealPath,
      verifiedAncestorRealPath: verifiedParent.verifiedAncestorRealPath,
      ...(verifiedParent.verifiedAncestorIdentity !== null
        ? { verifiedAncestorIdentity: verifiedParent.verifiedAncestorIdentity }
        : {}),
      missingParentSegments: verifiedParent.missingParentSegments,
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) return { kind: "aborted" };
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

      // Refuse literal secret-store paths on the raw input before touching `ctx.fs` /
      // `fs.sandboxed`, so neither `..` normalization nor a lazy confined port can run first.
      const lexicalHit = lexicalSecretStoreHit(ctx.workspaceDir, filePath);
      if (lexicalHit !== null) {
        yield delta(secretStoreRefusal("edit", filePath, lexicalHit));
        return { status: "fatal" };
      }
      const diagnosticPath = resolveDiagnosticPath(ctx.workspaceDir, filePath);
      const fs = ctx.fs ?? localFsPort;
      const { sandboxed } = fs;

      let key: string;
      try {
        const initialTarget = await resolveInitialLockTarget(
          ctx.workspaceDir,
          filePath,
          fs,
          signal,
        );
        key = normalizeLockBucket(
          await fileLockKey(initialTarget, (target) => fs.realpath(target, signal)),
        );
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) return { status: "aborted" };
        yield delta(`Failed to read "${filePath}": ${describeFsError(err, sandboxed)}`);
        return { status: "fatal" };
      }

      const pinnedParentAnchor: PinnedParentAnchor = { current: null };
      let outcome: EditOutcome = { kind: "aborted" };
      for (let attempt = 0; attempt <= MAX_RELOCK_ATTEMPTS; attempt += 1) {
        outcome = await withFileLock(
          key,
          () =>
            applyEdit({
              workspaceDir: ctx.workspaceDir,
              diagnosticPath,
              filePath,
              oldString,
              newString,
              replaceAll,
              heldLockKey: key,
              pinnedParentAnchor,
              ...(ctx.writableRoot !== undefined ? { writableRoot: ctx.writableRoot } : {}),
              ...(ctx.protectedPaths ? { protectedPaths: ctx.protectedPaths } : {}),
              fs,
              sandboxed,
              ...(signal ? { signal } : {}),
            }),
          signal,
        ).catch((err: unknown): EditOutcome => {
          if (signal?.aborted || isAbortError(err)) return { kind: "aborted" };
          throw err;
        });
        if (outcome.kind !== "relock") break;
        key = outcome.nextKey;
      }

      if (outcome.kind === "aborted") return { status: "aborted" };
      if (outcome.kind === "fatal" || outcome.kind === "relock") {
        yield delta(
          outcome.kind === "fatal" ? outcome.text : `Failed to write "${filePath}": target moved.`,
        );
        return { status: "fatal" };
      }
      const { content, replaced } = outcome;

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
