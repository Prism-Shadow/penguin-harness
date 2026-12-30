/**
 * The conversation of the page on screen, for React: which one it is, what it says now, and a render
 * when that changes. The conversation itself is in kept-conversations.ts.
 */
import { useEffect, useRef, useState } from "react";
import type { PendingSteeringInfo, SessionStatus } from "@prismshadow/penguin-server/api";
import { createStreamModel } from "@prismshadow/penguin-web/internal";
import type {
  ChatItem,
  NamedFilesReading,
  OlderHistoryState,
  PendingApproval,
  StreamModel,
  ThinkingItem,
  ToolCallItem,
  UnreadHistory,
  WaitingFollowUp,
} from "@prismshadow/penguin-web/internal";
import { isPanelOpen } from "../dock";
import {
  Conversation,
  conversationKey,
  dropKept,
  keptConversation,
  newState,
  takeKept,
} from "./kept-conversations";
import type { ConversationState } from "./kept-conversations";

export {
  evictParkedControllersForSession,
  isConversationKept,
  registerAppViewport,
} from "./kept-conversations";
export type {
  HistoryTransfer,
  OlderHistoryState,
  PendingApproval,
} from "@prismshadow/penguin-web/internal";

/** Fetches the whole of an item's folded values (see the stream controller's loadBodies). */
export interface ElidedBodies {
  load: (item: ToolCallItem | ThinkingItem) => void;
}

/** The least time between two renders of new text: each parses the reply again as it grows. */
const MODEL_INTERVAL_MS = 120;

/**
 * What the page draws. `sessionId` trails the hook's argument by a render after a switch: until then
 * everything here is still the other conversation's, and nothing may act on it as the new one's.
 */
export interface SessionStreamState extends Omit<ConversationState, "source" | "machineId"> {
  /** The machine that answered for the Session, also for a link opened ahead of the list. */
  historyMachineId: string | null;
  /** The newest window of messages, changed in place: `version` moves on with it. */
  model: StreamModel;
  version: number;
  /** The older windows read so far, oldest first; the transcript is these and then `model.items`. */
  prefixItems: readonly ChatItem[];
  /** The subagents' models of those windows (`model.subagents` has the newest window's). */
  prefixSubagents: ReadonlyMap<string, StreamModel>;
  /** How many outline entries come before the oldest window read. */
  outlineOffset: number;
  /** How the reading of older windows stands. */
  older: OlderHistoryState;
  /** Which of the files the window read last names exist, as the server said beside it. */
  namedFiles: NamedFilesReading | null;
  /** Reads the window before the oldest one. */
  loadOlder: () => void;
  /** Counts the times the stream opened while somebody needed to know: a reconnect asks again. */
  subscriptionGeneration?: number;
  /** Messages into the running Task that it has not taken yet: drawn at the end of the transcript. */
  pendingSteering: readonly PendingSteeringInfo[];
  /** This page took one of them back. */
  forgetSteering: (steerId: string) => void;
  /** Tasks waiting for the running one to end; empty on an old server, which tells only their count. */
  pendingFollowUps: readonly WaitingFollowUp[];
  /** By `approvalKey(origin, toolCallId)`, changed in place: `approvalsVersion` moves on with it. */
  pendingApprovals: ReadonlyMap<string, PendingApproval>;
  approvalsVersion: number;
  /** This page answers an approval: it is told as answered by hand. */
  markLocalDecision: (toolCallId: string) => void;
  /** That answer did not count: another came first, or it never arrived. */
  forgetLocalDecision: (origin: readonly string[], toolCallId: string) => void;
  /** Takes an approval out of the table before the server confirms it. */
  resolveApproval: (key: string, id: string | undefined) => void;
  /** The newest state could not be read; the transcript stays on screen (see UnreadHistory). */
  unread: UnreadHistory | null;
  /** Reads the history again after a failure (`error`). */
  retry: () => void;
  /** Opens the conversation anew, for a machine that is back. */
  reconnect: () => void;
  /** Nothing has been asked yet: its machine is known to be away (`hold`). */
  held: boolean;
  /** Reads the window the transcript waits for now, not at the next try. */
  retryNow: () => void;
  /** Unfolds an item's folded values: their whole text is fetched and put in place. */
  bodies: ElidedBodies;
}

const NONE: Pick<
  SessionStreamState,
  | "prefixItems"
  | "prefixSubagents"
  | "outlineOffset"
  | "older"
  | "namedFiles"
  | "pendingSteering"
  | "pendingFollowUps"
  | "pendingApprovals"
  | "unread"
> = {
  prefixItems: [],
  prefixSubagents: new Map(),
  outlineOffset: 0,
  older: {
    hasMore: false,
    loading: false,
    error: null,
    errorCause: null,
    beyondTail: false,
    rereads: 0,
    held: false,
  },
  namedFiles: null,
  pendingSteering: [],
  pendingFollowUps: [],
  pendingApprovals: new Map(),
  unread: null,
};

export function useSessionStream(
  sessionId: string | null,
  /** The list's word for how it runs, until the stream has said it. */
  initialStatus: SessionStatus,
  /** The server gave the Session a title. */
  onSessionTitle: (sessionId: string, title: string) => void,
  source: string,
  /** Its machine is known to be away: it isn't opened until this ends. One already open stays. */
  hold = false,
  /** When anything last happened in it, as the list knows: a kept one that is older is read anew. */
  lastActiveAt: string | number | null = null,
): SessionStreamState {
  const key = sessionId === null ? null : conversationKey(sessionId, source);
  const shown = useRef<Conversation | null>(null);
  const [empty] = useState(createStreamModel);
  const [version, setVersion] = useState(0);
  const [approvalsVersion, setApprovalsVersion] = useState(0);
  const [subscriptionGeneration, setSubscriptionGeneration] = useState(0);
  const [reconnects, setReconnects] = useState(0);
  // A conversation still in memory is drawn whole in the page's first frame.
  const [state, setState] = useState<ConversationState>(() => {
    const was = key === null || hold ? undefined : keptConversation(key);
    if (was && !was.state.loading && was.fresh(initialStatus, lastActiveAt)) return was.state;
    return { ...newState(sessionId, source, initialStatus), loading: true };
  });
  const latest = useRef({ onSessionTitle, lastActiveAt });
  latest.current = { onSessionTitle, lastActiveAt };
  const isOpen = shown.current?.key === key && !shown.current?.givenUp;
  const held = key !== null && hold && !isOpen;

  useEffect(() => {
    if (sessionId === null || key === null) {
      setState(newState(null, source, "idle"));
      return;
    }
    if (held) {
      dropKept(key);
      return;
    }
    let commit: { cancel: () => void } | null = null;
    let lastAt = 0;
    const render = () => {
      commit = null;
      lastAt = performance.now();
      setVersion((n) => n + 1);
    };
    const onModel = () => {
      if (commit !== null) return;
      const wait = lastAt + MODEL_INTERVAL_MS - performance.now();
      const id = wait > 0 ? window.setTimeout(render, wait) : requestAnimationFrame(render);
      commit = { cancel: () => (wait > 0 ? window.clearTimeout(id) : cancelAnimationFrame(id)) };
    };

    const kept = takeKept(key, initialStatus, latest.current.lastActiveAt);
    const machineId = state.sessionId === sessionId && state.source === source && state.machineId;
    const conversation =
      kept ??
      new Conversation(sessionId, source, {
        ...newState(sessionId, source, initialStatus),
        machineId: machineId || null,
      });
    shown.current = conversation;
    setState(conversation.state);
    // What a conversation at rest was drawn from stands; the messages of any other may have moved on.
    if (kept === null || kept.busy) {
      setVersion((n) => n + 1);
      setApprovalsVersion((n) => n + 1);
    }
    conversation.show({
      onState: setState,
      onModel,
      onApprovals: () => setApprovalsVersion((n) => n + 1),
      onTitle: (id, title) => latest.current.onSessionTitle(id, title),
      onOpen: () => {
        if (isPanelOpen("agents") || conversation.state.subagents.length > 0)
          setSubscriptionGeneration((n) => n + 1);
      },
    });
    // After the stream is asked for: what is written in between is in one of the two.
    if (kept === null) void conversation.controller.load();
    return () => {
      commit?.cancel();
      shown.current = null;
      conversation.leave(latest.current.lastActiveAt);
    };
    // What the list says of it is only for its first frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reconnects, held]);

  const [acts] = useState(() => {
    const now = () => shown.current?.controller;
    return {
      loadOlder: () => void now()?.loadOlder(),
      forgetSteering: (steerId: string) => now()?.forgetSteering(steerId),
      markLocalDecision: (toolCallId: string) => now()?.markLocalDecision(toolCallId),
      forgetLocalDecision: (origin: readonly string[], toolCallId: string) =>
        now()?.forgetLocalDecision(origin, toolCallId),
      resolveApproval: (approval: string, id: string | undefined) =>
        now()?.resolveApproval(approval, id),
      retry: () => void now()?.retry(),
      retryNow: () => now()?.retryNow(),
      reconnect: () => {
        const conversation = shown.current;
        if (conversation !== null) conversation.givenUp = true;
        setState((held) => ({ ...held, loading: true, error: null, errorCause: null }));
        setReconnects((n) => n + 1);
      },
      bodies: { load: (item: ToolCallItem | ThinkingItem) => now()?.loadBodies(item) },
    };
  });

  const isIts = state.sessionId === sessionId && state.source === source;
  // Before the effect has taken a kept one over, it is drawn from where it is kept.
  const controller = (
    shown.current ?? (key !== null && isIts && !state.loading ? keptConversation(key) : undefined)
  )?.controller;
  const { machineId, source: _source, ...told } = state;
  const { model, prefixItems, prefixSubagents, outlineOffset, older, namedFiles } = controller ?? {
    ...NONE,
    model: empty,
  };
  const { pendingSteering, pendingFollowUps, pendingApprovals, unread } = controller ?? NONE;
  return {
    ...told,
    ...acts,
    sessionId: state.source === source ? state.sessionId : null,
    loading: state.loading || (sessionId !== null && !isIts),
    historyMachineId: isIts ? machineId : null,
    held,
    model,
    version,
    prefixItems,
    prefixSubagents,
    outlineOffset,
    older,
    namedFiles,
    pendingSteering,
    pendingFollowUps,
    pendingApprovals,
    approvalsVersion,
    subscriptionGeneration,
    unread,
  };
}
