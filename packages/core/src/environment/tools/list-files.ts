/**
 * list_files — bounded read-only directory listing and path-globbing tool (`BuiltinTool`).
 *
 * Lists entries relative to `path` (defaulting to `workspaceDir`) one per line using forward
 * slashes, with a trailing `/` on directories. Honors `.gitignore` rules and skips `.git`,
 * broken/cyclic/out-of-root symlinks, and `.vault.toml` / `.project_config.toml` secret stores.
 * Naming an ignored directory directly in `path` inspects that directory so build outputs stay
 * reachable.
 * Docs: /docs/tools § "File tools".
 */
import path from "node:path";
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { EnvironmentServices, ToolDefinitionConfig } from "../../interfaces/index.js";
import { modelVisiblePath } from "../../internal/model-visible-path.js";
import { describeFsError, localFsPort } from "./fs-port.js";
import { compileGlob } from "./glob.js";
import type { InspectionLimits } from "./inspection-ops.js";
import { describeArgumentError } from "./tool-arguments.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";

/** Tool name constant (used only within this tool module and the registry). */
export const LIST_FILES_NAME = "list_files";

/** Default maximum entries returned per call when `limit` is omitted. */
export const DEFAULT_LIST_FILES_LIMIT = 200;

/** Upper bound on `limit` after clamping. */
export const MAX_LIST_FILES_LIMIT = 1000;

const DEFAULT_OUTPUT_BUDGET = 16000;
const NOTE_RESERVE = 256;
const KNOWN_ARGS = new Set(["path", "glob", "depth", "limit"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function unknownArgumentKey(
  args: Record<string, unknown>,
  definition: ToolDefinitionConfig,
): string | null {
  const schemaProps = definition.parameters?.["properties"];
  const extraAllowed = isPlainObject(schemaProps) ? new Set(Object.keys(schemaProps)) : null;
  for (const key of Object.keys(args)) {
    if (KNOWN_ARGS.has(key) || extraAllowed?.has(key)) continue;
    return key;
  }
  return null;
}

export function createListFilesTool(
  definition: ToolDefinitionConfig,
  _services?: EnvironmentServices,
  limits?: InspectionLimits,
): BuiltinTool {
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

      if (!isPlainObject(args)) {
        yield delta(
          `${definition.name} was not run: arguments must be a JSON object. Call ${definition.name} again with one JSON object.`,
        );
        return { status: "fatal" };
      }

      const unknownKey = unknownArgumentKey(args, definition);
      if (unknownKey !== null) {
        yield delta(
          describeArgumentError(definition, args, {
            argument: "path",
            kind: "invalid",
            detail: `unrecognized argument "${unknownKey}"`,
          }),
        );
        return { status: "fatal" };
      }

      const rawPathArg = args["path"];
      if (rawPathArg !== undefined && typeof rawPathArg !== "string") {
        yield delta(
          describeArgumentError(definition, args, {
            argument: "path",
            kind: "invalid",
            detail: `expected a string (got ${JSON.stringify(rawPathArg)})`,
          }),
        );
        return { status: "fatal" };
      }

      const rawGlobArg = args["glob"];
      if (rawGlobArg !== undefined) {
        if (typeof rawGlobArg !== "string") {
          yield delta(
            describeArgumentError(definition, args, {
              argument: "glob",
              kind: "invalid",
              detail: `expected a string (got ${JSON.stringify(rawGlobArg)})`,
            }),
          );
          return { status: "fatal" };
        }
        const compiled = compileGlob(rawGlobArg);
        if (!compiled.ok) {
          yield delta(
            describeArgumentError(definition, args, {
              argument: "glob",
              kind: "invalid",
              detail: compiled.error,
            }),
          );
          return { status: "fatal" };
        }
      }

      const rawDepthArg = args["depth"];
      if (rawDepthArg !== undefined) {
        if (typeof rawDepthArg !== "number" || !Number.isInteger(rawDepthArg) || rawDepthArg < 1) {
          yield delta(
            describeArgumentError(definition, args, {
              argument: "depth",
              kind: "invalid",
              detail: `expected a positive integer (got ${JSON.stringify(rawDepthArg)})`,
            }),
          );
          return { status: "fatal" };
        }
      }

      const rawLimitArg = args["limit"];
      let effectiveLimit = DEFAULT_LIST_FILES_LIMIT;
      if (rawLimitArg !== undefined) {
        if (typeof rawLimitArg !== "number" || !Number.isInteger(rawLimitArg) || rawLimitArg < 1) {
          yield delta(
            describeArgumentError(definition, args, {
              argument: "limit",
              kind: "invalid",
              detail: `expected a positive integer (got ${JSON.stringify(rawLimitArg)})`,
            }),
          );
          return { status: "fatal" };
        }
        effectiveLimit = Math.min(rawLimitArg, MAX_LIST_FILES_LIMIT);
      }

      const nonEmptyPath =
        typeof rawPathArg === "string" && rawPathArg.length > 0 ? rawPathArg : undefined;
      const displayTarget = nonEmptyPath ?? ".";
      const resolvedTarget =
        nonEmptyPath !== undefined
          ? path.resolve(ctx.workspaceDir, nonEmptyPath)
          : path.resolve(ctx.workspaceDir);
      const maxDepth =
        rawDepthArg !== undefined ? rawDepthArg : rawGlobArg === undefined ? 1 : undefined;

      const fs = ctx.fs ?? localFsPort;
      let res: Awaited<ReturnType<typeof fs.listFiles>>;
      let sandboxed = false;
      try {
        sandboxed = fs.sandboxed;
        res = await fs.listFiles(
          {
            targetPath: resolvedTarget,
            workspaceDir: ctx.workspaceDir,
            ...(rawGlobArg !== undefined ? { glob: rawGlobArg } : {}),
            ...(maxDepth !== undefined ? { maxDepth } : {}),
            limit: effectiveLimit,
            ...(limits !== undefined ? { limits } : {}),
          },
          signal,
        );
      } catch (err) {
        if (signal?.aborted || (err as { name?: string } | null)?.name === "AbortError") {
          return { status: "aborted" };
        }
        yield delta(`Failed to list "${displayTarget}": ${describeFsError(err, sandboxed)}`);
        return { status: "fatal" };
      }

      if (res.kind === "aborted" || signal?.aborted) return { status: "aborted" };

      switch (res.kind) {
        case "secret_refused":
          yield delta(
            `Refusing to list "${displayTarget}": ${res.secretName} holds the user's secrets and must never enter the conversation.`,
          );
          return { status: "fatal" };
        case "not_a_directory":
          yield delta(
            res.isRegularFile
              ? `Cannot list "${displayTarget}": it is a file, not a directory. Call read_file to inspect its contents.`
              : `Cannot list "${displayTarget}": it is not a directory.`,
          );
          return { status: "fatal" };
        case "not_found":
          yield delta(
            `Directory not found: "${displayTarget}". Absolute paths are supported; relative paths resolve against the workspace (${modelVisiblePath(ctx.workspaceDir)}).${res.hint}`,
          );
          return { status: "fatal" };
        case "invalid_glob":
          yield delta(
            describeArgumentError(definition, args, {
              argument: "glob",
              kind: "invalid",
              detail: res.message,
            }),
          );
          return { status: "fatal" };
        case "fs_error": {
          const fsErr = Object.assign(
            new Error(res.message),
            res.code !== undefined ? { code: res.code } : {},
          );
          yield delta(`Failed to list "${displayTarget}": ${describeFsError(fsErr, sandboxed)}`);
          return { status: "fatal" };
        }
        case "ok":
          break;
      }

      const budget =
        definition.maxOutputLength !== undefined && definition.maxOutputLength > 0
          ? definition.maxOutputLength
          : DEFAULT_OUTPUT_BUDGET;

      const buildFooter = (shownCount: number, trimmed: boolean): string => {
        const reasons: string[] = [];
        if (trimmed) reasons.push("the output length limit");
        if (res.stopReason === "limit") reasons.push(`the entry limit (${effectiveLimit})`);
        if (res.stopReason === "entry_cap") {
          reasons.push(`the inspected-entry cap (${res.inspectedEntries} entries scanned)`);
        }
        if (res.stopReason === "dir_cap") {
          reasons.push(`the visited-directory cap (${res.visitedDirs} directories visited)`);
        }
        if (res.unreadableDirs > 0) {
          reasons.push(
            `${res.unreadableDirs} unreadable ${res.unreadableDirs === 1 ? "directory" : "directories"} skipped`,
          );
        }
        const full = `[partial listing: showing ${shownCount} ${shownCount === 1 ? "entry" : "entries"}; stopped after reaching ${reasons.join("; ")} — narrow path or glob]`;
        if (full.length <= budget) return full;
        const compact = `[partial listing: ${reasons[0] ?? "limit"}]`;
        if (compact.length <= budget) return compact;
        const shortTag = trimmed
          ? "out cap"
          : res.stopReason === "limit"
            ? "limit"
            : res.stopReason === "entry_cap"
              ? "entry cap"
              : res.stopReason === "dir_cap"
                ? "dir cap"
                : "skipped";
        const tiny = `[partial: ${shortTag}]`;
        if (tiny.length <= budget) return tiny;
        return "[partial]".slice(0, budget);
      };

      const inherentlyPartial = res.stopReason !== null || res.unreadableDirs > 0;
      if (!inherentlyPartial && res.entries.length === 0) {
        const emptyMsg = rawGlobArg !== undefined ? "[no matching files]" : "[empty directory]";
        yield delta(emptyMsg.slice(0, budget));
        return;
      }

      // First check whether all entries fit without output-budget trimming.
      const reserve = inherentlyPartial ? buildFooter(res.entries.length, false).length + 1 : 0;
      const fullJoinedLen =
        res.entries.reduce((acc, e) => acc + e.length, 0) + Math.max(0, res.entries.length - 1);
      if (fullJoinedLen + reserve <= budget) {
        const rows = res.entries.slice();
        if (inherentlyPartial) rows.push(buildFooter(rows.length, false));
        yield delta(rows.join("\n"));
        return;
      }

      // Output-budget trimming required: reserve space for the footer first so total output never
      // exceeds `budget` (preventing outer head/tail truncation from cutting the partial footer).
      const worstFooterLen = Math.min(budget, Math.max(NOTE_RESERVE, buildFooter(0, true).length));
      const contentBudget = Math.max(0, budget - worstFooterLen - 1);
      const rows: string[] = [];
      let used = 0;
      for (const entry of res.entries) {
        const cost = entry.length + (rows.length > 0 ? 1 : 0);
        if (used + cost > contentBudget) {
          if (rows.length === 0 && contentBudget > 0) {
            rows.push(entry.slice(0, contentBudget));
          }
          break;
        }
        used += cost;
        rows.push(entry);
      }
      const footer = buildFooter(rows.length, true);
      if (rows.length === 0 || used + 1 + footer.length > budget) {
        yield delta(buildFooter(0, true));
        return;
      }
      rows.push(footer);
      yield delta(rows.join("\n"));
      return;
    },
  };
}
