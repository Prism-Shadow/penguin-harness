import path from "node:path";
import type { CodemodeFilePlanPreview } from "@prismshadow/amsp";
import { buildLineDiffHunks, contentLines, renderHunk } from "../environment/tools/diff.js";
import { replaceFileText } from "../environment/tools/edit-file.js";
import { errorCode, lazyToolFs, type ToolFs } from "../environment/tools/fs-port.js";
import { withFileLock } from "../internal/file-lock.js";
import { protectedPathHit } from "../internal/protected-paths.js";

const MAX_FILE_BYTES = 256 * 1024;
const MAX_PREVIEW_BYTES = 256 * 1024;
const MAX_FILES = 20;
const MAX_DIFF_LINES = 2_000;

export type CodemodeFileTool = "edit_file" | "write_file";

export function isCodemodeFileTool(name: string): name is CodemodeFileTool {
  return name === "edit_file" || name === "write_file";
}

export function isCodemodePlanningTool(name: string): boolean {
  return name === "read_file" || isCodemodeFileTool(name) || name.startsWith("mcp__");
}

export class CodemodePlanError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Snapshot {
  text: string;
  mode: number;
}

interface Change {
  target: string;
  before: Snapshot | null;
  after: string;
  aliases: Set<string>;
}

function validText(text: string): boolean {
  return !text.includes("\0") && Buffer.from(text).toString("utf8") === text;
}

function pathsOverlapHierarchy(a: string, b: string): boolean {
  const norm = (p: string) =>
    process.platform === "win32" || process.platform === "darwin"
      ? path.resolve(p).toLowerCase()
      : path.resolve(p);
  const na = norm(a);
  const nb = norm(b);
  if (na === nb) return false;
  const sep = path.sep;
  const prefixA = na.endsWith(sep) ? na : na + sep;
  const prefixB = nb.endsWith(sep) ? nb : nb + sep;
  return nb.startsWith(prefixA) || na.startsWith(prefixB);
}

function renderChange(change: Change): string {
  const before = change.before?.text ?? "";
  const after = change.after;
  const diff = buildLineDiffHunks(before, after, (prefix, line) => prefix + line);
  let rendered = diff.kind === "hunks" ? diff.hunks.map(renderHunk).join("\n") : "";
  if (diff.kind === "too-large" || (rendered === "" && before !== after)) {
    const oldLines = contentLines(before);
    const newLines = contentLines(after);
    rendered = renderHunk({
      oldStart: 1,
      oldCount: oldLines.length,
      newStart: 1,
      newCount: newLines.length,
      lines: [...oldLines.map((line) => `-${line}`), ...newLines.map((line) => `+${line}`)],
    });
  }
  // Keep CRLF changes and display control characters visible in the rendered patch.
  return rendered.replace(
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** In-memory file changes computed with the Session's filesystem, committed only after review. */
export class CodemodeFilePlan {
  private readonly changes = new Map<string, Change>();
  private readonly fs: ToolFs;
  applied = 0;

  constructor(
    private readonly workspaceDir: string,
    private readonly fileSystem: () => ToolFs,
    private readonly dataRoot: string | undefined,
  ) {
    this.fs = lazyToolFs(fileSystem);
  }

  async stage(
    tool: CodemodeFileTool,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<{ planned: true }> {
    const name = args["file_path"];
    if (typeof name !== "string" || !name) {
      throw new CodemodePlanError("invalid_arguments", "file_path must be a nonempty string.");
    }
    const requested = path.resolve(this.workspaceDir, name);
    const target = await this.resolveTarget(requested);
    const protectedOpts = this.dataRoot === undefined ? undefined : { dataRoot: this.dataRoot };
    if (
      (await protectedPathHit(requested, protectedOpts)) ||
      (target !== requested && (await protectedPathHit(target, protectedOpts)))
    ) {
      throw new CodemodePlanError(
        "plan_file_unreviewable",
        "A credential file cannot be included in a CodeMode plan.",
      );
    }
    const prior = this.changes.get(target);
    if (!prior) {
      for (const existingTarget of this.changes.keys()) {
        if (pathsOverlapHierarchy(existingTarget, target)) {
          throw new CodemodePlanError(
            "plan_file_unreviewable",
            `Conflicting file and directory paths in plan: ${name}`,
          );
        }
      }
      if (this.changes.size >= MAX_FILES) {
        throw new CodemodePlanError(
          "plan_too_large",
          `A CodeMode plan can change up to ${MAX_FILES} files.`,
        );
      }
    }
    const before = prior ? prior.before : await this.snapshot(target);
    let after: string;
    if (tool === "edit_file") {
      const old = args["old_string"];
      const replacement = args["new_string"];
      if (
        typeof old !== "string" ||
        !old ||
        typeof replacement !== "string" ||
        old === replacement
      ) {
        throw new CodemodePlanError(
          "invalid_arguments",
          "An edit needs a nonempty old_string and a different new_string.",
        );
      }
      const text = prior?.after ?? before?.text;
      if (text === undefined) throw new CodemodePlanError("edit_failed", `File not found: ${name}`);
      const edit = replaceFileText(
        text,
        name,
        old,
        replacement,
        args["replace_all"] === true,
        MAX_FILE_BYTES,
      );
      if (edit.kind === "fatal") throw new CodemodePlanError("edit_failed", edit.text);
      after = edit.next;
    } else {
      const content = args["content"];
      if (typeof content !== "string") {
        throw new CodemodePlanError("invalid_arguments", "content must be a string.");
      }
      after = content;
    }
    if (Buffer.byteLength(after) > MAX_FILE_BYTES || !validText(after)) {
      throw new CodemodePlanError(
        "plan_file_unreviewable",
        `Expected UTF-8 text up to ${MAX_FILE_BYTES} bytes: ${name}`,
      );
    }
    signal.throwIfAborted();
    this.changes.set(target, {
      target,
      before,
      after,
      aliases: new Set([...(prior?.aliases ?? []), requested]),
    });
    return { planned: true };
  }

  preview(): CodemodeFilePlanPreview {
    const preview: CodemodeFilePlanPreview = { changes: [] };
    let lines = 0;
    for (const entry of this.writes()) {
      const hadNewline = entry.before?.text.endsWith("\n") ?? false;
      const hasNewline = entry.after.endsWith("\n");
      const diff = renderChange(entry);
      for (const character of diff) {
        if (character === "\n") lines += 1;
      }
      preview.changes.push({
        path: entry.target,
        action: entry.before ? "edit" : "create",
        diff,
        ...(hadNewline !== hasNewline ? { newline: hasNewline ? "added" : "removed" } : {}),
      });
      if (
        lines > MAX_DIFF_LINES ||
        Buffer.byteLength(JSON.stringify(preview)) > MAX_PREVIEW_BYTES
      ) {
        throw new CodemodePlanError(
          "plan_too_large",
          "The complete file diff is too large to review. Split the changes into smaller plans.",
        );
      }
    }
    return preview;
  }

  async apply(signal: AbortSignal): Promise<void> {
    const fs = this.fileSystem();
    const changes = this.writes();
    const keys = changes.map(({ target }) => target).sort();
    const applyLocked = async (index: number): Promise<void> => {
      const key = keys[index];
      if (key !== undefined) {
        await withFileLock(key, () => applyLocked(index + 1), signal);
        return;
      }
      for (const change of changes) await this.check(change, signal, fs);
      for (const change of changes) {
        await this.check(change, signal, fs);
        await fs.mkdir(path.dirname(change.target));
        signal.throwIfAborted();
        await fs.writeFileAtomic(change.target, Buffer.from(change.after), {
          ...(change.before ? { mode: change.before.mode } : {}),
        });
        this.applied += 1;
      }
    };
    await applyLocked(0);
  }

  private writes(): Change[] {
    return [...this.changes.values()].filter(({ before, after }) => before?.text !== after);
  }

  private async check(change: Change, signal: AbortSignal, fs: ToolFs): Promise<void> {
    const stale = () =>
      new CodemodePlanError(
        "plan_stale",
        `File changed since the preview: ${change.target}. Generate a new plan.`,
      );
    signal.throwIfAborted();
    for (const alias of change.aliases) {
      if ((await this.resolveTarget(alias, fs).catch(() => null)) !== change.target) throw stale();
    }
    let current: Snapshot | null;
    try {
      current = await this.snapshot(change.target, fs);
    } catch {
      throw stale();
    }
    if (current?.text !== change.before?.text || current?.mode !== change.before?.mode)
      throw stale();
    signal.throwIfAborted();
  }

  /** Resolve missing descendants through their deepest existing ancestor. */
  private async resolveTarget(
    requested: string,
    fs = this.fs,
    requireDirectory = false,
  ): Promise<string> {
    try {
      const resolved = await fs.realpath(requested);
      if (requireDirectory) {
        const st = await fs.stat(resolved);
        if (!st.isDirectory) {
          throw new CodemodePlanError(
            "plan_file_unreviewable",
            `Ancestor path is not a directory: ${requested}`,
          );
        }
      }
      return resolved;
    } catch (error) {
      if (error instanceof CodemodePlanError) throw error;
      const code = errorCode(error);
      if (code === "ENOTDIR") {
        throw new CodemodePlanError(
          "plan_file_unreviewable",
          `Ancestor path is not a directory: ${requested}`,
        );
      }
      if (code !== "ENOENT" || path.dirname(requested) === requested) throw error;
    }
    try {
      await fs.readlink(requested);
    } catch (error) {
      const code = errorCode(error);
      if (code === "ENOTDIR") {
        throw new CodemodePlanError(
          "plan_file_unreviewable",
          `Ancestor path is not a directory: ${requested}`,
        );
      }
      if (code !== "ENOENT") throw error;
      return path.join(
        await this.resolveTarget(path.dirname(requested), fs, true),
        path.basename(requested),
      );
    }
    throw new CodemodePlanError(
      "plan_file_unreviewable",
      `The file path has a dangling symlink: ${requested}`,
    );
  }

  private async snapshot(target: string, fs = this.fs): Promise<Snapshot | null> {
    try {
      const stat = await fs.stat(target);
      if (stat.isFile && stat.size <= MAX_FILE_BYTES) {
        const bytes = await fs.readRange(target, 0, MAX_FILE_BYTES + 1);
        const text = bytes.toString("utf8");
        if (
          bytes.length <= MAX_FILE_BYTES &&
          !bytes.includes(0) &&
          Buffer.from(text).equals(bytes)
        ) {
          return { text, mode: stat.mode & 0o777 };
        }
      }
    } catch (error) {
      if (errorCode(error) === "ENOENT") return null;
      throw error;
    }
    throw new CodemodePlanError(
      "plan_file_unreviewable",
      `Expected a regular UTF-8 file up to ${MAX_FILE_BYTES} bytes: ${target}`,
    );
  }
}
