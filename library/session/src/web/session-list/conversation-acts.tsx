/**
 * What a person can do with one conversation, for every surface that lists conversations: the
 * sidebar's rows, the search's results. `run` hands `conversationMenu` its acts, and works on a
 * conversation the sidebar has not loaded or one of another Project; an act that cannot work on
 * the conversation is left out, so its menu has no entry for it.
 *
 * The dialogs (rename, remote control, the question before a deletion) belong to the surface that
 * calls the hook: it renders `dialogs` somewhere that outlives the menu and the list the menu was
 * opened from. They hold their own state, so opening one renders nothing of that surface.
 */
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { useNavigate } from "react-router";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  S,
  api,
  copyAndSay,
  failureNode,
  forgetKeptFiles,
  forgetSession,
  getLatestPageWorkspace,
  loadSessionOrder,
  offerUndo,
  removeFromSessionOrder,
  saveSessionOrder,
  sessionFilesDraft,
  sessionWork,
  showDeletionLeftovers,
  toastApiError,
  toastFailure,
  toldFailure,
  useAuth,
  useConversationId,
  useProject,
  useSessionsStore,
} from "@prismshadow/penguin-web/internal";
import type { OpenPage, SessionRowAction } from "@prismshadow/penguin-web/internal";
import { MessagingBindingModal } from "@prismshadow/penguin-web/internal-hub";

import {
  DRAFT_SESSION_ID,
  clearDraft,
  findForkPosition,
  loadDraft,
  sessionDraftKey,
} from "../chat";
import { AFTER_DELETE, keepLeftWords, leaveSession, pathAfterDelete } from "../lib/leaving-session";
import { releaseSessionCache } from "../lib/session-cache-release";
import { ConfirmDelete, Linger, RenameDialog } from "./session-dialogs";
import { startNewChat, type NewChatPlace } from "./start-new-chat";
import { pinnedSessionsOf, setPinnedSessions, toggleSessionPin } from "./use-pinned-sessions";
import { removePinnedSession } from "./pinned-sessions";

/** Where the acts run: the account, the open Project and conversation, and the lists to keep in step. */
export interface ActPlace extends Omit<NewChatPlace, "pages"> {
  store: ReturnType<typeof useSessionsStore>;
  activeSessionId: string | null;
}

export interface ConversationActOptions {
  /** The dialog the act opened has closed, its motion over. */
  onClosed?: () => void;
  /** The conversation is about to leave the lists by this act: archived, or deleted. */
  onStart?: () => void;
  /** The server refused what `onStart` announced: the conversation stays. */
  onRefused?: () => void;
  /** The server took the change: the conversation's new row, or null once it is deleted. */
  onChanged?: (row: SessionInfo | null) => void;
}

/**
 * Puts a changed row back in the list if the list holds it. One it does not hold (found by a
 * search, or another Project's) is not put in: the list would count it a second time.
 */
function keepInStep({ store }: ActPlace, row: SessionInfo): void {
  const list = store?.getState();
  if (list?.sessions.some((held) => held.sessionId === row.sessionId)) list.replace(row);
}

/**
 * Archive: persists immediately and moves the row out of the list in place. Archiving the
 * conversation on screen leaves it for a new chat, as the New chat button does — it is filed away,
 * not something to read on; only its URL, opened again later, shows the archived stub. It asks
 * nothing first and stops nothing: one line says where the row went and what still goes on in it,
 * and offers to undo it.
 *
 * `at` is read when the server has answered and when it is undone: a person who has opened
 * something else by then stays there.
 */
export async function archiveConversation(
  at: { readonly current: ActPlace },
  s: SessionInfo,
  { onStart, onRefused, onChanged }: ConversationActOptions = {},
): Promise<void> {
  onStart?.();
  try {
    const res = await api.patchSession(s.sessionId, { archived: true });
    releaseSessionCache(s.sessionId);
    const place = at.current;
    // Leave first, so the page never paints the stub for the row it is about to drop.
    const wasOpen = place.activeSessionId === s.sessionId;
    if (wasOpen) startNewChat({ ...place, pages: getLatestPageWorkspace() });
    keepInStep(place, res.session);
    onChanged?.(res.session);
    const going = sessionWork(res.session)?.kind;
    const said =
      going === undefined
        ? S.chat.sessionArchived
        : going === "approvals"
          ? S.chat.sessionArchivedWaiting
          : S.chat.sessionArchivedRunning;
    offerUndo(said, async () => {
      const back = await api.patchSession(s.sessionId, { archived: false });
      const now = at.current;
      keepInStep(now, back.session);
      onChanged?.(back.session);
      // Back from the new chat that took its place.
      if (wasOpen && now.activeSessionId === DRAFT_SESSION_ID) show(now, s.sessionId);
    });
  } catch (e) {
    onRefused?.();
    toastApiError(e);
  }
}

/** Copies the conversation up to its last finished reply into a new one, and opens it. */
async function forkConversation(place: ActPlace, s: SessionInfo): Promise<void> {
  try {
    const position = await findForkPosition(s.sessionId, (item) => item.forkable === true);
    if (position === undefined) {
      toastFailure(
        toldFailure(S.chat.forkSessionNothing, {
          what: "a conversation could not be forked: it has no finished reply",
          detail: null,
        }),
      );
      return;
    }
    const created = await api.forkSession(s.sessionId, { position });
    place.store?.getState().add(created.session);
    show(place, created.session.sessionId);
  } catch (e) {
    toastApiError(e);
  }
}

/** Deletes the conversation and everything this browser kept of it. Rejects when the server refused. */
export async function deleteConversation(
  place: ActPlace,
  target: SessionInfo,
  { onStart, onChanged }: ConversationActOptions = {},
): Promise<void> {
  const wasOpen = place.activeSessionId === target.sessionId;
  const stay = wasOpen ? leaveSession(target.sessionId) : undefined;
  const answer = await api.deleteSession(target.sessionId).catch((e: unknown) => {
    stay?.();
    throw e;
  });
  onStart?.();
  releaseSessionCache(target.sessionId);
  // remove() also tombstones the id (see the store's isDeleted), which is what keeps the
  // chat page from re-fetching the Session it is still routed at during the frames before
  // the navigate() below lands; leaveSession() keeps it as it is for those frames. Ordering the
  // two is deliberately NOT the mechanism: the list lives in a zustand store whose updates are
  // not subject to React's transition lanes, so scheduling tricks here cannot be relied on to
  // sequence them, and the server's announcement can come before its answer.
  const list = place.store?.getState();
  const held = list?.sessions.some((s) => s.sessionId === target.sessionId) ?? false;
  list?.remove(target.sessionId);
  // The totals count a row the list does not hold, and only a new read takes it out of them.
  if (!held && target.projectId === place.projectId) void list?.reload();
  // The session is gone, so clear its input draft too (no orphaned keys left in localStorage; keys are scoped per user, #68).
  if (place.user) {
    const draftKey = sessionDraftKey(place.user.userId, target.sessionId);
    keepLeftWords(draftKey, loadDraft(draftKey).text ?? "");
    clearDraft(draftKey);
    forgetKeptFiles(sessionFilesDraft(place.user.userId, target.sessionId));
  }
  // Prune its pin and its place in the manual orders as well.
  setPinnedSessions(
    target.projectId,
    removePinnedSession(pinnedSessionsOf(target.projectId), target.sessionId),
  );
  for (const mode of ["workspace", "agent", "time"] as const) {
    const order = loadSessionOrder(target.projectId, mode);
    const pruned = removeFromSessionOrder(order, target.sessionId);
    if (pruned !== order) saveSessionOrder(target.projectId, mode, pruned);
  }
  forgetSession(target.projectId, target.sessionId);
  onChanged?.(null);
  // Deleted, and what it left on disk (if anything) is named for a person to remove.
  showDeletionLeftovers("session", answer);
  // The deleted conversation was the one open: on to the next one.
  if (wasOpen) {
    const path = pathAfterDelete(place.store?.getState().sessions ?? [], target);
    place.navigate(path, { state: AFTER_DELETE });
  }
}

function show({ navigate, onNavigate }: ActPlace, sessionId: string): void {
  navigate(`/chat/${sessionId}`);
  onNavigate?.();
}

/** Opens the conversation in a window of its own, where this page can. */
function separate({ onNavigate }: ActPlace, s: SessionInfo): void {
  const workspace = getLatestPageWorkspace();
  if (!workspace) return;
  const id = "chat:" + s.sessionId;
  const page: OpenPage = workspace.layout.pages.find((entry) => entry.id === id) ?? {
    id,
    kind: "session",
    title: s.title ?? S.chat.defaultSessionTitle,
    path: "/chat/" + encodeURIComponent(s.sessionId),
  };
  workspace.separate(page);
  onNavigate?.();
}

/** The one dialog asked for, and what the caller wants to hear of it. */
interface Ask {
  kind: "rename" | "messaging" | "delete";
  session: SessionInfo;
  options: ConversationActOptions;
}
type Desk = StoreApi<{ ask: Ask | null }>;

function ConversationDialogs({ desk, place }: { desk: Desk; place: RefObject<ActPlace> }) {
  const ask = useStore(desk, (state) => state.ask);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const of = (kind: Ask["kind"]) => (ask?.kind === kind ? ask : null);
  const close = () => {
    setError(null);
    desk.setState({ ask: null });
  };

  const rename = async ({ session, options }: Ask, title: string) => {
    setBusy(true);
    setError(null);
    try {
      const { session: row } = await api.patchSession(session.sessionId, { title });
      keepInStep(place.current, row);
      options.onChanged?.(row);
      close();
    } catch (e) {
      setError(failureNode(e, { what: "a conversation could not be renamed" }));
    } finally {
      setBusy(false);
    }
  };
  const remove = async ({ session, options }: Ask) => {
    setBusy(true);
    try {
      await deleteConversation(place.current, session, options);
      close();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  const messaging = of("messaging");
  return (
    <>
      <Linger value={of("rename")}>
        {(asked, isOpen, closed) => (
          <RenameDialog
            key={asked.session.sessionId}
            id="rename-session"
            open={isOpen}
            onClosed={() => {
              closed();
              asked.options.onClosed?.();
            }}
            title={S.chat.renameSession}
            label={S.chat.renameSessionLabel}
            name={asked.session.title ?? ""}
            maxLength={120}
            needsName
            busy={busy}
            error={error}
            onRename={(title) => void rename(asked, title)}
            onEdit={() => setError(null)}
            onClose={close}
          />
        )}
      </Linger>
      <Linger value={of("delete")}>
        {(asked, isOpen, closed) => (
          <ConfirmDelete
            open={isOpen}
            onClosed={() => {
              closed();
              asked.options.onClosed?.();
            }}
            title={S.chat.deleteSession}
            body={S.chat.deleteSessionConfirm(asked.session.title ?? S.chat.defaultSessionTitle)}
            busy={busy}
            onClose={close}
            onConfirm={() => void remove(asked)}
          />
        )}
      </Linger>
      {/* The row's mark updates in place from the dialog's own save or unbind. */}
      {messaging && (
        <MessagingBindingModal
          sessionId={messaging.session.sessionId}
          onClose={() => {
            close();
            messaging.options.onClosed?.();
          }}
          onChanged={(sessionId, channel) => {
            const held = place.current.store
              ?.getState()
              .sessions.find((x) => x.sessionId === sessionId);
            const row = { ...(held ?? messaging.session) };
            if (channel !== null) row.messagingChannel = channel;
            else delete row.messagingChannel;
            keepInStep(place.current, row);
            messaging.options.onChanged?.(row);
          }}
        />
      )}
    </>
  );
}

export interface ConversationActs {
  /** The acts on `session`, for `conversationMenu`'s `run`. One function for the hook's lifetime. */
  run: (
    session: SessionInfo,
    options?: ConversationActOptions,
  ) => Partial<Record<SessionRowAction, () => void>>;
  /** What the acts ask in: render it where it stays mounted after the menu and its list are gone. */
  dialogs: ReactNode;
}

/** The acts on a conversation and their dialogs. `onNavigate` runs after an act opened a page. */
export function useConversationActs(onNavigate?: () => void): ConversationActs {
  const place = useRef<ActPlace>(null as unknown as ActPlace);
  const { currentProject, setCurrentAgentId } = useProject();
  place.current = {
    navigate: useNavigate(),
    user: useAuth().user,
    projectId: currentProject?.projectId ?? null,
    setCurrentAgentId,
    onNavigate,
    store: useSessionsStore(),
    activeSessionId: useConversationId(),
  };
  const [desk] = useState<Desk>(() => createStore(() => ({ ask: null })));
  const [run] = useState(() => (session: SessionInfo, options: ConversationActOptions = {}) => {
    const ask = (kind: Ask["kind"]) => () => desk.setState({ ask: { kind, session, options } });
    const here = session.projectId === place.current.projectId;
    return {
      ...(getLatestPageWorkspace() ? { separate: () => separate(place.current, session) } : {}),
      rename: ask("rename"),
      messaging: ask("messaging"),
      // The copy opens as a row of this Project's list.
      ...(here ? { fork: () => void forkConversation(place.current, session) } : {}),
      copy: () => void copyAndSay(session.sessionId),
      // An archived conversation is in no list a pin would order.
      ...(session.archived
        ? {}
        : {
            pin: () => toggleSessionPin(session.projectId, session.sessionId),
            archive: () => void archiveConversation(place, session, options),
          }),
      delete: ask("delete"),
    };
  });
  return { run, dialogs: <ConversationDialogs desk={desk} place={place} /> };
}
