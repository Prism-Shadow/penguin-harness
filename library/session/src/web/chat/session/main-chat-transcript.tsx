import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  aggregateMemoryChanges,
  machineForSession,
  PageIdentity,
  sameMemoryChanges,
  sessionKnownHere,
  sessionUploads,
} from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";

import { useOutlineRailFit } from "../conversation-outline";
import { buildInputHistory } from "../input-history";
import { buildOutline } from "../outline-model";
import { useMemoryListing } from "../use-memory-listing";
import { deletedChangeKeys } from "../memory-nav";
import { isPanelOpen, panelDock } from "../../dock";
import { useReturnedMessages } from "../use-returned-messages";
import { useSessionDraft } from "../use-session-draft";
import type { SendingMark } from "../draft-cache";
import {
  arrivedHere,
  followSend,
  isUnderWay,
  landedAt,
  reachesBack,
  whereArrived,
  type Fate,
} from "../sent-draft";
import { useMachineHold, useOfflineSessionHistory } from "../offline-session-history";
import { useSessionStream } from "../use-session-stream";
import type { useMainChatRouting } from "./main-chat-routing";

/** Exact consecutive main ChatPage statements 62..75; called once, in original order. */
export function useMainChatTranscript(scope: ReturnType<typeof useMainChatRouting>) {
  const { projectId, setTitle, routeSessionId, selected } = scope;

  const sessionId = selected?.sessionId ?? null;
  const scopeKey = JSON.stringify([projectId, scope.user?.userId, sessionId]);
  const owner = scope.scopedHost
    ? scope.scopedHost.machineId
    : sessionId
      ? (machineForSession(sessionId) ?? (sessionKnownHere(sessionId) ? null : undefined))
      : undefined;
  // A deep link can already be reading the right Session through the hub before
  // the machine list supplies its owner. Keep that stream and its mounted composer.
  // An actual move between two confirmed owners gets fresh history and subscriptions.
  const route = useRef({ scopeKey, owner, generation: 0 });
  const previous = route.current;
  if (previous.scopeKey !== scopeKey) {
    route.current = { scopeKey, owner, generation: 0 };
  } else if (owner !== undefined && previous.owner !== owner) {
    route.current = {
      scopeKey,
      owner,
      generation: previous.generation + (previous.owner === undefined ? 0 : 1),
    };
  }

  // A conversation whose machine the machines account reads as away opens nothing until it is
  // back: the offline view shows the hub's cached copy meanwhile, and no read retries against a
  // machine known to be down.
  const hold = useMachineHold(
    projectId,
    scope.user?.userId ?? null,
    sessionId,
    scope.offlineOwner?.machineId ?? null,
  );
  // No handler for the sub-session registration the parent's channel announces: a subagent
  // Session is in no list (its parent's Agent panel opens it), so nothing here has to refresh.
  const stream = useSessionStream(
    sessionId,
    selected?.status ?? "idle",
    setTitle,
    JSON.stringify([scopeKey, route.current.generation]),
    hold,
  );

  // The message box's draft, by Session: its text, what is staged, its skills.
  const {
    initial: sessionDraft,
    onTextChange: onDraftTextChange,
    onHandoffTargetChange: onDraftHandoffChange,
    onPendingModelChange: onDraftPendingModelChange,
    onSkillsChange: onDraftSkillsChange,
    discard: discardSessionDraft,
    markSending: markDraftSending,
    refuse: refuseDraft,
    loseAnswer: loseDraftAnswer,
    keyFor: messageKeyFor,
    unanswered: lostMessage,
    isAnother,
    isOpen: isDraftOpen,
    typed: typedText,
    keep: keepTyped,
    ...takingBack
    // A conversation that has gone keeps its draft: its page offers what was typed in it.
  } = useSessionDraft(
    scope.scopedHost?.isolatedDraft ? null : (selected?.sessionId ?? scope.goneSessionId),
  );
  // The page of a conversation that has gone stays, wherever a message of it may have arrived.
  const unanswered = selected ? lostMessage : null;

  // A page beside a tool has a text of its own (`isolatedDraft`), so it has files of its own too.
  const ownPage = useContext(PageIdentity)?.id;
  const userId = scope.user?.userId;
  const ownUploads = useMemo(
    () =>
      scope.scopedHost?.isolatedDraft && userId && sessionId && ownPage
        ? sessionUploads(userId, sessionId, ownPage)
        : undefined,
    [scope.scopedHost?.isolatedDraft, userId, sessionId, ownPage],
  );

  // The rendered transcript: backfilled older windows (frozen items, negative ids) ahead
  // of the live tail model's items. Keyed on the prefix's identity as well as the stream
  // version: the controller prepends synchronously and its repaint signal is throttled, so
  // a render forced by anything else in between must not pair the NEW prepend count (read
  // live below) with the OLD item list — the stream would anchor against a layout that has
  // not changed yet and leave the commit that does change it unanchored.
  const allItems = useMemo(
    () =>
      stream.prefixItems.length > 0
        ? [...stream.prefixItems, ...stream.model.items]
        : stream.model.items,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stream.version, stream.prefixItems, routeSessionId],
  );

  const offlineId = selected?.sessionId ?? routeSessionId;
  const offlineHistory = useOfflineSessionHistory(
    projectId,
    scope.user?.userId ?? null,
    !scope.draft && !scope.archivedRow && offlineId && !scope.isSessionDeleted(offlineId)
      ? offlineId
      : null,
    stream,
    allItems,
    scope.offlineOwner,
  );
  // Derivations over the stream items (the model mutates in place, so `version` — its own
  // repaint signal — keys the memos; the session id covers a switch racing a same-valued
  // version): the composer's ↑/↓ recall list and the left outline's entries. Both read the
  // LOADED transcript (prefix included), so backfilling extends recall and the index alike.
  const inputHistory = useMemo(
    () => buildInputHistory(allItems),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stream.version, routeSessionId],
  );
  // What became of a message whose answer this page has not heard: as its send ends, when it was
  // sent here and the conversation was left and opened again since, else as the server has it now.
  const [found, setFound] = useState<{ mark: SendingMark; fate: Fate } | null>(null);
  const hereId = selected?.sessionId ?? null;
  const { pendingSteering, pendingFollowUps, returnedSteering } = stream;
  /** What the server holds for the run. */
  const waitingHere = useMemo(
    () => [...pendingSteering, ...pendingFollowUps, ...returnedSteering],
    [pendingSteering, pendingFollowUps, returnedSteering],
  );
  /** How the composer takes back what no run delivered. */
  const returned = useReturnedMessages(selected?.sessionId ?? null, takingBack);
  /** Its words are to be seen here: the server is asked again, whatever it said before. */
  const seenHere = useMemo(
    () => unanswered !== null && arrivedHere(unanswered, allItems, waitingHere),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [unanswered, stream.version, routeSessionId, waitingHere],
  );
  useEffect(() => {
    if (unanswered === null) return undefined;
    let current = true;
    const release = followSend(unanswered);
    void whereArrived(unanswered, hereId, () => current).then((fate) => {
      if (current) setFound({ mark: unanswered, fate });
    });
    return () => {
      current = false;
      release();
    };
  }, [unanswered, hereId, seenHere]);
  const fate = found !== null && found.mark === unanswered ? found.fate : null;
  const landed = landedAt(fate);
  // Handed to another Agent or model, it began a conversation of its own, and the person goes on
  // there (main-chat-composer.tsx). Posted here, it leaves the composer (chat-input.tsx).
  const handedOn = unanswered?.body === undefined ? landed : null;
  const alreadySent = useMemo(
    () =>
      unanswered?.body !== undefined &&
      (landed !== null ||
        // Of the same words sent twice, the server knows which: one of them can be on its way from
        // the waiting messages to the transcript right now, and be counted in both.
        ((fate === "unknown" || (fate === null && !unanswered.already)) && seenHere))
        ? unanswered
        : null,
    [unanswered, landed, fate, seenHere],
  );
  // Posted here and unknown to the server: it may lie above the loaded part, which is read back to
  // it. If that fails the text stays in the box.
  const { older, loadOlder } = stream;
  const lookingBack =
    unanswered?.body !== undefined &&
    fate === "unknown" &&
    alreadySent === null &&
    !stream.loading &&
    older.hasMore &&
    older.error === null &&
    !reachesBack(unanswered, allItems);
  useEffect(() => {
    if (lookingBack && !older.loading) loadOlder();
  }, [lookingBack, older.loading, loadOlder, stream.version]);
  // Until somebody can say, it is not sent again. Other words written over a message that is still
  // going from here are another one, and wait for nothing.
  const asking =
    unanswered !== null &&
    fate === null &&
    !(isAnother && unanswered.body !== undefined && isUnderWay(unanswered)) &&
    (unanswered.to !== undefined || unanswered.body !== undefined || isUnderWay(unanswered));
  const sendWaiting = asking || lookingBack;
  /** What Send waits for then: whether the last message arrived, not for that one to go. */
  const sendChecking = sendWaiting && !isUnderWay(unanswered);
  const outline = useMemo(
    () => buildOutline(allItems),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stream.version, routeSessionId],
  );
  // The subagents panel's model view: the live model, with backfilled windows' items and
  // nested subagent models merged in — a chip clicked on a backfilled turn must still
  // resolve its historical Task slice and child conversation. Scalar fields snapshot per
  // version, which is exactly as fresh as everything else the panel renders.
  const panelModel = useMemo<StreamModel>(
    () =>
      stream.prefixItems.length > 0 || stream.prefixSubagents.size > 0
        ? {
            ...stream.model,
            items: [...allItems],
            subagents: new Map([...stream.prefixSubagents, ...stream.model.subagents]),
          }
        : stream.model,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stream.version, routeSessionId],
  );
  // This conversation's memory changes, aggregated across every visible Task for the Memory
  // panel and the card (version keys the memo like panelModel). Backfilled windows are read
  // here too, but each builds its own model, and a model derives rows only once a session_meta
  // has told it where the Memory root is — so a window that starts mid-shard contributes none
  // (see collectTaskMemoryChanges).
  const rawMemoryChanges = useMemo(
    () =>
      aggregateMemoryChanges(
        allItems.flatMap((it) =>
          it.kind === "task_stats" && it.memoryChanges !== undefined ? [it.memoryChanges] : [],
        ),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stream.version, routeSessionId],
  );
  // Identity-stable view of the rows: the memo above re-derives on EVERY streamed message
  // (version bumps per tick), but downstream effects — the listing fetch, the detail
  // refetch — and memos key on the array's identity. Keeping the previous reference while
  // the content is unchanged is what stops the Memory panel flashing during a streaming
  // reply; only a settled Task that actually changed memory swaps it.
  const memoryChangesRef = useRef(rawMemoryChanges);
  if (!sameMemoryChanges(memoryChangesRef.current, rawMemoryChanges)) {
    memoryChangesRef.current = rawMemoryChanges;
  }
  const sessionMemoryChanges = memoryChangesRef.current;
  // The Agent's memory listing, fetched once the Memory panel is open here — as its own tab
  // (its body is mounted even behind another tab) or as the Memory tool beside the Session —
  // or this conversation has changes to mark; shared by the Memory panel and the card's
  // deleted-row marking. Read from the machine the conversation is on: its Agent is that
  // machine's, and so is its memory.
  const memoryListing = useMemoryListing(
    projectId,
    selected?.agentId ?? null,
    scope.pageMachineId,
    isPanelOpen("memory") || sessionMemoryChanges.length > 0,
    sessionMemoryChanges,
    sessionId,
  );
  // Changed files the loaded listing no longer carries: the card drops those rows
  // (undefined while the listing hasn't loaded — "unknown" must not read as "deleted").
  const deletedMemoryKeys = useMemo(
    () =>
      deletedChangeKeys(
        memoryListing.settled ? memoryListing.scopes : null,
        sessionMemoryChanges,
      ) ?? undefined,
    [memoryListing.settled, memoryListing.scopes, sessionMemoryChanges],
  );
  // The message stream's scroll container, exposed by MessageStream for the outline's
  // jump/scrollspy (anchors are queried inside it, never document-wide).
  const streamScrollRef = useRef<HTMLDivElement | null>(null);
  // Which outline shape fits: the gutter tick rail, or (exactly when it can't show —
  // phones without hover, and any window whose gutter a docked panel ate) the toolbar's
  // dropdown index button.
  const railFit = useOutlineRailFit(streamScrollRef, stream.version, stream.loading);
  return {
    ...scope,
    offlineHistory,
    stream,
    sessionDraft,
    onDraftTextChange,
    onDraftHandoffChange,
    onDraftPendingModelChange,
    onDraftSkillsChange,
    discardSessionDraft,
    markDraftSending,
    refuseDraft,
    loseDraftAnswer,
    messageKeyFor,
    isDraftOpen,
    returned,
    ownUploads,
    unanswered,
    alreadySent,
    waitingHere,
    handedOn,
    sendWaiting,
    sendChecking,
    typedText,
    keepTyped,
    allItems,
    inputHistory,
    outline,
    panelModel,
    rawMemoryChanges,
    memoryChangesRef,
    sessionMemoryChanges,
    memoryListing,
    deletedMemoryKeys,
    streamScrollRef,
    railFit,
  };
}
