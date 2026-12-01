/**
 * A conversation on a machine that cannot be reached: what the machines module contributes to
 * the chat page's conversation views (ChatModule.offlineHistory) — whether its reads wait for
 * the machine (useHold), the offline view the page shows while they do (useOfflineSessionHistory,
 * with the machine's state on a cover over the input box, machine-cover.tsx), and the machine's
 * standing while a read stands still (useServerStanding, the could-not-load and transfer rows'
 * machine half).
 *
 * The offline view shows when the machine is known to be down — the machines account reads it as
 * away (the conversation's reads are then held and never open: the stream's `hold`), or the hub's
 * read says it holds no connection — and when the read gave up on it, its retries spent with
 * nothing moving (`machine_unreachable`). It goes back to the live transcript on its own, on what
 * the machines account pushes and never on a timer: the account reading the machine as connected
 * again, or, after a read gave up while the connection was held, the machine's API socket coming
 * up again. The copy it stands in with — the hub's cached messages, or the transcript already on
 * screen — is the page's to render; the view carries it as data.
 */
import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  createStreamModel,
  machineForSession,
  openHistoryStream,
  pushMessages,
  readHistory,
  seedHistoryWindow,
  S,
  type ChatItem,
} from "@prismshadow/penguin-web/internal";
import { useMachines } from "./machines-account";
import type {
  ChatConversationViews,
  ChatOfflineRead,
  ChatOfflineView,
  ChatServerStanding,
} from "@prismshadow/penguin-web-plugin";
import { navigate } from "@prismshadow/penguin-web-plugin";

import { HistoryMachineRetry } from "./history-machine-retry";
import { listedAway, machineAway, stoppedWaiting, type StoppedReason } from "./machine-away";
import { MachineCover, type MachineCoverReading } from "./machine-cover";

type Copy = { items: readonly ChatItem[] } | "miss" | "failed";
interface Reading {
  key: string;
  copy: Copy;
}

/**
 * Whether a conversation's reads wait for its machine (the stream's `hold`): the machines
 * account lists the machine it is on and reads it as away, which is also what shows the offline
 * view below — the two read one account, so a held conversation always has the view in its
 * place. `owner`: the machine a deep link was routed to before the sidebar knows the Session.
 */
export function useMachineHold(
  projectId: string | null,
  userId: string | null,
  sessionId: string | null,
  owner: string | null,
): boolean {
  const machines = useMachines();
  const machineId =
    sessionId && projectId && userId ? (machineForSession(sessionId) ?? owner) : null;
  return machineId !== null && listedAway(machines.state, machines.settled, machineId);
}

export function useOfflineSessionHistory(
  projectId: string | null,
  userId: string | null,
  sessionId: string | null,
  read: ChatOfflineRead,
  items: readonly ChatItem[],
  owner?: { machineId: string; alias: string } | null,
): ChatOfflineView<ChatItem> | null {
  const machines = useMachines();
  const ownStream = sessionId !== null && read.sessionId === sessionId;
  const machineId = sessionId
    ? (machineForSession(sessionId) ??
      (ownStream ? read.machineId : null) ??
      owner?.machineId ??
      null)
    : null;
  const machine = machineId
    ? machines.state?.machines.find((m) => !m.local && m.machineId === machineId)
    : null;
  const machineStatus = machineId ? machineAway(machines.state, machines.settled, machineId) : null;
  const directoryAway = !!machine && machineStatus !== null;
  const connected = !!machine?.connection && !directoryAway;
  const key = JSON.stringify([projectId, userId, machineId, sessionId]);
  // The read gave up on the machine: its retries ran out with nothing moving.
  const stopped: StoppedReason | null = ownStream ? stoppedWaiting(read.failureCause) : null;
  // A slow or unknown machine is not evidence of a broken connection. A hub waiting on
  // SSH can also confirm a disconnect before the machine list next updates.
  const away =
    directoryAway ||
    (!!owner && !machine) ||
    (!!machineId && ownStream && read.waitingReason === "not_connected") ||
    (!!machineId && stopped !== null);
  const live = !read.loading && !read.failed;
  const ready = ownStream && live;
  const heldItems = ready ? items : null;
  const [reading, setReading] = useState<Reading | null>(null);
  const lastAway = useRef<string | null>(null);
  const reconnect = read.reconnect;
  const held = ownStream && read.held;

  useEffect(() => {
    if (directoryAway) {
      // Reads the hold never let open need nothing reopened: the hold lifting opens them.
      lastAway.current = held ? null : key;
    } else if (connected && lastAway.current === key) {
      lastAway.current = null;
      // Reopen both history and the live subscription. The remote may have changed its
      // messages, running task or outstanding approvals while it was unreachable.
      reconnect();
    } else if (lastAway.current !== key) {
      lastAway.current = null;
    }
  }, [key, directoryAway, connected, reconnect, held]);

  // A read that gave up while the machines account still reads the machine as connected (the
  // connection held, its server out of reach) has no reconnect to wait for: what it waits for is
  // the machine's API socket coming up again, which the account pushes. Read again once per time
  // it comes up after the give-up — a socket already up when the read gave up is not news.
  const socket = machine?.socket ?? null;
  const socketUp = socket?.state === "connected" ? socket.since : null;
  const stoppedAt = useRef<{ key: string; socketUp: string | null } | null>(null);
  const retry = read.retry;
  useEffect(() => {
    if (stopped === null) {
      stoppedAt.current = null;
      return;
    }
    const seen = stoppedAt.current;
    if (seen === null || seen.key !== key) {
      stoppedAt.current = { key, socketUp };
      return;
    }
    // Away in the account: its reconnect, above, reopens everything.
    if (directoryAway || socketUp === null || socketUp === seen.socketUp) return;
    stoppedAt.current = { key, socketUp };
    retry();
  }, [key, stopped, socketUp, directoryAway, retry]);

  useEffect(() => {
    if (!away || !sessionId || !machineId || !userId || !projectId) return;
    if (heldItems) {
      setReading({ key, copy: { items: heldItems } });
      return;
    }
    let current = true;
    const requested = readHistory(
      (query, handlers) =>
        openHistoryStream(
          sessionId,
          query,
          handlers,
          machine ? machineId : machineForSession(sessionId),
        ),
      { kind: "cached" },
      {
        onWindow(window) {
          if (!current) return;
          const model = createStreamModel();
          if (window.page) seedHistoryWindow(model, window.page, sessionId);
          pushMessages(model, window.messages, Date.now(), window.serverNowMs);
          setReading({ key, copy: { items: model.items } });
        },
        onError(_message, error) {
          if (current)
            setReading({
              key,
              copy:
                error instanceof ApiError && error.code === "history_cache_miss"
                  ? "miss"
                  : "failed",
            });
        },
      },
    );
    return () => {
      current = false;
      requested.close();
    };
  }, [key, away, sessionId, machineId, userId, projectId, heldItems]);

  const justReconnected = connected && lastAway.current === key;
  useEffect(() => {
    if (
      !justReconnected &&
      connected &&
      !away &&
      ready &&
      reading?.key === key &&
      lastAway.current !== key
    ) {
      setReading(null);
    }
  }, [key, justReconnected, connected, away, ready, reading]);

  const copy = reading?.key === key ? reading.copy : null;
  const returning = connected && (justReconnected || !ownStream || read.loading);
  if (!userId || !projectId || !machineId) return null;
  if (!away && !(returning && copy && typeof copy === "object" && !read.failed)) return null;
  const shown: Copy | null = away && ready ? { items } : copy;
  // What the composer's cover is told: the live read showing means the transcript on screen is
  // not the copy.
  const coverReading: MachineCoverReading = {
    alias: machine?.alias ?? owner?.alias ?? machineId,
    connected: !away,
    /** The machines account's reading of the machine while it is away; null otherwise. */
    away: away ? machineStatus : null,
    /**
     * The read gave up on a machine the account does not read as away: why, and the one Retry
     * (a single attempt — the hub retries a machine it gave up on no further).
     */
    stopped:
      away && !directoryAway && stopped !== null ? { reason: stopped, onRetry: read.retry } : null,
    cached: !live && shown !== null && typeof shown === "object",
  };
  return {
    alias: coverReading.alias,
    connected: !away,
    copy: shown && typeof shown === "object" ? shown.items : shown,
    cover: (drafted: boolean) => (
      <MachineCover projectId={projectId} reading={coverReading} drafted={drafted} />
    ),
  };
}

/**
 * The machine's standing while a conversation's history read stands still: the one sentence for
 * it, and its own retry row — what the transfer row and the could-not-load notice show of the
 * machine, read exactly as the Machines page reads it; null while nothing is known to be wrong
 * with the machine. Its hint, recovery press and details title are the machine's own wording for
 * the notice the page stands the standing in (ChatServerStanding).
 */
export function useServerStanding(
  projectId: string | null,
  machineId: string | null,
): ChatServerStanding | null {
  const machines = useMachines();
  if (machineId === null) return null;
  const away = machineAway(machines.state, machines.settled, machineId);
  if (away === null) return null;
  return {
    headline: away.headline,
    retry: away.retry !== null ? <HistoryMachineRetry projectId={projectId} away={away} /> : null,
    hint: S.chat.machineAway.hint,
    action: {
      label: S.chat.machineAway.openMachines,
      onClick: () => navigate("/machines"),
    },
    details: S.chat.machineAway.details,
  };
}

/** The machines' conversation views, as the chat page's `offlineHistory` slot takes them. */
export const machineConversationViews: ChatConversationViews<ChatItem> = {
  useHold: useMachineHold,
  useOfflineView: useOfflineSessionHistory,
  useStanding: useServerStanding,
};
