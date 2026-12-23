import {
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  PageIdentity,
  S,
  createDeferredAction,
  filesScopeKey,
  machineForSession,
  scoped,
  sessionAppPair,
  useDocumentTitle,
  useMachineModels,
  usePageWorkspace,
  usePaneFocus,
  withPick,
  type DeferredActionController,
  type MemoryLocateTarget,
} from "@prismshadow/penguin-web/internal";
import * as api from "@prismshadow/penguin-web/internal";
import {
  discardPrefetchToken,
  prefetchWorkspaceFile,
} from "@prismshadow/penguin-library-workspace/web/files/files-prefetch";
import { deleteFilesViewSnapshot } from "@prismshadow/penguin-library-workspace/web/files/files-view-state";
import { subscribeTerminals, terminalApiSupported } from "@prismshadow/penguin-web/internal-hub";

import { DRAFT_SESSION_ID, parkedDraftIdOf } from "../draft-sessions";
import {
  heldRouteSession,
  resolveRoutedSession,
  routedView,
  sessionProbeKey,
} from "../session-project";
import {
  currentDockScope,
  setDockConversation,
  dockVersion,
  isPanelOpen,
  openPanel,
  panelDock,
  subscribeDock,
} from "../../dock";
import {
  ensureSessionUiSnapshot,
  getSessionReleaseGen,
  readSessionUiSnapshot,
} from "../session-ui-state";
import { cameAfterDelete, isLeaving, leftSession } from "../../lib/leaving-session";
import type { useMainChatInputs } from "./main-chat-inputs";

/** Exact consecutive main ChatPage statements 26..61; called once, in original order. */
export function useMainChatRouting(scope: ReturnType<typeof useMainChatInputs>) {
  const { location, params, projectId, agentId, sessions, isSessionDeleted, permissionPick } =
    scope;

  const paneFocused = usePaneFocus();
  const routeSessionId = params.sessionId ?? null;
  const workspace = usePageWorkspace();
  const slot = useContext(PageIdentity);
  const scopedHost = slot?.sessionHost;
  const hostsAppPanel =
    !!workspace?.current &&
    sessionAppPair(workspace.layout)?.session.id === (slot?.id ?? "chat:" + routeSessionId);
  // The docks on screen are this page's: it has the focus, or a page in its own dock has it, as
  // after a reload with that page in front.
  const ownsDocks = paneFocused || hostsAppPanel;
  // The docks' arrangement lives in the dock store (features/dock) — tabs, active tab,
  // sizes, all global and persisted. This page re-renders on any dock change and owns only
  // the stream-driven JUMP COMMANDS the panel bodies consume: each is a fresh object per
  // call (identity-compared, so repeating the same jump still re-triggers the view's
  // effect), and each resets on a Session switch because it pointed into the old session's
  // stream. The tabs themselves deliberately survive the switch — the panels re-bind to
  // the conversation on screen.
  useSyncExternalStore(subscribeDock, dockVersion);
  // Keeps the terminal list fresh while a conversation is on screen — which is also how the
  // page learns whether this server serves terminals at all (the terminal panel's `offered`).
  useSyncExternalStore(subscribeTerminals, terminalApiSupported);
  const uiScopeKey = workspace ? `${workspace.accountScope}:${workspace.scope}` : null;
  const savedPanels =
    uiScopeKey && routeSessionId
      ? readSessionUiSnapshot(uiScopeKey, routeSessionId)?.panels
      : undefined;
  /** Workspace tab: locate this file in the tree (a message file card's click, or a reply's link to a file). */
  const [fileOpenRequest, setFileOpenRequest] = useState<{ path: string } | null>(
    () => savedPanels?.fileOpenRequest ?? null,
  );
  /**
   * Brings the Workspace tab up on a Workspace-relative path. Both callers have already
   * normalized the text they hold (toWorkspaceRelative strips an absolute prefix and converts
   * Windows separators). Stable on purpose: every link rendered in the transcript reads it
   * through context, so a fresh function per render would re-render them all on every frame.
   */
  const fileOpenDeferredRef = useRef<DeferredActionController | null>(null);
  if (fileOpenDeferredRef.current === null) {
    fileOpenDeferredRef.current = createDeferredAction(startTransition);
  }
  const pendingFilePrefetchRef = useRef<object | null>(null);
  const cancelFileOpen = useCallback(() => {
    if (pendingFilePrefetchRef.current !== null) {
      discardPrefetchToken(pendingFilePrefetchRef.current);
      pendingFilePrefetchRef.current = null;
    }
    fileOpenDeferredRef.current?.cancel();
  }, []);
  useEffect(() => () => cancelFileOpen(), [cancelFileOpen]);
  const fileOpenTargetRef = useRef({
    sessionId: routeSessionId,
    machineId: scopedHost?.machineId,
  });
  fileOpenTargetRef.current = {
    sessionId: routeSessionId,
    machineId: scopedHost?.machineId,
  };
  const openWorkspaceFile = useCallback((path: string) => {
    // Overlap read-only dir/file HTTP I/O with Frame 1 paint without touching React state
    // on the click event itself (keeping responseMs ~7 ms and avoiding a ChatPage re-render).
    // Tag the prefetch with this click's exact `req` object so an unconsumed prefetch can never
    // be reused by a later click.
    if (pendingFilePrefetchRef.current !== null) {
      discardPrefetchToken(pendingFilePrefetchRef.current);
      pendingFilePrefetchRef.current = null;
    }
    const req = { path };
    const { sessionId: sid, machineId } = fileOpenTargetRef.current;
    if (sid) {
      pendingFilePrefetchRef.current = req;
      prefetchWorkspaceFile({ kind: "session", sessionId: sid, machineId }, path, req);
    }
    fileOpenDeferredRef.current!.schedule(() => {
      if (pendingFilePrefetchRef.current === req) pendingFilePrefetchRef.current = null;
      openPanel("workspace");
      setFileOpenRequest(req);
    });
  }, []);
  /** Memory tab: land on this memory's detail (a card row), or the list (null target). */
  const [memoryRequest, setMemoryRequest] = useState<{
    target: MemoryLocateTarget | null;
  } | null>(() => savedPanels?.memoryRequest ?? null);
  /** Agents tab: select this child conversation (a subagent chip's click; the chain ends with the child's own id). */
  const [subagentFocus, setSubagentFocus] = useState<{
    sessionId: string;
    origin: string[];
  } | null>(() => savedPanels?.subagentFocus ?? null);
  /**
   * Which Task's topology the agents tab displays. Null = the LATEST Task; a chip click
   * pins the graph to the Task containing that chip instead — `anchorSessionId` is the
   * clicked child's TOP-LEVEL ancestor, which the view resolves to its Task slice.
   */
  const [subagentTaskScope, setSubagentTaskScope] = useState<{
    anchorSessionId: string;
  } | null>(() => savedPanels?.subagentTaskScope ?? null);
  const prevRouteSessionRef = useRef(routeSessionId);
  useEffect(() => {
    if (prevRouteSessionRef.current === routeSessionId) return;
    prevRouteSessionRef.current = routeSessionId;
    cancelFileOpen();
    const nextPanels =
      uiScopeKey && routeSessionId
        ? readSessionUiSnapshot(uiScopeKey, routeSessionId)?.panels
        : undefined;
    setFileOpenRequest(nextPanels?.fileOpenRequest ?? null);
    setMemoryRequest(nextPanels?.memoryRequest ?? null);
    setSubagentFocus(nextPanels?.subagentFocus ?? null);
    setSubagentTaskScope(nextPanels?.subagentTaskScope ?? null);
  }, [routeSessionId, uiScopeKey, cancelFileOpen]);
  const mountReleaseGenRef = useRef<{ id: string | null; gen: number }>({
    id: routeSessionId,
    gen: getSessionReleaseGen(routeSessionId),
  });
  if (mountReleaseGenRef.current.id !== routeSessionId) {
    mountReleaseGenRef.current = {
      id: routeSessionId,
      gen: getSessionReleaseGen(routeSessionId),
    };
  }
  // Persist open panel jump/focus commands so evicted sessions rebuild them identically on reopen.
  useEffect(() => {
    if (!uiScopeKey || !routeSessionId) return;
    if (getSessionReleaseGen(routeSessionId) !== mountReleaseGenRef.current.gen) return;
    const hasAny =
      fileOpenRequest !== null ||
      memoryRequest !== null ||
      subagentFocus !== null ||
      subagentTaskScope !== null;
    if (!hasAny) {
      const existing = readSessionUiSnapshot(uiScopeKey, routeSessionId);
      if (existing) existing.panels = {};
      return;
    }
    const snap = ensureSessionUiSnapshot(uiScopeKey, routeSessionId);
    if (!snap) return;
    snap.panels = { fileOpenRequest, memoryRequest, subagentFocus, subagentTaskScope };
  }, [
    uiScopeKey,
    routeSessionId,
    fileOpenRequest,
    memoryRequest,
    subagentFocus,
    subagentTaskScope,
  ]);
  // Parked draft conversations (`/chat/draft-…`) render the same DraftView as `/chat/new`,
  // just bound to their own stored entry — every "this is a draft, not a Session" branch
  // below treats the two alike.
  const parkedDraftId = parkedDraftIdOf(routeSessionId);
  const draft = routeSessionId === DRAFT_SESSION_ID || parkedDraftId !== null;
  /**
   * The folder the draft has picked, and its machine — what the dock's Files panel browses
   * while there is no Session to address it by. Null for a temporary Workspace, which has no
   * directory until the first message makes one.
   */
  const [draftWorkspace, setDraftWorkspace] = useState<{
    path: string;
    machineId: string | null;
  } | null>(null);
  // A command also resets when its panel's TAB closes: the tab body unmounts with the tab,
  // so a re-added tab is a fresh mount that would otherwise replay the stale command —
  // reopening the Workspace would re-locate a long-clicked file, and reopening the agents
  // tab would come back pinned to an old Task instead of the latest.
  // Keep deps strictly `[dockScopeMatches, workspaceTabExists]` (reading target metadata via ref)
  // because `openBesideSession()` attaches `scopedHost` (`machineId: undefined -> null`) on the
  // same render as `setFileOpenRequest()` while `isPanelOpen("workspace")` is still false.
  const dockScopeMatches = routeSessionId === null || currentDockScope() === routeSessionId;
  const workspaceTabExists = isPanelOpen("workspace");
  const memoryTabExists = isPanelOpen("memory");
  const agentsTabExists = isPanelOpen("agents");
  const workspaceCloseTargetRef = useRef({
    uiScopeKey,
    routeSessionId,
    machineId: scopedHost?.machineId,
    draft,
    projectId,
    draftWorkspace,
  });
  workspaceCloseTargetRef.current = {
    uiScopeKey,
    routeSessionId,
    machineId: scopedHost?.machineId,
    draft,
    projectId,
    draftWorkspace,
  };
  useEffect(() => {
    if (dockScopeMatches && !workspaceTabExists) {
      setFileOpenRequest(null);
      const target = workspaceCloseTargetRef.current;
      if (target.uiScopeKey) {
        if (target.routeSessionId && target.routeSessionId !== DRAFT_SESSION_ID && !target.draft) {
          deleteFilesViewSnapshot(
            target.uiScopeKey,
            filesScopeKey({
              kind: "session",
              sessionId: target.routeSessionId,
              machineId: target.machineId,
            }),
          );
        } else if (target.draft && target.projectId && target.draftWorkspace) {
          deleteFilesViewSnapshot(
            target.uiScopeKey,
            filesScopeKey({
              kind: "workspace",
              projectId: target.projectId,
              workspace: target.draftWorkspace.path,
              machineId: target.draftWorkspace.machineId,
            }),
          );
        }
      }
    }
  }, [dockScopeMatches, workspaceTabExists]);
  useEffect(() => {
    if (dockScopeMatches && !memoryTabExists) setMemoryRequest(null);
  }, [dockScopeMatches, memoryTabExists]);
  useEffect(() => {
    if (dockScopeMatches && !agentsTabExists) {
      setSubagentFocus(null);
      setSubagentTaskScope(null);
    }
  }, [dockScopeMatches, agentsTabExists]);
  const onDraftWorkspace = useCallback((path: string, machineId: string | null) => {
    const trimmed = path.trim();
    setDraftWorkspace((prev) =>
      trimmed === ""
        ? null
        : prev !== null && prev.path === trimmed && prev.machineId === machineId
          ? prev
          : { path: trimmed, machineId },
    );
  }, []);
  // Re-picking a draft's folder (to another folder or to temporary) clears the previous folder's
  // Files snapshot so re-picking it later always starts fresh, matching the base.
  const prevDraftWorkspaceRef = useRef<{ path: string; machineId: string | null } | null>(null);
  useEffect(() => {
    const prev = prevDraftWorkspaceRef.current;
    prevDraftWorkspaceRef.current = draftWorkspace;
    if (
      prev !== null &&
      (draftWorkspace === null ||
        draftWorkspace.path !== prev.path ||
        draftWorkspace.machineId !== prev.machineId)
    ) {
      const target = workspaceCloseTargetRef.current;
      if (target.uiScopeKey && target.projectId) {
        deleteFilesViewSnapshot(
          target.uiScopeKey,
          filesScopeKey({
            kind: "workspace",
            projectId: target.projectId,
            workspace: prev.path,
            machineId: prev.machineId,
          }),
        );
      }
    }
  }, [draftWorkspace]);
  // A Workspace group's "Browse files" in the sidebar lands on a draft for that folder and asks
  // for the Files panel: opened once per navigation, in the draft's own dock scope (AppLayout
  // points the dock at the route in a layout effect, which runs before this one).
  const browseFilesKey =
    draft && (location.state as { browseFiles?: boolean } | null)?.browseFiles === true
      ? location.key
      : null;
  const openedForBrowse = useRef<string | null>(null);
  useEffect(() => {
    if (browseFilesKey === null || openedForBrowse.current === browseFilesKey) return;
    openedForBrowse.current = browseFilesKey;
    openPanel("workspace");
  }, [browseFilesKey]);
  /**
   * The row the direct lookup below produced, kept beside the list: the list is replaced by
   * every reload, and a row that only a lookup knows about (an organization's desk, a
   * deep-linked conversation past the fetched pages) would otherwise disappear from under
   * the open conversation. See resolveRoutedSession.
   */
  const [fetchedSession, setFetchedSession] = useState<SessionInfo | null>(null);
  // A Session this page deleted, or heard was deleted, is not shown from a stale lookup either.
  const deleted = !draft && routeSessionId !== null && isSessionDeleted(routeSessionId);
  const listed =
    draft || deleted
      ? null
      : (scopedHost?.session ??
        resolveRoutedSession(routeSessionId, sessions, fetchedSession, projectId));
  /**
   * The routed Session, held across a refetch that momentarily does not list it.
   *
   * `listed` is derived from a list that reload() rebuilds WHOLESALE: for the tick between
   * the fetches landing and the merged array being set, a source that answers slower, a
   * machine that misses one round, or a Session whose category changed under a page that is
   * not loaded, all read as "that row is not here". None of them mean the conversation on
   * screen has gone anywhere, so the render must not take them for it — dropping `selected`
   * for that tick paints the skeleton over a conversation the reader is in the middle of.
   *
   * Held only for the route it was seen on, and only until it is known to be gone. A lookup that
   * got no answer about it settles nothing, so the conversation stays through that too.
   *
   * Deleted from this window, it stays the frames until the page has left for the next one
   * (leaving-session.ts), or they would show the deleted conversation's page.
   */
  const probeKey = projectId && routeSessionId ? sessionProbeKey(projectId, routeSessionId) : null;
  const [offlineOwner, setOfflineOwner] = useState<{
    key: string;
    machineId: string;
    alias: string;
  } | null>(null);
  const [probeFailedKey, setProbeFailedKey] = useState<string | null>(null);
  /** The probe that failed did so with a 404: the server has no such Session for this user. */
  const [probeMissingKey, setProbeMissingKey] = useState<string | null>(null);
  /** The probe that failed got no answer about the Session at all, and why. */
  const [probeError, setProbeError] = useState<{ key: string; cause: unknown } | null>(null);
  const missing = probeKey !== null && probeMissingKey === probeKey;
  const probeUnanswered = probeKey !== null && probeError?.key === probeKey ? probeError : null;
  const heldSession = useRef<SessionInfo | null>(null);
  heldSession.current = heldRouteSession(
    heldSession.current,
    listed,
    routeSessionId ?? null,
    deleted
      ? !isLeaving(routeSessionId)
      : probeKey !== null && probeFailedKey === probeKey && probeUnanswered === null,
    projectId,
  );
  const routed = draft ? null : heldSession.current;
  // Decided once per navigation: a page in the background keeps the address it was left with. The
  // mark stays until the page has left the screen: pressing its row again, which the list handed
  // the keyboard to, is not yet a wish to write in it.
  const { key: visit, state: visitState } = scope.location;
  const arrival = useRef<{
    visit: string;
    sessionId: string | null;
    sentHere: boolean;
    left: boolean;
  } | null>(null);
  if (arrival.current?.visit !== visit) {
    const before = arrival.current;
    const stayed = before !== null && before.sessionId === routeSessionId && !before.left;
    arrival.current = {
      visit,
      sessionId: routeSessionId,
      sentHere: cameAfterDelete(visitState) || (stayed && before.sentHere),
      left: false,
    };
  }
  useEffect(() => {
    if (arrival.current) arrival.current.left = false;
    if (routeSessionId === null) return undefined;
    return () => {
      leftSession(routeSessionId);
      if (arrival.current) arrival.current.left = true;
    };
  }, [routeSessionId]);
  /** The routed conversation is gone, and its page says so: what was typed in it stays with it. */
  const goneSessionId = routed === null && !draft && (deleted || missing) ? routeSessionId : null;
  /**
   * An archived Session the route names is shown as a stub (archived-session-stub.tsx), never as
   * a conversation (routedView). None of the conversation's machinery — its stream and history,
   * its composer, its dock panels, its usage and processes — runs for it: `selected` is null and
   * the stub reads `archivedRow` instead. Unarchiving swaps the row in and the conversation loads
   * in place.
   */
  const { conversation, archived: archivedRow } = routedView(routed);
  // The conversation is what its page shows: a permission picked a moment ago is saved in the
  // background, and all that is sent meanwhile goes by the pick.
  const selected = useMemo(
    () =>
      conversation !== null && conversation.sessionId === permissionPick?.sessionId
        ? withPick(conversation, permissionPick.pick)
        : conversation,
    [conversation, permissionPick],
  );
  /**
   * The Agent this page renders under: the conversation's own, else the current Agent (a draft
   * has no Session, and an archived Session's stub runs nothing of its conversation). The
   * current Agent is resolved against THIS server's Agent list and is adopted from the Session
   * only when that list carries it — an organization's employee whose Agent lives on a machine
   * is never in it, so going by the current Agent alone left that conversation on the
   * placeholder for good, with nothing to say why.
   */
  const draftOwnerKey = `${projectId}:${parkedDraftId ?? location.key}`;
  const [draftOwner, setDraftOwner] = useState<{
    key: string;
    agentId: string | null;
    machineId: string | null;
  } | null>(null);
  const onDraftAgent = useCallback(
    (agentId: string | null, machineId: string | null) => {
      setDraftOwner({ key: draftOwnerKey, agentId, machineId });
    },
    [draftOwnerKey],
  );
  const resolvedDraftOwner = draftOwner?.key === draftOwnerKey ? draftOwner : null;
  const pageAgentId = draft
    ? (resolvedDraftOwner?.agentId ?? null)
    : (selected?.agentId ?? agentId);
  const pageMachineId = draft
    ? (resolvedDraftOwner?.machineId ?? null)
    : selected === null
      ? null
      : scopedHost
        ? scopedHost.machineId
        : machineForSession(selected.sessionId);
  /**
   * The models this page offers and prices by: those of the server it acts on. A draft whose
   * workspace is on a machine creates its Session over there, and a conversation on a machine
   * runs there — either way the machine's own models are the ones it can take.
   */
  const { models: machineModels, readAgain: readMachineModels } = useMachineModels(
    projectId,
    pageMachineId,
  );
  const models = pageMachineId === null ? scope.models : machineModels;
  /** A message waits for the models: asked for once more, wherever they are read from. */
  const { setModels } = scope;
  const readModelsAgain = useCallback(() => {
    if (pageMachineId !== null) return readMachineModels();
    if (!projectId) return;
    api.getModels(projectId, null).then(
      (res) => setModels(scoped(projectId, res)),
      // Still not read: the message says so once its wait is over.
      () => undefined,
    );
  }, [pageMachineId, projectId, readMachineModels, setModels]);
  // The docks' terminals belong to this conversation: they are created under its Session id,
  // start in its Workspace — its files are what a terminal opened here is for — on the machine
  // it runs on, and only its own are listed. While drafting there is no Session and DraftView
  // publishes the draft's Workspace instead (a child effect runs before this one, so this must
  // yield rather than clobber it).
  const dockSession = useMemo(
    () =>
      draft || selected === null
        ? null
        : {
            projectId: selected.projectId,
            agentId: selected.agentId,
            sessionId: selected.sessionId,
            machineId: pageMachineId,
            ...(selected.workspace?.trim() ? { workspace: selected.workspace } : {}),
          },
    [draft, selected, pageMachineId],
  );
  // Before the paint: what the docks offer depends on it, and the first frame shows it.
  useLayoutEffect(() => {
    if (draft || !ownsDocks) return;
    setDockConversation({
      projectId: dockSession?.projectId,
      sessionId: dockSession?.sessionId ?? null,
      workspace: dockSession?.workspace ?? null,
      machineId: dockSession?.machineId ?? null,
    });
  }, [draft, dockSession, ownsDocks]);

  // Currently effective model (session state, the model reference comes from the Session DTO): model selection in draft state is handled internally by DraftView.
  const activeModelRef = selected
    ? { provider: selected.provider, modelId: selected.modelId }
    : null;

  // Tab title follows the current Session (refreshes in sync once the auto-generated title arrives).
  useDocumentTitle(routed ? (routed.title ?? S.chat.defaultSessionTitle) : S.nav.chat);
  return {
    uiScopeKey,
    ...scope,
    paneFocused,
    hostsAppPanel,
    ownsDocks,
    dockSession,
    scopedHost,
    routeSessionId,
    fileOpenRequest,
    setFileOpenRequest,
    openWorkspaceFile,
    memoryRequest,
    setMemoryRequest,
    subagentFocus,
    setSubagentFocus,
    subagentTaskScope,
    setSubagentTaskScope,
    workspaceTabExists,
    memoryTabExists,
    agentsTabExists,
    parkedDraftId,
    draft,
    draftWorkspace,
    setDraftWorkspace,
    onDraftWorkspace,
    onDraftAgent,
    browseFilesKey,
    openedForBrowse,
    fetchedSession,
    setFetchedSession,
    listed,
    probeKey,
    offlineOwner: offlineOwner?.key === probeKey ? offlineOwner : null,
    setOfflineOwner,
    probeFailedKey,
    setProbeFailedKey,
    probeMissingKey,
    setProbeMissingKey,
    setProbeError,
    deleted,
    missing,
    probeUnanswered,
    goneSessionId,
    /** A deletion sent the page to this conversation, not the person: its box waits for them. */
    sentHere: arrival.current.sentHere,
    heldSession,
    routed,
    selected,
    archivedRow,
    pageAgentId,
    pageMachineId,
    models,
    readModelsAgain,
    activeModelRef,
  };
}
