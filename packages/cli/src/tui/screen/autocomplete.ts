import { readdir } from "node:fs/promises";
import path from "node:path";
import {
  fuzzyFilter,
  type AutocompleteItem,
  type AutocompleteProvider,
  type AutocompleteSuggestions,
} from "@earendil-works/pi-tui";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenSlashCommand, WorkspacePathEntry, WorkspacePathProvider } from "./types.js";

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  ".turbo",
  ".cache",
  "dist",
  "coverage",
]);

const MAX_WALK_ENTRIES = 600;
const MAX_WALK_DEPTH = 6;
const MAX_SUGGESTIONS = 30;

/**
 * Bare `/` priority order matching the Pi 1.10.0 command menu.
 * Commands from this list that are registered appear first in this order;
 * remaining commands follow in their original stable order.
 */
const BARE_SLASH_PRIORITY: ReadonlyMap<string, number> = new Map([
  ["login", 0],
  ["model", 1],
  ["settings", 2],
  ["resume", 3],
  ["hotkeys", 4],
]);

interface SlashCandidate {
  readonly name: string;
  readonly nameLower: string;
  readonly label: string;
  readonly description: string | undefined;
}

function normalizeCommandName(name: string): string {
  return sanitizeSingleLine(name).replace(/^\/+/, "").trim();
}

function bareSlashRank(nameLower: string): number {
  return BARE_SLASH_PRIORITY.get(nameLower) ?? BARE_SLASH_PRIORITY.size;
}

function buildSlashCandidates(commands: readonly ScreenSlashCommand[]): SlashCandidate[] {
  const candidates: SlashCandidate[] = [];
  for (const cmd of commands) {
    const cleanName = normalizeCommandName(cmd.name);
    if (!cleanName) continue;
    const cleanDesc = cmd.description ? sanitizeSingleLine(cmd.description) : "";
    const cleanHint = cmd.argumentHint ? sanitizeSingleLine(cmd.argumentHint) : "";
    // Display short `/name` in the primary column and plain description in the aligned
    // secondary column (falling back to argumentHint only when description is absent).
    const description = cleanDesc || cleanHint || undefined;
    candidates.push({
      name: cleanName,
      nameLower: cleanName.toLowerCase(),
      label: `/${cleanName}`,
      description,
    });
  }
  return candidates;
}

function orderBareSlashCandidates(candidates: readonly SlashCandidate[]): SlashCandidate[] {
  return [...candidates].sort((a, b) => bareSlashRank(a.nameLower) - bareSlashRank(b.nameLower));
}

function filterSlashCandidates(
  candidates: readonly SlashCandidate[],
  query: string,
): SlashCandidate[] {
  const ordered = orderBareSlashCandidates(candidates);
  if (query.length === 0) return ordered;

  const queryLower = query.toLowerCase();
  const exact: SlashCandidate[] = [];
  const prefix: SlashCandidate[] = [];
  const rest: SlashCandidate[] = [];

  for (const candidate of ordered) {
    if (candidate.nameLower === queryLower) {
      exact.push(candidate);
    } else if (candidate.nameLower.startsWith(queryLower)) {
      prefix.push(candidate);
    } else {
      rest.push(candidate);
    }
  }

  const hasFuzzyToken = query
    .trim()
    .split(/[\s/]+/)
    .some((token) => token.length > 0);
  if (!hasFuzzyToken || rest.length === 0) {
    return [...exact, ...prefix];
  }

  const nameFuzzy = fuzzyFilter(rest, query, (c) => c.name);
  const nameFuzzySet = new Set(nameFuzzy);
  const descCandidates = rest.filter(
    (c): c is SlashCandidate & { readonly description: string } =>
      !nameFuzzySet.has(c) && c.description !== undefined,
  );
  const descFuzzy =
    descCandidates.length > 0 ? fuzzyFilter(descCandidates, query, (c) => c.description) : [];

  return [...exact, ...prefix, ...nameFuzzy, ...descFuzzy];
}

const TOKEN_DELIMITERS = new Set([" ", "\t", '"', "'", "="]);
const CJK_PUNCT = /[，．：；！？（）［］｛｝“”‘’…—]/;

function isDelimiter(ch: string | undefined): boolean {
  if (!ch) return true;
  return TOKEN_DELIMITERS.has(ch) || CJK_PUNCT.test(ch);
}

function findUnclosedQuoteStart(text: string): number | null {
  let inQuotes = false;
  let start = -1;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '"') {
      inQuotes = !inQuotes;
      if (inQuotes) start = i;
    }
  }
  return inQuotes ? start : null;
}

/**
 * Extract an active `@` token immediately preceding the cursor, supporting both
 * unquoted `@src/foo` and quoted `@"dir with spaces/foo"`.
 */
export function extractAtToken(textBeforeCursor: string): {
  readonly prefix: string;
  readonly query: string;
  readonly quoted: boolean;
} | null {
  const quoteStart = findUnclosedQuoteStart(textBeforeCursor);
  if (quoteStart !== null && quoteStart > 0 && textBeforeCursor[quoteStart - 1] === "@") {
    const beforeAt = textBeforeCursor[quoteStart - 2];
    if (isDelimiter(beforeAt)) {
      const prefix = textBeforeCursor.slice(quoteStart - 1);
      return { prefix, query: prefix.slice(2), quoted: true };
    }
  }

  let start = textBeforeCursor.length;
  while (start > 0 && !isDelimiter(textBeforeCursor[start - 1])) {
    start -= 1;
  }
  const token = textBeforeCursor.slice(start);
  if (!token.startsWith("@")) return null;
  return { prefix: token, query: token.slice(1), quoted: false };
}

function normalizeDisplayPath(relPath: string, isDirectory: boolean): string {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\.\/+/, "");
  if (isDirectory && !normalized.endsWith("/")) return `${normalized}/`;
  return normalized;
}

function formatAtCompletionValue(displayPath: string, quoted: boolean): string {
  const needsQuote = quoted || /[\s"'=]/.test(displayPath) || CJK_PUNCT.test(displayPath);
  return needsQuote ? `@"${displayPath}"` : `@${displayPath}`;
}

/**
 * Bounded, workspace-scoped local file listing. Never leaves `rootDir`, never resolves `~`,
 * skips ignored directories, and stops promptly when `signal` aborts.
 */
async function listLocalWorkspacePaths(
  rootDir: string,
  signal: AbortSignal,
): Promise<WorkspacePathEntry[]> {
  const resolvedRoot = path.resolve(rootDir);
  const results: WorkspacePathEntry[] = [];
  const queue: Array<{ abs: string; rel: string; depth: number }> = [
    { abs: resolvedRoot, rel: "", depth: 0 },
  ];

  while (queue.length > 0 && results.length < MAX_WALK_ENTRIES) {
    if (signal.aborted) return [];
    const current = queue.shift()!;
    let entries;
    try {
      entries = await readdir(current.abs, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (signal.aborted) return [];
      if (results.length >= MAX_WALK_ENTRIES) break;
      const isDir = entry.isDirectory();
      if (isDir && IGNORED_DIRS.has(entry.name)) continue;
      // Do not follow symlinks during directory walks so lookup stays strictly inside workspace.
      if (entry.isSymbolicLink()) continue;
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
      results.push({ path: normalizeDisplayPath(rel, isDir), isDirectory: isDir });
      if (isDir && current.depth + 1 < MAX_WALK_DEPTH) {
        queue.push({ abs: path.join(current.abs, entry.name), rel, depth: current.depth + 1 });
      }
    }
  }
  return results;
}

export interface PenguinAutocompleteOptions {
  readonly commands?: readonly ScreenSlashCommand[];
  readonly workspacePath?: string;
  readonly remote?: boolean;
  readonly workspacePathProvider?: WorkspacePathProvider;
}

/**
 * Autocomplete provider for Penguin TUI:
 * - `/` slash commands (plus optional per-command argument completions) on line 0
 * - `@` workspace paths (strictly local-only when `!remote`, or via caller-supplied
 *   `workspacePathProvider`; never scans local disk when `remote === true`)
 */
export class PenguinAutocompleteProvider implements AutocompleteProvider {
  readonly triggerCharacters = ["@"];
  private commands: readonly ScreenSlashCommand[];
  private workspacePath: string | undefined;
  private remote: boolean;
  private workspacePathProvider: WorkspacePathProvider | undefined;

  constructor(options: PenguinAutocompleteOptions = {}) {
    this.commands = options.commands ?? [];
    this.workspacePath = options.workspacePath;
    this.remote = options.remote === true;
    this.workspacePathProvider = options.workspacePathProvider;
  }

  setCommands(commands: readonly ScreenSlashCommand[]): void {
    this.commands = commands;
  }

  setWorkspace(workspace: { readonly path?: string; readonly remote?: boolean }): void {
    if (workspace.path !== undefined) this.workspacePath = workspace.path;
    if (workspace.remote !== undefined) this.remote = workspace.remote;
  }

  setWorkspacePathProvider(provider: WorkspacePathProvider | undefined): void {
    this.workspacePathProvider = provider;
  }

  shouldTriggerFileCompletion(lines: string[], cursorLine: number, cursorCol: number): boolean {
    const line = lines[cursorLine] ?? "";
    const before = line.slice(0, cursorCol);
    // Allow Tab completion inside a slash command argument or an `@` token.
    if (cursorLine === 0 && before.trimStart().startsWith("/") && before.includes(" ")) {
      return true;
    }
    return extractAtToken(before) !== null;
  }

  async getSuggestions(
    lines: string[],
    cursorLine: number,
    cursorCol: number,
    options: { signal: AbortSignal; force?: boolean },
  ): Promise<AutocompleteSuggestions | null> {
    if (options.signal.aborted) return null;
    const currentLine = lines[cursorLine] ?? "";
    const beforeCursor = currentLine.slice(0, cursorCol);

    // 1. `@` workspace path completion takes priority when actively typing an @token.
    const atToken = extractAtToken(beforeCursor);
    if (atToken !== null) {
      return this.getWorkspaceSuggestions(atToken, options.signal);
    }

    // 2. `/` slash command and command-argument completion (line 0 only).
    if (cursorLine === 0) {
      const trimmedLeft = beforeCursor.trimStart();
      if (trimmedLeft.startsWith("/")) {
        return this.getSlashSuggestions(trimmedLeft, options.signal);
      }
    }

    return null;
  }

  applyCompletion(
    lines: string[],
    cursorLine: number,
    cursorCol: number,
    item: AutocompleteItem,
    prefix: string,
  ): { lines: string[]; cursorLine: number; cursorCol: number } {
    const currentLine = lines[cursorLine] ?? "";
    const prefixStart = Math.max(0, cursorCol - prefix.length);
    const beforePrefix = currentLine.slice(0, prefixStart);
    const afterCursor = currentLine.slice(cursorCol);

    const isQuotedPrefix = prefix.startsWith('@"');
    const adjustedAfter =
      isQuotedPrefix && item.value.endsWith('"') && afterCursor.startsWith('"')
        ? afterCursor.slice(1)
        : afterCursor;

    const isSlashName =
      cursorLine === 0 &&
      prefix.startsWith("/") &&
      beforePrefix.trim() === "" &&
      !prefix.slice(1).includes("/");

    if (isSlashName) {
      const inserted = `/${item.value} `;
      const nextLines = [...lines];
      nextLines[cursorLine] = `${beforePrefix}${inserted}${adjustedAfter}`;
      return {
        lines: nextLines,
        cursorLine,
        cursorCol: beforePrefix.length + inserted.length,
      };
    }

    if (prefix.startsWith("@")) {
      const isDir = item.label.endsWith("/");
      const suffix = isDir ? "" : " ";
      const nextLines = [...lines];
      nextLines[cursorLine] = `${beforePrefix}${item.value}${suffix}${adjustedAfter}`;
      const cursorInsideQuote =
        isDir && item.value.endsWith('"') ? item.value.length - 1 : item.value.length;
      return {
        lines: nextLines,
        cursorLine,
        cursorCol: beforePrefix.length + cursorInsideQuote + suffix.length,
      };
    }

    const nextLines = [...lines];
    nextLines[cursorLine] = `${beforePrefix}${item.value}${adjustedAfter}`;
    return {
      lines: nextLines,
      cursorLine,
      cursorCol: beforePrefix.length + item.value.length,
    };
  }

  private async getSlashSuggestions(
    trimmedLeft: string,
    signal: AbortSignal,
  ): Promise<AutocompleteSuggestions | null> {
    if (this.commands.length === 0) return null;
    const spaceIndex = trimmedLeft.indexOf(" ");
    if (spaceIndex === -1) {
      const query = trimmedLeft.slice(1);
      if (query.includes("/")) return null;
      const candidates = buildSlashCandidates(this.commands);
      const matched = filterSlashCandidates(candidates, query);
      if (matched.length === 0) return null;
      return {
        prefix: trimmedLeft,
        items: matched.map((c) => ({
          value: c.name,
          label: c.label,
          ...(c.description ? { description: c.description } : {}),
        })),
      };
    }

    const commandName = trimmedLeft.slice(1, spaceIndex);
    if (!commandName) return null;
    const argPrefix = trimmedLeft.slice(spaceIndex + 1);
    const cmd = this.commands.find((entry) => normalizeCommandName(entry.name) === commandName);
    if (!cmd?.getArgumentCompletions) return null;
    const rawItems = await cmd.getArgumentCompletions(argPrefix);
    if (signal.aborted || !rawItems || rawItems.length === 0) return null;
    return {
      prefix: argPrefix,
      items: rawItems.slice(0, MAX_SUGGESTIONS).map((opt) => ({
        value: sanitizeSingleLine(opt.value),
        label: sanitizeSingleLine(opt.label ?? opt.value),
        ...(opt.description ? { description: sanitizeSingleLine(opt.description) } : {}),
      })),
    };
  }

  private async getWorkspaceSuggestions(
    token: { readonly prefix: string; readonly query: string; readonly quoted: boolean },
    signal: AbortSignal,
  ): Promise<AutocompleteSuggestions | null> {
    let entries: readonly WorkspacePathEntry[] | null = null;
    if (this.workspacePathProvider) {
      entries = await this.workspacePathProvider(token.query, signal);
    } else if (!this.remote && this.workspacePath) {
      // Strictly skip local filesystem traversal when connected to a remote workspace.
      entries = await listLocalWorkspacePaths(this.workspacePath, signal);
    } else {
      return null;
    }

    if (signal.aborted || !entries || entries.length === 0) return null;
    const sanitized = entries.map((entry) => {
      const cleanPath = normalizeDisplayPath(
        sanitizeSingleLine(entry.path),
        entry.isDirectory === true,
      );
      return {
        path: cleanPath,
        isDirectory: entry.isDirectory === true || cleanPath.endsWith("/"),
        ...(entry.description ? { description: sanitizeSingleLine(entry.description) } : {}),
      };
    });

    const filtered =
      token.query.length === 0
        ? sanitized
        : fuzzyFilter(sanitized, token.query, (entry) => entry.path);
    if (filtered.length === 0) return null;

    return {
      prefix: token.prefix,
      items: filtered.slice(0, MAX_SUGGESTIONS).map((entry) => ({
        value: formatAtCompletionValue(entry.path, token.quoted),
        label: entry.path,
        ...(entry.description ? { description: entry.description } : {}),
      })),
    };
  }
}
