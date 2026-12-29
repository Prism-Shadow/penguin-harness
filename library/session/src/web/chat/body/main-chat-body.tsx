import { Activity, memo, useMemo, type ReactNode } from "react";
import { Button } from "@prismshadow/penguin-kit";
import { MessagesSquareIcon } from "lucide-react";
import {
  ListFailedState,
  S,
  apiErrorText,
  latestConversation,
  withoutOrgSessions,
} from "@prismshadow/penguin-web/internal";
import { MessageStream } from "../message-stream";
import { questionVisit } from "../open-at-question";
import { RunningSubagentsProvider } from "../running-subagents";
import { ChatDropRegion } from "../drop-zone";
import { ConversationOutline } from "../conversation-outline";
import { DraftView } from "./draft-view";
import { GoalStatusBanner } from "../goal-banner";
import { RouteOfflineNotice } from "../route-offline-notice";
import {
  OFFLINE_CONTEXT,
  OfflineHistoryNote,
  OfflineSessionHistory,
  dockMachineCover,
  offlineItems,
} from "../offline-session-history";
import { HistoryLoadFailed } from "../history-load-failed";
import { HistoryUnread } from "../history-unread";
import { HistoryBars, HistoryLoading } from "../history-loading";
import { RequestFailureDialog } from "../request-failure-dialog";
import { MachineRestartNotice } from "../machine-restart-notice";
import { UnsavedNotice } from "../unsaved-notice";
import {
  ChatDockArea,
  DockCoverProvider,
  DockPanel,
  DockLauncher,
  measureComposer,
  measureMergedComposer,
} from "../../dock";
import { ChatDockProvider } from "../session/main-dock-context";
import {
  ConversationCitedFiles,
  ModelPickerModal,
  PathCapsulesProvider,
} from "@prismshadow/penguin-web/internal-hub";
import { ArchivedSessionStub } from "../archived-session-stub";
import { GoneConversation } from "../gone-conversation";
import { AFTER_DELETE, pathAfterDelete } from "../../lib/leaving-session";
import { releaseSessionCache } from "../../lib/session-cache-release";
import type { MainChatView } from "./main-chat-view";
import { PaneState } from "./transcript-parts";
import { Arrival } from "../arrival";
import { EmptyChat } from "../empty-desk";
import { ComposerFooter } from "./composer-footer";

/** The scroll-up backfill while the conversation's machine is out of reach. */
const NO_LOAD = () => {};

/**
 * Memoized bridge between ChatPage and MessageStream so dock opens, toolbar updates, and
 * unrelated ChatPage renders do not allocate fresh `older` / `outline` props or re-render
 * the entire transcript.
 */
const MainChatStream = memo(function MainChatStream({
  showCopy,
  copy,
  allItems,
  stream,
  offline,
  ctx,
  streamScrollRef,
  addComposerReference,
  outline,
  railFit,
  question,
}: {
  showCopy: boolean;
  copy: MainChatView["allItems"] | null;
  allItems: MainChatView["allItems"];
  stream: MainChatView["stream"];
  offline: MainChatView["offlineHistory"];
  ctx: MainChatView["ctx"];
  streamScrollRef: MainChatView["streamScrollRef"];
  addComposerReference: MainChatView["addComposerReference"];
  outline: MainChatView["outline"];
  railFit: MainChatView["railFit"];
  question: string | null;
}) {
  const onLoadOlder = offline === null ? stream.loadOlder : NO_LOAD;
  const older = useMemo(
    () => ({
      hasMore: stream.older.hasMore,
      loading: stream.older.loading,
      error: stream.older.error,
      errorCause: stream.older.errorCause,
      prependedCount: stream.prefixItems.length,
      onLoad: onLoadOlder,
      transfer: stream.transfer,
      beyondTail: stream.older.beyondTail,
      rereads: stream.older.rereads,
      held: stream.older.held,
    }),
    [
      stream.older.hasMore,
      stream.older.loading,
      stream.older.error,
      stream.older.errorCause,
      stream.prefixItems.length,
      onLoadOlder,
      stream.transfer,
      stream.older.beyondTail,
      stream.older.rereads,
      stream.older.held,
    ],
  );
  const running = stream.taskState !== "idle";
  const outlineNode = useMemo(
    () =>
      !showCopy && (
        <ConversationOutline
          entries={outline}
          turnOffset={stream.outlineOffset}
          version={stream.version}
          scrollRef={streamScrollRef}
          running={running}
          fit={railFit}
        />
      ),
    [showCopy, outline, stream.outlineOffset, stream.version, streamScrollRef, running, railFit],
  );
  return (
    <RunningSubagentsProvider subagents={stream.subagents}>
      <MessageStream
        items={showCopy && copy ? copy : allItems}
        version={showCopy && copy ? -1 - copy.length : stream.version}
        ctx={offline !== null ? OFFLINE_CONTEXT : ctx}
        scrollElRef={streamScrollRef}
        onAddExcerpt={addComposerReference}
        older={older}
        outline={outlineNode}
        questionVisit={question}
      />
    </RunningSubagentsProvider>
  );
});

/**
 * Whether the page is about to open another conversation, or a new one where there is none: the
 * address changes right after this render (session/main-chat-lifecycle.tsx). A page behind another
 * one does that once it is in front.
 */
function goesOn(scope: MainChatView): boolean {
  return (
    scope.routeOutcome === "redirect" &&
    (scope.paneFocused || latestConversation(withoutOrgSessions(scope.allConversations())) !== null)
  );
}

/** Whether the page still waits for the conversation it opens: which one, its record, or then its messages. */
export function awaitsHistory(scope: MainChatView): boolean {
  if (scope.draft) return false;
  if (!scope.selected)
    return (
      scope.routeOutcome !== "deleted" &&
      scope.listFailure === null &&
      (scope.sessionsLoading ||
        (scope.routeSessionPending && scope.probeUnanswered === null) ||
        goesOn(scope))
    );
  return scope.historyFailure === null && (scope.stream.loading || !scope.repliesReady);
}

export function renderMainChatBody(scope: MainChatView, toolbar: ReactNode) {
  const {
    navigate,
    location,
    company,
    projectId,
    sessionsLoading,
    listFailure,
    historyFailure,
    machineLabels,
    removeSession,
    replace,
    models,
    readModelsAgain,
    modelsRead,
    parkedDraftId,
    draft,
    pageMachineId,
    onDraftWorkspace,
    onDraftAgent,
    setFetchedSession,
    routed,
    selected,
    archivedRow,
    stream,
    allItems,
    repliesReady,
    failureShown,
    setFailureShown,
    modelAsked,
    setModelAsked,
    onPickSessionModel,
    activeModelRef,
    outline,
    streamScrollRef,
    railFit,
    routeSessionOwner,
    routeSessionPending,
    routeSessionOffline,
    offlineHistory,
    routeOutcome,
    composerRef,
    addComposerReference,
    newChat,
    ctx,
    subagentQuestions,
    rightMount,
    bottomMount,
    chatDock,
    emptyChat,
    input,
    folderNotice,
  } = scope;
  const showDocks =
    scope.hostsAppPanel ||
    (scope.paneFocused && archivedRow === null && routeOutcome !== "deleted");
  // A conversation whose machine is out of reach (or was, and is being read afresh): its
  // transcript stays where it is, read-only, and the input box carries the machine's state.
  const offline = offlineHistory && (selected || routeSessionPending) ? offlineHistory : null;
  // The list has said all it will for now: what is in it, or that it could not be read.
  const listSettled = !sessionsLoading || listFailure !== null;
  const liveReady = !stream.loading && !stream.error && repliesReady;
  const copy = offline !== null ? offlineItems(offline) : null;
  // While the live read cannot show (held for the machine, reading again now that it is back,
  // given up), the copy stands in — in the same stream, so the reader stays where they were.
  const showCopy = copy !== null && !liveReady;
  // The same machine, said the same way, over the dock's panels while it is out of reach.
  return (
    <DockCoverProvider
      cover={dockMachineCover(offline, liveReady)}
      sessionId={scope.draft ? null : scope.routeSessionId}
    >
      <ChatDockProvider value={chatDock}>
        <ChatDockArea
          mounts={showDocks ? [rightMount, bottomMount] : null}
          sessionId={scope.draft ? null : scope.routeSessionId}
          toolbar={toolbar}
          right={
            showDocks &&
            rightMount.view && (
              <DockPanel
                view={rightMount.view}
                open={rightMount.open}
                animateEntrance={rightMount.animateEntrance}
                panelBadges={{ agents: subagentQuestions !== null }}
              />
            )
          }
        >
          <div data-dock-bottom-area className="flex min-h-0 min-w-0 flex-1 flex-col">
            {/* The chat area, and the only region a dragged file may be dropped on (#311): it
                covers the conversation and the composer in both branches below, and nothing else
                — the sidebar, the mobile top bar, the toolbar above and the docked panels beside
                it (terminal panes included) are all outside, where a file drop is inert (see
                drop-zone.tsx). `relative` bounds the drop overlay to this column. */}
            <ChatDropRegion className="relative flex min-h-0 min-w-0 flex-1 flex-col">
              {draft ? (
                // Draft state: DraftView's vertically centered input card + Agent / Workspace
                // selection panel; the Session is only created once the first message is sent. Keyed
                // by Project (switching Project remounts onto that Project's draft cache) and by the
                // parked-draft id — falling back to location.key for `/chat/new`, so clicking "New
                // chat" while already on the draft page (which just parked the typed text) remounts
                // onto the freshly cleared cache. (Agent selection happens inside the draft itself,
                // so it's not part of the key.)
                <DraftView
                  key={`draft:${projectId}:${parkedDraftId ?? location.key}`}
                  projectId={projectId}
                  models={models}
                  onModelsNeeded={readModelsAgain}
                  modelsRead={modelsRead}
                  {...(parkedDraftId !== null ? { draftId: parkedDraftId } : {})}
                  composerRef={composerRef}
                  ownsDocks={scope.ownsDocks}
                  onWorkspaceChange={onDraftWorkspace}
                  onAgentChange={onDraftAgent}
                />
              ) : (
                // Keyed by Session: a switch starts the block fresh, painted settled (switching
                // is frequent; a fade on each would flash the transcript).
                <div
                  key={routed?.sessionId ?? "empty"}
                  data-prompt-input-room=""
                  className="style-penguin relative flex min-h-0 flex-1 flex-col"
                >
                  {archivedRow ? (
                    <ArchivedSessionStub
                      session={archivedRow}
                      onUnarchived={(row) => {
                        // Back among the conversations: the list takes the row (and counts it),
                        // and this page loads the conversation in its place.
                        setFetchedSession(row);
                        replace(row);
                      }}
                      onDeleted={(row) => {
                        releaseSessionCache(row.sessionId);
                        removeSession(row.sessionId);
                        navigate(pathAfterDelete(scope.allConversations(), row), {
                          state: AFTER_DELETE,
                        });
                      }}
                    />
                  ) : selected ? (
                    <>
                      {/* What stands in for the messages takes their room: the input box under it
                          is in its place from the first frame. */}
                      {!liveReady && !showCopy && (
                        <div className="min-h-0 flex-1">
                          {offline !== null ? (
                            <OfflineHistoryNote copy={offline.copy} />
                          ) : historyFailure !== null ? (
                            // History failed to load: say why and offer the way on, instead of staying on
                            // a misleading empty state — for a conversation on a machine out of reach,
                            // the machine's state rather than the transport's error.
                            <HistoryLoadFailed
                              projectId={projectId}
                              sessionId={selected.sessionId}
                              error={historyFailure.error}
                              cause={historyFailure.cause}
                              asking={historyFailure.asking}
                              onRetry={stream.retry}
                            />
                          ) : (
                            // The skeleton, and past a second, for a conversation on a machine, how far
                            // its newest messages have come over and how the link stands.
                            <HistoryLoading
                              projectId={projectId}
                              sessionId={selected.sessionId}
                              progress={stream.transfer.window}
                              onRetryNow={stream.retryNow}
                            />
                          )}
                        </div>
                      )}
                      <Activity mode={liveReady || showCopy ? "visible" : "hidden"}>
                        {/* The empty state shares the same structure as the message stream (message
                           area + bottom input area). The first message leaves the composer in place. */}
                        {/* `relative`: the floating dock launcher below anchors to this body —
                            the region between the toolbar and the composer — so clamping to
                            it keeps the launcher off both. On a phone it is tucked to a
                            tab in the transcript's own side padding, clear of every row.
                            `isolate` keeps its layers under the composer, which an expanded
                            message box lays over it. */}
                        <Arrival className="relative isolate min-h-0 flex-1">
                          {showCopy && copy.length === 0 ? (
                            <OfflineHistoryNote copy={{ items: copy }} />
                          ) : emptyChat ? (
                            <EmptyChat session={selected} />
                          ) : (
                            // An organization's conversation cites the organization's files
                            // by path; they read as capsules, as they do in its channels, and a
                            // file capsule opens the file in the dock's preview tab.
                            <PathCapsulesProvider
                              projectId={
                                selected?.orgId !== undefined || company.workMode === "company"
                                  ? projectId
                                  : null
                              }
                            >
                              <ConversationCitedFiles projectId={projectId} orgId={selected?.orgId}>
                                <MainChatStream
                                  showCopy={showCopy}
                                  copy={copy}
                                  allItems={allItems}
                                  stream={stream}
                                  offline={offline}
                                  ctx={ctx}
                                  streamScrollRef={streamScrollRef}
                                  addComposerReference={addComposerReference}
                                  outline={outline}
                                  railFit={railFit}
                                  question={liveReady ? questionVisit(location) : null}
                                />
                              </ConversationCitedFiles>
                            </PathCapsulesProvider>
                          )}
                          {/* Not under a copy, whose own cover says where the machine stands. */}
                          <HistoryUnread
                            unread={showCopy ? null : stream.unread}
                            onRetry={stream.retry}
                          />
                          {/* The right dock's floating launcher: rides this body's right edge
                              while that dock is hidden, and opens its panels in one click. */}
                          {scope.paneFocused && (
                            <DockLauncher agentsPending={subagentQuestions !== null} />
                          )}
                          <RequestFailureDialog
                            failure={failureShown?.failure ?? null}
                            press={failureShown?.press ?? null}
                            sessionId={selected?.sessionId ?? null}
                            sessionModel={activeModelRef}
                            workspace={selected?.workspace ?? null}
                            onClose={() => setFailureShown(null)}
                          />
                          {models !== null && (
                            <ModelPickerModal
                              open={modelAsked}
                              onClose={() => setModelAsked(false)}
                              title={S.chat.chooseModel}
                              models={models.models}
                              value={activeModelRef}
                              {...(models.defaultModel !== undefined
                                ? { defaultModel: models.defaultModel }
                                : {})}
                              onPick={({ provider, modelId }) => {
                                setModelAsked(false);
                                onPickSessionModel({ provider, modelId }, true);
                              }}
                            />
                          )}
                        </Arrival>
                      </Activity>
                      {/* The input box waits for nothing: it stands while the messages load, when
                          they could not be read, and while the machine is out of reach, its cover
                          saying where things stand. */}
                      {/* The page's foot, the home's too (ComposerFooter): the goal bar,
                            notices and composer on the transcript's centred column. */}
                      <Arrival className="shrink-0">
                        <ComposerFooter
                          ref={
                            bottomMount.open && bottomMount.view?.merged
                              ? measureMergedComposer
                              : measureComposer
                          }
                        >
                          {/* Goal banner docked above the composer: an in-flight goal's progress
                                (restored on load while still active), or the terminal state reached
                                during this page's lifetime. The stop button is the composer's
                                regular stop (one abort ends the whole goal loop). */}
                          {/* A conversation on a machine whose server needs a restart: its live
                                updates stay away until then, and this says so instead of the
                                stream retrying in silence. */}
                          {!draft && pageMachineId !== null && (
                            <MachineRestartNotice machineId={pageMachineId} />
                          )}
                          {!draft && selected?.unsaved && (
                            <UnsavedNotice unsaved={selected.unsaved} />
                          )}
                          {stream.goal && <GoalStatusBanner goal={stream.goal} />}
                          {folderNotice}
                          {input}
                        </ComposerFooter>
                      </Arrival>
                    </>
                  ) : offline !== null ? (
                    // A link the list does not hold yet: the copy, and the cover where the
                    // input box stands once the conversation is known.
                    <OfflineSessionHistory {...offline} />
                  ) : routeSessionOffline ? (
                    <RouteOfflineNotice
                      owner={routeSessionOwner}
                      offline={scope.offlineMachineIds}
                      disconnected={scope.disconnectedMachineIds}
                      labels={machineLabels}
                    />
                  ) : routeOutcome === "deleted" || (listSettled && routeOutcome === "notFound") ? (
                    // Gone, or a dead link: said in place, with the one way on that fits the mode
                    // — a new conversation, or back to the organization in company mode.
                    <GoneConversation
                      // Of another one that has gone: its own words, not these.
                      key={scope.routeSessionId}
                      deleted={routeOutcome === "deleted"}
                      typed={scope.typedText}
                      onTextChange={scope.onDraftTextChange}
                      keep={scope.keepTyped}
                      tray={scope.leftFiles.tray}
                      onNewChat={company.workMode === "company" ? null : scope.newChatWithTyped}
                      onOverview={() => navigate("/org")}
                    />
                  ) : listSettled && scope.probeUnanswered && scope.routeSessionId ? (
                    <HistoryLoadFailed
                      projectId={projectId}
                      sessionId={scope.routeSessionId}
                      error={apiErrorText(scope.probeUnanswered.cause)}
                      cause={scope.probeUnanswered.cause}
                      asking={routeSessionPending}
                      onRetry={scope.retryRoute}
                    />
                  ) : listFailure !== null && !scope.routeSessionId ? (
                    // No conversation is named, and which one was last isn't known.
                    <ListFailedState failure={listFailure} />
                  ) : sessionsLoading || routeSessionPending || goesOn(scope) ? (
                    // Nothing is said of a list with conversations in it: the last one opens next.
                    <HistoryBars />
                  ) : (
                    <PaneState icon={<MessagesSquareIcon />} title={S.chat.noSessions}>
                      <Button onClick={newChat}>{S.nav.newChat}</Button>
                    </PaneState>
                  )}
                </div>
              )}
            </ChatDropRegion>

            {showDocks && bottomMount.view && (
              <DockPanel
                view={bottomMount.view}
                open={bottomMount.open}
                animateEntrance={bottomMount.animateEntrance}
                panelBadges={{ agents: subagentQuestions !== null }}
              />
            )}
          </div>
        </ChatDockArea>
      </ChatDockProvider>
    </DockCoverProvider>
  );
}
