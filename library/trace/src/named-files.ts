/**
 * Which files the replies of a history window name, and which of them exist: sent beside the
 * window's records, so the conversation page has its file cards with the messages and asks nothing.
 *
 * What counts as a file name is the page's to say (library/session's web/chat/named-files.ts). Here
 * every inline code that could be one is looked at, under its own spelling; what the page wants to
 * know beyond that it asks.
 *
 * The look never holds the messages up. It takes `LOOK_TURNS` at most, newest reply first and a few
 * files at a time, so that a Workspace on a folder that hangs keeps no more than those waiting; what
 * is not known by then is left out. The limit counts turns of this process and not the clock: on a
 * busy computer the answers come late because the process rarely runs, and so do its turns.
 */
import path from "node:path";
import type { HistoryMessage, HistoryNamedFiles } from "./trace.js";

/** 100 ms on a computer that is not busy. */
const LOOK_TURNS = 10;
const TURN_MS = 10;
const LOOKS_AT_ONCE = 2;
/** Names looked at per window. */
const MOST_NAMES = 100;

/** `workspace-files-service`'s check: which of these files exist, none outside the Workspace. */
export interface WorkspaceLook {
  statExisting(workspace: string, rels: string[]): Promise<string[]>;
}

/** Inline code without spaces that ends like a file name, of the replies in these records, newest first. */
function namesIn(messages: readonly HistoryMessage[]): string[] {
  const names = new Set<string>();
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    const said = message.payload as { type?: string; role?: string; text?: unknown };
    // A subagent's records are its own conversation.
    if (message.origin?.length || said.type !== "text" || said.role !== "assistant") continue;
    if (typeof said.text !== "string") continue;
    for (const [, name] of said.text.matchAll(/`[ \t]*([^`\s]{1,200}\.[A-Za-z0-9]{1,8})[ \t]*`/g)) {
      names.add(name!);
      if (names.size === MOST_NAMES) return [...names];
    }
  }
  return [...names];
}

/** The files these records' replies name, as they are now; undefined when they name none. */
export async function lookAtNamedFiles(
  files: WorkspaceLook | undefined,
  workspace: string,
  messages: readonly HistoryMessage[],
): Promise<HistoryNamedFiles | undefined> {
  const names = files === undefined ? [] : namesIn(messages);
  if (files === undefined || names.length === 0) return undefined;
  const found: HistoryNamedFiles = { existing: [], missing: [] };
  let over = false;
  const lane = async (): Promise<void> => {
    for (let name = names.shift(); name !== undefined && !over; name = names.shift()) {
      const rel = path.isAbsolute(name) ? path.relative(workspace, name) : name;
      try {
        const exists = (await files.statExisting(workspace, [rel])).length > 0;
        if (!over) found[exists ? "existing" : "missing"].push(name);
      } catch {
        // Not known: the page asks.
      }
    }
  };
  const looked = Promise.all(Array.from({ length: LOOKS_AT_ONCE }, lane)).then(() => (over = true));
  for (let turn = 0; turn < LOOK_TURNS && !over; turn += 1) {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([looked, new Promise((next) => (timer = setTimeout(next, TURN_MS)))]);
    clearTimeout(timer);
  }
  over = true;
  return found;
}
