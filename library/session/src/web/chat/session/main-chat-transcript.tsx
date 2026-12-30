import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  aggregateMemoryChanges,
  machineForSession,
  PageIdentity,
  sameMemoryChanges,
  sessionKnownHere,
  sessionUploads,
} from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";

import { buildInputHistory } from "../input-history";
import { buildOutline } from "../outline-model";
import { useDeletedMemories, useMemoryListing } from "../use-memory-listing";
import { isPanelOpen, panelDock } from "../../dock";
import { useReturnedMessages } from "../use-returned-messages";
import { useLeftFiles } from "../left-files";
import { useSessionDraft } from "../use-session-draft";
import { sessionDraftKey } from "../draft-cache";
import type { SendingMark } from "../draft-cache";
import { keepLeftWords, leftWordsOf } from "../../lib/leaving-session";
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

/** The conversation's stream, the draft of its message box, and what is read off its messages. */
export function useMainChatTranscript(scope: ReturnType<typeof useMainChatRouting>) {
  const { projectId, setTitle, routeSessionId, selected } = scope;

  const sessionId = selected?.sessionId ?? null;
  const scopeKey = JSON.stringify([projectId, scope.user?.userId, sessionId]);
  const owner = scope.scopedHost
    ? scope.scopedHost.machineId
    : sessionId
      ? (machineForSession(sessionId) ?? (sessionKnownHere(sessionId) ? null : undefined))
      : undefined;
  // A link can open the right Session before the list of machines says whose it is: the stream
  // stays then. A real move between two machines gets a new one.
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

  // With its machine away nothing is opened: the page shows the hub's copy meanwhile.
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
    selected?.lastActiveAt ?? null,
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
    typed,
    keep,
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

  // The older items before the live ones. On the older ones' identity too: they are put in at once
  // and the version moves later, and a render in between must not count them without having them.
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
  // The items change in place, so `version` keys what is made from them.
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
  /** What waits here is on the server alone and goes with the conversation: its words stay. */
  const queued = useRef<{ sessionId: string; items: { id: string; text: string }[] } | null>(null);
  /** Of these, the ones that came back into the box, which has their words, or aren't this person's. */
  const recalled = useRef(new Set<string>());
  const noteRecalled = useCallback((id: string) => void recalled.current.add(id), []);
  /** How the composer takes back what no run delivered. */
  const returned = useReturnedMessages(selected?.sessionId ?? null, takingBack, noteRecalled);
  useEffect(() => {
    if (hereId === null) return;
    const items = [...returnedSteering, ...pendingSteering, ...pendingFollowUps];
    queued.current = { sessionId: hereId, items };
  }, [hereId, returnedSteering, pendingSteering, pendingFollowUps]);
  const goneKey =
    scope.user && scope.goneSessionId
      ? sessionDraftKey(scope.user.userId, scope.goneSessionId)
      : null;
  /** What a conversation that has gone leaves unsent: the messages in its queue, then the box. */
  const typedText = useCallback(() => {
    const items = queued.current?.sessionId === scope.goneSessionId ? queued.current.items : [];
    const waiting = items.filter(({ id }) => !recalled.current.has(id)).map(({ text }) => text);
    const box = typed() || (goneKey === null ? "" : leftWordsOf(goneKey));
    return [...waiting, box].filter((words) => words.trim() !== "").join("\n\n");
  }, [scope.goneSessionId, goneKey, typed]);
  const keepTyped = useCallback(
    (text: string) => {
      queued.current = null;
      // Stored with the draft again, they are the window's to remember no longer.
      if (goneKey !== null) keepLeftWords(goneKey, "");
      keep(text);
    },
    [goneKey, keep],
  );
  const leftFiles = useLeftFiles(scope.goneSessionId);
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
  // On `loading` and the items too: they are there before the version moves on, and the count of
  // the turns before them has changed with them.
  const outline = useMemo(
    () => buildOutline(allItems),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stream.version, stream.loading, allItems, routeSessionId],
  );
  // The live model with the older items and their subagents, for the Agents panel: a row in an
  // older turn has to find its Task.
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
  // The memories changed in all Tasks on this page. A window that starts in the middle of a shard
  // doesn't know where the memories are, and gives none.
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
  // The same array while its content is the same: what reads it fetches anew when it changes, and a
  // version comes with every chunk.
  const memoryChangesRef = useRef(rawMemoryChanges);
  if (!sameMemoryChanges(memoryChangesRef.current, rawMemoryChanges)) {
    memoryChangesRef.current = rawMemoryChanges;
  }
  const sessionMemoryChanges = memoryChangesRef.current;
  // The Agent's memories, from the machine of the conversation, once the panel is open or something
  // changed here.
  const memoryListing = useMemoryListing(
    projectId,
    selected?.agentId ?? null,
    scope.pageMachineId,
    isPanelOpen("memory") || sessionMemoryChanges.length > 0,
    sessionMemoryChanges,
    sessionId,
  );
  const deletedMemoryKeys = useDeletedMemories(
    memoryListing,
    sessionMemoryChanges,
    scope.uiScopeKey,
    sessionId,
  );
  /** This conversation's card can't tell yet which of its memories are still there. */
  const memoryUnknown =
    sessionMemoryChanges.length > 0 && !memoryListing.settled && deletedMemoryKeys === undefined;
  // The message stream's scroll container, exposed by MessageStream for the outline's
  // jump/scrollspy (anchors are queried inside it, never document-wide).
  const streamScrollRef = useRef<HTMLDivElement | null>(null);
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
    typedText,
    keepTyped,
    markDraftSending,
    refuseDraft,
    loseDraftAnswer,
    messageKeyFor,
    isDraftOpen,
    returned,
    noteRecalled,
    ownUploads,
    unanswered,
    alreadySent,
    waitingHere,
    handedOn,
    sendWaiting,
    sendChecking,
    leftFiles,
    allItems,
    inputHistory,
    outline,
    panelModel,
    rawMemoryChanges,
    memoryChangesRef,
    sessionMemoryChanges,
    memoryListing,
    deletedMemoryKeys,
    memoryUnknown,
    streamScrollRef,
  };
}
