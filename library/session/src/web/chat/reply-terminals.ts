/**
 * The terminal a reader runs a command in from a reply (`ChatModule.replyTerminals`, PRFC-0060).
 * The chat knows no terminal: the module that serves them contributes one, and the chat says for
 * which conversation and which reply. A conversation has one only where it is open to answer:
 * not in a draft, an archived one's stub, a subagent's replies or a Trace.
 */
import { useCallback, useRef } from "react";
import type { ReplyTerminal, ReplyTerminals } from "@prismshadow/penguin-web-plugin";
import { S, isTempWorkspace, machineForSession, useAuth } from "@prismshadow/penguin-web/internal";
import type { SessionSandbox } from "../../contract";
import { useMachineAlias } from "./history-loading";

let terminals: ReplyTerminals | undefined;

/** The chat module's side: who gives a reply its terminal. */
export function setReplyTerminals(next: ReplyTerminals | undefined): void {
  terminals = next;
}

/** What a sign-in meets in the conversation's sandbox, before the reader has typed it in vain. */
function sandboxNote({ mode, network }: Pick<SessionSandbox, "mode" | "network">): string {
  const offline = network === "open" ? [] : [S.chat.commandOffline];
  const files =
    mode === "read-only"
      ? [S.chat.commandReadOnly]
      : mode === "workspace-write"
        ? [S.chat.commandHomeReadOnly]
        : [];
  return [...offline, ...files].join(" ");
}

/** The open conversation's terminals by the name of the reply; each stays the same while the page shows it. */
export function useReplyTerminals(
  session: { sessionId: string; workspace: string; sandbox: SessionSandbox } | null,
): (replyKey: string) => ReplyTerminal | undefined {
  const userId = useAuth().user?.userId;
  const sessionId = session?.sessionId;
  const machineId = sessionId === undefined ? null : machineForSession(sessionId);
  const { alias, known } = useMachineAlias(machineId);
  const workspace = session?.workspace ?? "";
  const folder = isTempWorkspace(workspace) ? S.chat.commandTempFolder : workspace;
  const place = machineId === null ? folder : S.chat.commandPlace(folder, alias ?? machineId);
  const note = session === null ? "" : sandboxNote(session.sandbox);
  const of = JSON.stringify([userId, sessionId, place, note]);
  const kept = useRef({ of, byReply: new Map<string, ReplyTerminal>() });
  return useCallback(
    (replyKey) => {
      if (terminals === undefined || !userId || !sessionId || !known || replyKey === "") {
        return undefined;
      }
      if (kept.current.of !== of) kept.current = { of, byReply: new Map() };
      const { byReply } = kept.current;
      let terminal = byReply.get(replyKey);
      if (terminal === undefined) {
        terminal = terminals({
          sessionId,
          machineId,
          userId,
          place,
          replyKey,
          ...(note !== "" ? { note } : {}),
        });
        byReply.set(replyKey, terminal);
      }
      return terminal;
    },
    [of, userId, sessionId, machineId, known, place, note],
  );
}
