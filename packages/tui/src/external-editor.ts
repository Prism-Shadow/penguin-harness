/**
 * External editor support (`Ctrl+G`): writes the current draft to a temporary file, runs
 * `$VISUAL` or `$EDITOR` with inherited stdio while the TUI screen is suspended, reads back
 * the edited content, and cleans up the temporary file.
 */
import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type ExternalEditorResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: "missing_editor" | "failed"; readonly detail?: string };

export interface ExternalEditorOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly spawn?: (
    command: string,
    args: readonly string[],
    options: SpawnSyncOptions,
  ) => SpawnSyncReturns<Buffer>;
}

/** Splits an editor command string (e.g. `code --wait` or `"my editor" --flag`) into argv tokens. */
export function splitEditorCommand(raw: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (quote !== null) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

/** Runs `$VISUAL` / `$EDITOR` synchronously on a temporary file holding `draft`. */
export function editDraftInExternalEditor(
  draft: string,
  options: ExternalEditorOptions = {},
): ExternalEditorResult {
  const env = options.env ?? process.env;
  const rawCommand = env.VISUAL?.trim() || env.EDITOR?.trim() || "";
  if (rawCommand.length === 0) {
    return { ok: false, reason: "missing_editor" };
  }
  const parts = splitEditorCommand(rawCommand);
  const binary = parts[0];
  if (!binary) {
    return { ok: false, reason: "missing_editor" };
  }
  const args = parts.slice(1);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-tui-draft-"));
  const filePath = path.join(dir, "draft.md");
  try {
    fs.writeFileSync(filePath, draft, "utf8");
    const runSpawn = options.spawn ?? spawnSync;
    const result = runSpawn(binary, [...args, filePath], { stdio: "inherit", env });
    if (result.error) {
      return { ok: false, reason: "failed", detail: result.error.message };
    }
    if (result.signal) {
      return { ok: false, reason: "failed", detail: `terminated by signal ${result.signal}` };
    }
    if (result.status !== 0) {
      return {
        ok: false,
        reason: "failed",
        detail:
          typeof result.status === "number"
            ? `exit code ${result.status}`
            : "exited without status",
      };
    }
    const edited = fs.readFileSync(filePath, "utf8").replace(/\r\n?/g, "\n");
    return { ok: true, text: edited };
  } catch (err) {
    return {
      ok: false,
      reason: "failed",
      detail: err instanceof Error ? err.message : String(err),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
