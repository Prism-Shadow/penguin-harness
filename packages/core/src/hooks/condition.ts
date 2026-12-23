/**
 * A hook command's `when` (HookCondition in plugin/library.ts): what must hold for its script to be
 * started at all. The harness checks it itself, so a hook that nearly always has nothing to do
 * costs a file lookup instead of a process.
 *
 * It only ever saves a start, so doubt means the script runs, as it does without a `when`: a value
 * that does not read, a condition this version does not know, a lookup that fails for any reason
 * but the file not being there. The script therefore still checks its own state.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { HookCondition } from "../plugin/library.js";

/** Whether `rel` names something inside a directory on every platform: relative, "/"-separated, no empty, "." or ".." segment. */
function staysInside(rel: string): boolean {
  return (
    !rel.includes("\\") &&
    !/^[A-Za-z]:/.test(rel) &&
    rel.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")
  );
}

/**
 * Checks a manifest's `when` and hands it on as it came, with the conditions this version does not
 * know: a plugin's install writes them for the Agent, and a later version may know them. `problem`
 * says what is wrong with a value that does not read; each reader decides what that costs.
 */
export function readHookCondition(value: unknown): { when?: HookCondition; problem?: string } {
  if (value === undefined) return {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { problem: "must be an object" };
  }
  const { scratchpad_file: file } = value as Record<string, unknown>;
  if (file !== undefined && (typeof file !== "string" || !staysInside(file))) {
    return {
      problem: 'scratchpad_file must be a "/"-separated path inside the scratchpad directory',
    };
  }
  return { when: value as HookCondition };
}

/** Whether a command may start now. Ask right before starting it: the file may be a moment old. */
export async function hookConditionHolds(
  when: HookCondition | undefined,
  scratchpadDir: string | undefined,
): Promise<boolean> {
  if (when?.scratchpad_file === undefined || scratchpadDir === undefined) return true;
  try {
    await fs.stat(path.join(scratchpadDir, when.scratchpad_file));
    return true;
  } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    return code !== "ENOENT" && code !== "ENOTDIR";
  }
}
