/**
 * A command a reader runs from a reply, where the Agent of the conversation runs its own
 * (`ChatModule.replyTerminals`, PRFC-0060; the server's half is ../commands.ts). The screen is
 * drawn by whoever draws the reply; here are the terminal behind it, its connection and its end.
 *
 * Nothing here starts a command but `start`, and that only while the browser says the reader
 * has just clicked or pressed a key: not a reply that arrives, a reload, or a message of a page
 * shown inside one.
 */
import type {
  ReplyTerminalEnd,
  ReplyTerminalEvents,
  ReplyTerminalRun,
  ReplyTerminals,
} from "@prismshadow/penguin-web-plugin";
import {
  HttpStatusError,
  S,
  fetchJson,
  probeJson,
  rememberTerminalMachine,
  terminalFailureText,
  terminalUrl,
} from "@prismshadow/penguin-web/internal";
import { TerminalConnection } from "./terminal-connection";
import { TerminalOpcode, encodeFrame, encodeResize } from "./terminal-frames";
import { openTerminalStream } from "./terminal-stream";
import { streamUrl, type TerminalInfo } from "./terminal-view";

interface FoundCommand {
  terminal: TerminalInfo | null;
  /** Its screen is still there to be shown. */
  screen: boolean;
}

interface Size {
  columns: number;
  rows: number;
}

const COMMANDS = "/api/terminals/commands";
const LOOK_UP_MS = 5_000;

/** The terminal keeps a signal apart from a code; a program stopped by one was stopped. */
function endOf(exit: { exitCode: number; signal: number | null }): ReplyTerminalEnd {
  return exit.signal ? { reason: "stopped", code: null } : { reason: "exit", code: exit.exitCode };
}

/** The server's refusal in the reader's words. */
function readable(err: unknown): Error {
  // No such route: the machine the conversation is on runs an older version.
  if (err instanceof HttpStatusError && err.status === 404 && err.code === undefined) {
    return new Error(S.terminal.commandsUnsupported);
  }
  return new Error(terminalFailureText(err));
}

export const commandRuns: ReplyTerminals = ({
  sessionId,
  machineId,
  userId,
  place,
  note,
  replyKey,
}) => {
  const nameOf = (key: string): string => `${replyKey}#${key}`;
  const lookUp = (key: string): Promise<FoundCommand> =>
    fetchJson<FoundCommand>(
      `${COMMANDS}?${new URLSearchParams({ sessionId, key: nameOf(key) })}`,
      // Whoever shows the command waits for this before it can be run.
      { signal: AbortSignal.timeout(LOOK_UP_MS) },
      machineId,
    );

  /** Follows a terminal until it ends or nobody looks. */
  function follow(
    terminal: TerminalInfo,
    key: string,
    on: ReplyTerminalEvents,
    started?: Size,
  ): ReplyTerminalRun {
    const { id } = terminal;
    rememberTerminalMachine(id, machineId);
    let size = started;
    let told = started;
    let over = false;
    const end = (how: ReplyTerminalEnd): void => {
      if (over) return;
      over = true;
      connection.stop();
      on.end(how);
    };
    const tellSize = (): void => {
      if (size === undefined || size === told || !connection.connected) return;
      told = size;
      connection.send(encodeResize(size.columns, size.rows, "claim"));
    };
    /** The terminal is gone: the server may still know how the command ended. */
    const gone = async (): Promise<false> => {
      const found = await lookUp(key);
      const exit = found.terminal?.id === id ? found.terminal.exit : null;
      if (exit) end(endOf(exit));
      return false;
    };
    const connection = new TerminalConnection({
      first: () => Promise.resolve(id),
      recheck: async () =>
        (await probeJson<TerminalInfo>(`/api/terminals/${encodeURIComponent(id)}`)) !== null ||
        gone(),
      open: (_, handlers) => {
        told = size;
        return openTerminalStream(
          streamUrl(id, size?.columns ?? NaN, size?.rows ?? NaN, userId),
          handlers,
        );
      },
      onFrame: (frame, parsed) => {
        if (over) return;
        if (frame.opcode === TerminalOpcode.Output || frame.opcode === TerminalOpcode.Restore) {
          on.output(frame.text);
          parsed?.();
          tellSize();
        } else if (frame.opcode === TerminalOpcode.Exit) {
          end(endOf(JSON.parse(frame.text) as { exitCode: number; signal: number | null }));
        }
      },
      onStatus: (status) => {
        if (status === "error") end({ reason: "lost", code: null });
      },
    });
    connection.start();
    return {
      command: terminal.command ?? "",
      write: (data) => {
        if (!over) connection.send(encodeFrame(TerminalOpcode.Input, data));
      },
      resize: (columns, rows) => {
        if (size?.columns === columns && size.rows === rows) return;
        size = { columns, rows };
        tellSize();
      },
      stop: () => {
        void fetch(terminalUrl(`/api/terminals/${encodeURIComponent(id)}`), {
          method: "DELETE",
          credentials: "same-origin",
        }).catch(() => {});
      },
      leave: () => {
        over = true;
        connection.stop();
      },
    };
  }

  return {
    place,
    ...(note !== undefined ? { note } : {}),
    async start(command, { key, columns, rows }, on) {
      // Absent in an older browser, where the click that led here is all there is to go by.
      if ((navigator.userActivation as UserActivation | undefined)?.isActive === false) {
        throw new Error(S.terminal.commandNeedsClick);
      }
      const terminal = await fetchJson<TerminalInfo>(
        COMMANDS,
        {
          method: "POST",
          body: JSON.stringify({ sessionId, key: nameOf(key), command, cols: columns, rows }),
        },
        machineId,
      ).catch((err: unknown) => {
        throw readable(err);
      });
      return follow(terminal, key, on, { columns, rows });
    },
    async find(key, on) {
      // A server too old for it, or out of reach, has nothing to show.
      const found = await lookUp(key).catch(() => null);
      const terminal = found?.terminal ?? null;
      if (terminal === null) return null;
      if (found!.screen || !terminal.exit) return follow(terminal, key, on);
      const end = endOf(terminal.exit);
      queueMicrotask(() => on.end(end));
      const nothing = (): void => {};
      return {
        command: terminal.command ?? "",
        write: nothing,
        resize: nothing,
        stop: nothing,
        leave: nothing,
      };
    },
  };
};
