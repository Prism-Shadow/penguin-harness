import type { CommandContext, StricliProcess } from "@stricli/core";
import type { GenIfacesHost } from "./gen-ifaces/types.js";

/** Dependency-injected execution context shared by `penguin-kit` commands. */
export interface PenguinKitContext extends CommandContext {
  readonly process: StricliProcess;
  readonly host: GenIfacesHost;
}

/** Returned/thrown by a command for CLI usage errors (maps to POSIX exit code 2). */
export class UsageError extends Error {}

/** Stricli flag parser that rejects empty strings while preserving the raw string value. */
export function nonEmptyString(input: string): string {
  if (input.length === 0) throw new Error("value cannot be empty");
  return input;
}
