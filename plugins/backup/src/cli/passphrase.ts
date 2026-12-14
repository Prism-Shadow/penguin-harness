/**
 * The passphrase `penguin backup --secrets` and `penguin backup schedule set --secrets` encrypt
 * under: from `--passphrase-file`, PENGUIN_BACKUP_PASSPHRASE, or a prompt that does not echo,
 * asked twice. Never from an argument, which other users of the computer could read.
 */
import fs from "node:fs";
import { promptPassword } from "@prismshadow/penguin-library-auth/cli";
import { terminalInput } from "@prismshadow/penguin-library-cli/console-input";
import type { BackupMessages } from "./backup.messages.js";

/** A problem with what was typed, reported like any other error. */
export class BackupUsageError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function ask(prompt: string): Promise<string> {
  const input = terminalInput();
  try {
    return await promptPassword(prompt, input.stream);
  } finally {
    input.release();
  }
}

/** The passphrase: from the file, the environment, or asked twice. */
export async function passphraseFor(
  passphraseFile: string | undefined,
  t: BackupMessages,
): Promise<string> {
  let value: string | undefined;
  if (passphraseFile !== undefined) {
    value = fs.readFileSync(passphraseFile, "utf8").replace(/\r?\n$/, "");
  } else if ((process.env.PENGUIN_BACKUP_PASSPHRASE ?? "") !== "") {
    value = process.env.PENGUIN_BACKUP_PASSPHRASE;
  } else {
    if (process.stdin.isTTY !== true) {
      throw new BackupUsageError("passphrase_required", t.backup.passphraseNeeded);
    }
    const first = await ask(t.backup.passphrasePrompt);
    if (first === "") throw new BackupUsageError("passphrase_required", t.backup.passphraseEmpty);
    const again = await ask(t.backup.passphraseAgain);
    if (again !== first)
      throw new BackupUsageError("passphrase_mismatch", t.backup.passphraseMismatch);
    return first;
  }
  if (value === undefined || value === "") {
    throw new BackupUsageError("passphrase_required", t.backup.passphraseEmpty);
  }
  return value;
}
