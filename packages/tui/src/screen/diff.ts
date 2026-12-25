import type { ScreenTheme } from "./theme.js";

const DIFF_TOOL_NAMES = new Set(["edit_file", "write_file"]);

/**
 * Determine whether tool output or an approval payload should be rendered with
 * diff-aware highlighting (`+` green, `-` red, `@@` accent, file headers bold).
 */
export function isDiffContent(
  lines: readonly string[],
  options?: { readonly toolName?: string; readonly explicit?: boolean },
): boolean {
  if (options?.explicit !== undefined) return options.explicit;
  let hasAddOrRemove = false;
  let hasOldHeader = false;
  let hasNewHeader = false;
  for (const line of lines) {
    if (line.startsWith("diff --git ")) return true;
    if (line.startsWith("@@ ") && line.includes(" @@")) return true;
    if (line.startsWith("--- ")) hasOldHeader = true;
    if (line.startsWith("+++ ")) hasNewHeader = true;
    if (
      (line.startsWith("+") && !line.startsWith("+++")) ||
      (line.startsWith("-") && !line.startsWith("---"))
    ) {
      hasAddOrRemove = true;
    }
  }
  if (hasOldHeader && hasNewHeader) return true;
  if (options?.toolName !== undefined && DIFF_TOOL_NAMES.has(options.toolName) && hasAddOrRemove) {
    return true;
  }
  return false;
}

/** Style one already-sanitized line using native diff colors. */
export function styleDiffLine(line: string, theme: ScreenTheme): string {
  if (line.startsWith("diff --git ") || line.startsWith("+++ ") || line.startsWith("--- ")) {
    return theme.bold(line);
  }
  if (line.startsWith("@@")) {
    return theme.diffHunk(line);
  }
  if (line.startsWith("+")) {
    return theme.diffAdd(line);
  }
  if (line.startsWith("-")) {
    return theme.diffRemove(line);
  }
  return theme.dim(line);
}
