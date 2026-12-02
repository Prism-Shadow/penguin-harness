/**
 * search_files — bounded read-only regular-expression and literal content search (`BuiltinTool`).
 *
 * Searches regular text files under a directory or within one file, formatting matches as
 * `relative/path:line: content` (or `line: content` for single-file calls) with 1-based line
 * numbers matching `read_file`. Enforces bounded-time regex evaluation, skips binary files,
 * `.git`, `.gitignore` matches (unless named directly in `path`), out-of-root/cyclic symlinks,
 * and `.vault.toml` / `.project_config.toml` secret stores, and explicitly reports partial
 * coverage whenever any cap stops scanning early.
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
import { validateSearchPattern } from "./safe-regex.js";
import { describeArgumentError } from "./tool-arguments.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";

/** Tool name constant (used only within this tool module and the registry). */
export const SEARCH_FILES_NAME = "search_files";

/** Default maximum matching lines returned per call when `limit` is omitted. */
export const DEFAULT_SEARCH_FILES_LIMIT = 100;

/** Upper bound on `limit` after clamping. */
export const MAX_SEARCH_FILES_LIMIT = 500;

const DEFAULT_OUTPUT_BUDGET = 16000;
const NOTE_RESERVE = 256;
const KNOWN_ARGS = new Set(["pattern", "path", "glob", "literal", "limit"]);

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

function formatBytesShort(bytes: number): string {
  if (bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0) {
    return `${bytes / (1024 * 1024)} MiB`;
  }
  if (bytes >= 1024 && bytes % 1024 === 0) {
    return `${bytes / 1024} KiB`;
  }
  return `${bytes} bytes`;
}

export function createSearchFilesTool(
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
            argument: "pattern",
            kind: "invalid",
            detail: `unrecognized argument "${unknownKey}"`,
          }),
        );
        return { status: "fatal" };
      }

      const rawPattern = args["pattern"];
      if (typeof rawPattern !== "string" || rawPattern.length === 0) {
        yield delta(
          describeArgumentError(definition, args, { argument: "pattern", kind: "missing" }),
        );
        return { status: "fatal" };
      }

      const rawLiteral = args["literal"];
      if (rawLiteral !== undefined && typeof rawLiteral !== "boolean") {
        yield delta(
          describeArgumentError(definition, args, {
            argument: "literal",
            kind: "invalid",
            detail: `expected a boolean (got ${JSON.stringify(rawLiteral)})`,
          }),
        );
        return { status: "fatal" };
      }
      const literal = rawLiteral === true;

      const patternCheck = validateSearchPattern(rawPattern, literal);
      if (!patternCheck.ok) {
        yield delta(
          describeArgumentError(
            definition,
            args,
            {
              argument: "pattern",
              kind: "invalid",
              detail: patternCheck.detail,
            },
            { hint: patternCheck.hint },
          ),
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
        if (compiled.glob.directoryOnly) {
          yield delta(
            describeArgumentError(definition, args, {
              argument: "glob",
              kind: "invalid",
              detail:
                'glob ending with "/" matches directories only; use e.g. "dir/**" to filter files',
            }),
          );
          return { status: "fatal" };
        }
      }

      const rawLimitArg = args["limit"];
      let effectiveLimit = DEFAULT_SEARCH_FILES_LIMIT;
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
        effectiveLimit = Math.min(rawLimitArg, MAX_SEARCH_FILES_LIMIT);
      }

      const nonEmptyPath =
        typeof rawPathArg === "string" && rawPathArg.length > 0 ? rawPathArg : undefined;
      const displayTarget = nonEmptyPath ?? ".";
      const resolvedTarget =
        nonEmptyPath !== undefined
          ? path.resolve(ctx.workspaceDir, nonEmptyPath)
          : path.resolve(ctx.workspaceDir);

      const fs = ctx.fs ?? localFsPort;
      let res: Awaited<ReturnType<typeof fs.searchFiles>>;
      let sandboxed = false;
      try {
        sandboxed = fs.sandboxed;
        res = await fs.searchFiles(
          {
            targetPath: resolvedTarget,
            workspaceDir: ctx.workspaceDir,
            pattern: rawPattern,
            literal,
            ...(rawGlobArg !== undefined ? { glob: rawGlobArg } : {}),
            limit: effectiveLimit,
            ...(limits !== undefined ? { limits } : {}),
          },
          signal,
        );
      } catch (err) {
        if (signal?.aborted || (err as { name?: string } | null)?.name === "AbortError") {
          return { status: "aborted" };
        }
        yield delta(`Failed to search "${displayTarget}": ${describeFsError(err, sandboxed)}`);
        return { status: "fatal" };
      }

      if (res.kind === "aborted" || signal?.aborted) return { status: "aborted" };

      switch (res.kind) {
        case "secret_refused":
          yield delta(
            `Refusing to search "${displayTarget}": ${res.secretName} holds the user's secrets and must never enter the conversation.`,
          );
          return { status: "fatal" };
        case "binary_file":
          yield delta(
            `"${displayTarget}" looks like a binary file (contains NUL bytes). Pass a text file path or search a directory with glob.`,
          );
          return { status: "fatal" };
        case "not_searchable_target":
          yield delta(
            `Cannot search "${displayTarget}": target is not a regular file or directory.`,
          );
          return { status: "fatal" };
        case "not_found":
          yield delta(
            `Path not found: "${displayTarget}". Absolute paths are supported; relative paths resolve against the workspace (${modelVisiblePath(ctx.workspaceDir)}).${res.hint}`,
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
        case "invalid_pattern":
          yield delta(
            describeArgumentError(
              definition,
              args,
              { argument: "pattern", kind: "invalid", detail: res.detail },
              { hint: res.hint },
            ),
          );
          return { status: "fatal" };
        case "regex_timeout":
          yield delta(`Search aborted on "${displayTarget}": ${res.message}`);
          return { status: "fatal" };
        case "fs_error": {
          const fsErr = Object.assign(
            new Error(res.message),
            res.code !== undefined ? { code: res.code } : {},
          );
          yield delta(`Failed to search "${displayTarget}": ${describeFsError(fsErr, sandboxed)}`);
          return { status: "fatal" };
        }
        case "ok":
          break;
      }

      const budget =
        definition.maxOutputLength !== undefined && definition.maxOutputLength > 0
          ? definition.maxOutputLength
          : DEFAULT_OUTPUT_BUDGET;

      const renderedMatches = res.matches.map((m) =>
        res.singleFile ? `${m.line}: ${m.text}` : `${m.relPath}:${m.line}: ${m.text}`,
      );

      const buildFooter = (shownCount: number, trimmed: boolean): string => {
        const reasons: string[] = [];
        if (trimmed) reasons.push("output length limit reached");
        if (res.stopReason === "limit") reasons.push(`match limit (${effectiveLimit}) reached`);
        if (res.stopReason === "entry_cap") {
          reasons.push(`inspected-entry cap (${res.inspectedEntries}) reached`);
        }
        if (res.stopReason === "dir_cap") {
          reasons.push(`visited-directory cap (${res.visitedDirs}) reached`);
        }
        if (res.stopReason === "total_byte_cap") {
          reasons.push(
            `aggregate scanned-byte cap (${formatBytesShort(res.maxTotalBytes)}) reached`,
          );
        }
        if (res.oversizedFiles > 0) {
          reasons.push(
            `per-file size cap (${formatBytesShort(res.maxFileBytes)}) truncated ${res.oversizedFiles} ${res.oversizedFiles === 1 ? "file" : "files"}`,
          );
        }
        if (res.unreadableFiles > 0) {
          reasons.push(
            `${res.unreadableFiles} unreadable ${res.unreadableFiles === 1 ? "file" : "files"} skipped`,
          );
        }
        if (res.unreadableDirs > 0) {
          reasons.push(
            `${res.unreadableDirs} unreadable ${res.unreadableDirs === 1 ? "directory" : "directories"} skipped`,
          );
        }
        const full = `[partial search: showing ${shownCount} ${shownCount === 1 ? "match" : "matches"} (${reasons.join("; ")}) — narrow path or glob]`;
        if (full.length <= budget) return full;
        const compact = `[partial search: ${reasons[0] ?? "limit"}]`;
        if (compact.length <= budget) return compact;
        const shortTag = trimmed
          ? "out cap"
          : res.stopReason === "limit"
            ? "limit"
            : res.stopReason === "entry_cap"
              ? "entry cap"
              : res.stopReason === "dir_cap"
                ? "dir cap"
                : res.stopReason === "total_byte_cap" || res.oversizedFiles > 0
                  ? "byte cap"
                  : "skipped";
        const tiny = `[partial: ${shortTag}]`;
        if (tiny.length <= budget) return tiny;
        return "[partial]".slice(0, budget);
      };

      const inherentlyPartial =
        res.stopReason !== null ||
        res.oversizedFiles > 0 ||
        res.unreadableFiles > 0 ||
        res.unreadableDirs > 0;

      if (!inherentlyPartial && renderedMatches.length === 0) {
        yield delta("[no matches]".slice(0, budget));
        return;
      }

      const reserve = inherentlyPartial ? buildFooter(renderedMatches.length, false).length + 1 : 0;
      const fullJoinedLen =
        renderedMatches.reduce((acc, r) => acc + r.length, 0) +
        Math.max(0, renderedMatches.length - 1);
      if (fullJoinedLen + reserve <= budget) {
        const rows = renderedMatches.slice();
        if (inherentlyPartial) rows.push(buildFooter(rows.length, false));
        yield delta(rows.join("\n"));
        return;
      }

      const worstFooterLen = Math.min(budget, Math.max(NOTE_RESERVE, buildFooter(0, true).length));
      const contentBudget = Math.max(0, budget - worstFooterLen - 1);
      const rows: string[] = [];
      let used = 0;
      for (const rendered of renderedMatches) {
        const cost = rendered.length + (rows.length > 0 ? 1 : 0);
        if (used + cost > contentBudget) {
          if (rows.length === 0 && contentBudget > 0) {
            rows.push(rendered.slice(0, contentBudget));
          }
          break;
        }
        used += cost;
        rows.push(rendered);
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
