/**
 * write_file — whole-file writing tool, a builtin tool implementation (BuiltinTool).
 *
 * Writes `content` to a file, creating it (including missing parent directories) or
 * overwriting it entirely; an empty string is a valid content (creates an empty file).
 * The output distinguishes "Created" from "Overwrote" and reports the size written, so
 * the model notices when it clobbered an existing file; an overwrite additionally shows a
 * git-style unified diff against the previous content when the change is small, and a
 * one-line `+X/−Y lines` summary otherwise (created files carry no diff — the model just
 * supplied the content). The write is atomic (temp file + rename, preserving an
 * overwritten file's permission bits), so a crash mid-write cannot leave the target
 * half-written; a symlinked path is followed to the file it names, so the link survives
 * and the content lands where it points. Relative paths resolve against the Workspace;
 * absolute paths are allowed. Every file-system effect goes through the Session's port
 * (see fs-port.ts): a confined Session's sandboxed helper, so the sandbox bounds this tool
 * as it bounds the shell tool; unconfined, this process, with the user's full permissions. The write is serialized against edit_file and other write_file calls on the
 * same file in this process (see internal/file-lock.ts), so a concurrent edit of that file
 * applies either to the content this call replaced or to the content it wrote — never
 * computed from the one and written over the other.
 * For surgical changes to an existing file, edit_file is the better tool — this one
 * replaces the whole content.
 *
 * Division of responsibility with Environment (see environment.ts): non-streaming — yields
 * one final text delta; failures (path is a directory, permission errors) are explanatory
 * text finalized as `failed`; anything unexpected that still throws is caught by
 * Environment and likewise finalized as failed. If interrupted, only reports `aborted` —
 * the interruption note is appended by Environment.
 * Docs: /docs/tools § "File tools".
 */
import { fileLockKey, normalizeLockBucket, withFileLock } from "../../internal/file-lock.js";
import { describeFsError, errorCode, localFsPort } from "./fs-port.js";
import type { ToolFs } from "./fs-port.js";
import { buildLineDiffHunks, renderHunk } from "./diff.js";
import {
  COMPACTION_SCRATCHPAD_REFUSAL,
  ensureVerifiedAncestorIdentity,
  isAbortError,
  isCheckedPathInsideRoot,
  lexicalSecretStoreHit,
  matchesAuthorizedParent,
  resolveCheckedPath,
  resolveInitialLockTarget,
  secretStoreRefusal,
  verifyWriteParentRealPath,
  withPinnedParentAnchor,
  type CheckedPathOutcome,
} from "./secret-store.js";
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { ToolDefinitionConfig } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import { describeArgumentError } from "./tool-arguments.js";

/** Tool name constant (used only within this tool module, never exposed to Environment). */
export const WRITE_FILE_NAME = "write_file";

/** Max bytes of previous content read back for the overwrite diff; larger files get no diff. */
const DIFF_SOURCE_CAP_BYTES = 1024 * 1024;

/** Max rendered diff lines (headers included) shown inline; larger diffs collapse to a +X/−Y summary. */
const MAX_DIFF_DISPLAY_LINES = 60;

/** Output-budget headroom kept below the tool's maxOutputLength when appending the diff. */
const NOTE_RESERVE = 120;

/** Fallback output budget when the definition carries no maxOutputLength (mirrors the default config entry). */
const DEFAULT_OUTPUT_BUDGET = 16000;

/** Max lock-key re-acquisitions if an external process retargets a symlink while queued. */
const MAX_RELOCK_ATTEMPTS = 3;

/** Counts content lines the way `cat -n` numbers them: a trailing newline ends the last line instead of adding an empty one. */
function countLines(content: string): number {
  if (content === "") return 0;
  const lines = content.split("\n");
  return lines[lines.length - 1] === "" ? lines.length - 1 : lines.length;
}

/** What the locked section leaves for the generator to report once the file's lock is released. */
type WriteOutcome =
  | { kind: "fatal"; text: string }
  | { kind: "aborted" }
  | { kind: "relock"; nextKey: string }
  | { kind: "ok"; existed: boolean; previous: string | null };

type AuthorizedOutcome =
  | { kind: "fatal"; text: string }
  | { kind: "relock"; nextKey: string }
  | { kind: "checked"; checked: Extract<CheckedPathOutcome, { kind: "ok" }> };

interface PinnedParentAnchor {
  current: Extract<CheckedPathOutcome, { kind: "ok" }> | null;
}

async function resolveAndAuthorizeWrite(params: {
  workspaceDir: string;
  filePath: string;
  heldLockKey: string;
  pinnedParentAnchor: PinnedParentAnchor;
  writableRoot?: string;
  protectedPaths?: readonly string[];
  fs: ToolFs;
  signal?: AbortSignal;
}): Promise<AuthorizedOutcome> {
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
    return { kind: "fatal", text: secretStoreRefusal("write", filePath, res.store) };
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

async function applyWrite(params: {
  workspaceDir: string;
  filePath: string;
  content: string;
  heldLockKey: string;
  pinnedParentAnchor: PinnedParentAnchor;
  writableRoot?: string;
  protectedPaths?: readonly string[];
  fs: ToolFs;
  sandboxed: boolean;
  signal?: AbortSignal;
}): Promise<WriteOutcome> {
  const {
    workspaceDir,
    filePath,
    content,
    heldLockKey,
    pinnedParentAnchor,
    writableRoot,
    protectedPaths,
    fs,
    sandboxed,
    signal,
  } = params;
  let checked: Extract<CheckedPathOutcome, { kind: "ok" }>;
  try {
    const auth = await resolveAndAuthorizeWrite({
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
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) return { kind: "aborted" };
    return {
      kind: "fatal",
      text: `Failed to write "${filePath}": ${describeFsError(err, sandboxed)}`,
    };
  }
  if (signal?.aborted) return { kind: "aborted" };

  let existed = false;
  let fileMode: number | undefined;
  let previous: string | null = null;
  try {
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
        return { kind: "fatal", text: secretStoreRefusal("write", filePath, rechecked.store) };
      }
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
      return { kind: "fatal", text: `Cannot write "${filePath}": it is a directory.` };
    }
    existed = true;
    fileMode = st.mode & 0o777;
    if (st.size <= DIFF_SOURCE_CAP_BYTES) {
      try {
        const bytes = await fs.readFile(checked.targetPath, {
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
        });
        if (!bytes.includes(0)) previous = bytes.toString("utf8");
      } catch (readErr) {
        if (signal?.aborted || isAbortError(readErr) || errorCode(readErr) === "ELOOP") {
          throw readErr;
        }
        // An existing write-only file (`0o200`) cannot be read back for the optional diff;
        // the overwrite still proceeds without a diff.
      }
    }
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) return { kind: "aborted" };
    if (errorCode(err) !== "ENOENT") {
      return {
        kind: "fatal",
        text: `Failed to write "${filePath}": ${describeFsError(err, sandboxed)}`,
      };
    }
  }
  if (signal?.aborted) return { kind: "aborted" };

  try {
    if (checked.verifiedAncestorRealPath === null) {
      throw Object.assign(new Error(`Too many levels of symbolic links: "${checked.targetPath}"`), {
        code: "ELOOP",
      });
    }
    const verifiedParent =
      checked.missingParentSegments.length === 0 || existed
        ? await verifyWriteParentRealPath(checked, fs, signal)
        : null;
    const verifiedAncestorRealPath =
      verifiedParent !== null
        ? verifiedParent.verifiedAncestorRealPath
        : checked.verifiedAncestorRealPath;
    const verifiedAncestorIdentity =
      verifiedParent !== null
        ? verifiedParent.verifiedAncestorIdentity
        : checked.verifiedAncestorIdentity;
    const missingParentSegments =
      verifiedParent !== null
        ? verifiedParent.missingParentSegments
        : checked.missingParentSegments;
    await fs.writeFileAtomic(checked.targetPath, Buffer.from(content, "utf8"), {
      ...(fileMode !== undefined ? { mode: fileMode } : {}),
      followSymlinks: false,
      ...(verifiedParent !== null
        ? { expectedParentRealPath: verifiedParent.expectedParentRealPath }
        : {}),
      verifiedAncestorRealPath,
      ...(verifiedAncestorIdentity !== null ? { verifiedAncestorIdentity } : {}),
      missingParentSegments,
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) return { kind: "aborted" };
    return {
      kind: "fatal",
      text: `Failed to write "${filePath}": ${describeFsError(err, sandboxed)}`,
    };
  }

  return { kind: "ok", existed, previous };
}

/**
 * write_file builtin tool: creates parent directories as needed and writes the full
 * content, reporting created/overwrote plus the written size.
 * `definition` is overridden by Environment at construction time with the same-named entry
 * from ToolConfig (description/arguments/permissions/limits).
 */
export function createWriteFileTool(definition: ToolDefinitionConfig): BuiltinTool {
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
      const content = args["content"];
      if (typeof content !== "string") {
        yield delta(
          describeArgumentError(definition, args, { argument: "content", kind: "missing" }),
        );
        return { status: "fatal" };
      }

      // Refuse literal secret-store paths on the raw input before touching `ctx.fs` /
      // `fs.sandboxed`, so neither `..` normalization nor a lazy confined port can run first.
      const lexicalHit = lexicalSecretStoreHit(ctx.workspaceDir, filePath);
      if (lexicalHit !== null) {
        yield delta(secretStoreRefusal("write", filePath, lexicalHit));
        return { status: "fatal" };
      }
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
        yield delta(`Failed to write "${filePath}": ${describeFsError(err, sandboxed)}`);
        return { status: "fatal" };
      }

      const pinnedParentAnchor: PinnedParentAnchor = { current: null };
      let outcome: WriteOutcome = { kind: "aborted" };
      for (let attempt = 0; attempt <= MAX_RELOCK_ATTEMPTS; attempt += 1) {
        outcome = await withFileLock(
          key,
          () =>
            applyWrite({
              workspaceDir: ctx.workspaceDir,
              filePath,
              content,
              heldLockKey: key,
              pinnedParentAnchor,
              ...(ctx.writableRoot !== undefined ? { writableRoot: ctx.writableRoot } : {}),
              ...(ctx.protectedPaths ? { protectedPaths: ctx.protectedPaths } : {}),
              fs,
              sandboxed,
              ...(signal ? { signal } : {}),
            }),
          signal,
        ).catch((err: unknown): WriteOutcome => {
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
      const { existed, previous } = outcome;

      const lines = countLines(content);
      const bytes = Buffer.byteLength(content, "utf8");
      const out: string[] = [
        `${existed ? "Overwrote" : "Created"} "${filePath}" (${lines} line${lines === 1 ? "" : "s"}, ${bytes} byte${bytes === 1 ? "" : "s"}).`,
      ];
      if (existed && previous !== null) {
        const diff = buildLineDiffHunks(previous, content);
        if (diff.kind === "identical") {
          out.push("(content unchanged)");
        } else if (diff.kind === "too-large") {
          out.push(
            `+${diff.plus}/−${diff.minus} lines vs the previous content (diff too large to show)`,
          );
        } else {
          const rendered = diff.hunks.map(renderHunk);
          const budget =
            definition.maxOutputLength !== undefined && definition.maxOutputLength > 0
              ? definition.maxOutputLength
              : DEFAULT_OUTPUT_BUDGET;
          const totalLines = rendered.reduce((acc, h) => acc + h.split("\n").length, 0);
          const totalChars = rendered.reduce((acc, h) => acc + h.length + 1, out[0]!.length);
          if (totalLines > MAX_DIFF_DISPLAY_LINES || totalChars > budget - NOTE_RESERVE) {
            out.push(
              `+${diff.plus}/−${diff.minus} lines vs the previous content (diff too large to show)`,
            );
          } else {
            out.push(...rendered);
          }
        }
      }
      yield delta(out.join("\n"));
      return;
    },
  };
}
